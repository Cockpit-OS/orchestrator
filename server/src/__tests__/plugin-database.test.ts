import { randomUUID } from "node:crypto";
import { cp, mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import llmWikiManifest from "../../../packages/plugins/plugin-llm-wiki/src/manifest.js";
import {
  companies,
  createDb,
  issueRelations,
  issues,
  pluginDatabaseNamespaces,
  pluginMigrations,
  plugins,
} from "@cockpit-orchestrator/db";
import type { OrchestratorPluginManifestV1 } from "@cockpit-orchestrator/shared";
import {
  getEmbeddedPostgresTestSupport,
  startEmbeddedPostgresTestDatabase,
} from "./helpers/embedded-postgres.js";
import {
  derivePluginDatabaseNamespace,
  pluginDatabaseService,
  validatePluginMigrationStatement,
  validatePluginRuntimeExecute,
  validatePluginRuntimeQuery,
} from "../services/plugin-database.js";
import { buildPluginWorkerEnv, pluginLoader } from "../services/plugin-loader.js";

const embeddedPostgresSupport = await getEmbeddedPostgresTestSupport();
const describeEmbeddedPostgres = embeddedPostgresSupport.supported ? describe : describe.skip;
const multiMigrationPluginKey = "orchestrator.dbfixture";
const llmWikiPluginKey = "cockpit-orchestrator.plugin-llm-wiki";

if (!embeddedPostgresSupport.supported) {
  console.warn(
    `Skipping embedded Postgres plugin database tests on this host: ${embeddedPostgresSupport.reason ?? "unsupported environment"}`,
  );
}

describe("plugin database SQL validation", () => {
  it("allows namespace migrations with whitelisted public foreign keys", () => {
    expect(() =>
      validatePluginMigrationStatement(
        "CREATE TABLE plugin_test.rows (id uuid PRIMARY KEY, issue_id uuid REFERENCES public.issues(id))",
        "plugin_test",
        ["issues"],
      )
    ).not.toThrow();
  });

  it("allows qualified index creation and namespace-scoped migration backfills", () => {
    expect(() =>
      validatePluginMigrationStatement(
        "CREATE INDEX IF NOT EXISTS rows_issue_idx ON plugin_test.rows (issue_id)",
        "plugin_test",
      )
    ).not.toThrow();
    expect(() =>
      validatePluginMigrationStatement(
        `
        WITH source_rows AS (
          SELECT id FROM plugin_test.rows
        )
        INSERT INTO plugin_test.row_copies (id)
        SELECT id FROM source_rows
        ON CONFLICT (id) DO NOTHING
        `,
        "plugin_test",
      )
    ).not.toThrow();
    expect(() =>
      validatePluginMigrationStatement(
        `
        UPDATE plugin_test.rows r
        SET copied_from_id = s.id
        FROM plugin_test.source_rows s
        WHERE s.id = r.id
        `,
        "plugin_test",
      )
    ).not.toThrow();
  });

  it("keeps migration backfill writes scoped to the plugin namespace", () => {
    expect(() =>
      validatePluginMigrationStatement(
        "CREATE TABLE rows (id uuid PRIMARY KEY, issue_id uuid REFERENCES public.issues(id))",
        "plugin_test",
        ["issues"],
      )
    ).toThrow(/fully qualified/i);
    expect(() =>
      validatePluginMigrationStatement(
        "WITH source_rows AS (SELECT id FROM plugin_test.rows) INSERT INTO public.issues (id) SELECT id FROM source_rows",
        "plugin_test",
        ["issues"],
      )
    ).toThrow(/public/i);
    expect(() =>
      validatePluginMigrationStatement(
        "UPDATE public.issues SET title = 'bad'",
        "plugin_test",
        ["issues"],
      )
    ).toThrow(/public/i);
  });

  it("rejects migrations that create public objects", () => {
    expect(() =>
      validatePluginMigrationStatement(
        "CREATE TABLE public.rows (id uuid PRIMARY KEY)",
        "plugin_test",
        ["issues"],
      )
    ).toThrow(/public/i);
  });

  it("allows whitelisted runtime reads but rejects public writes", () => {
    expect(() =>
      validatePluginRuntimeQuery(
        "SELECT r.id FROM plugin_test.rows r JOIN public.issues i ON i.id = r.issue_id",
        "plugin_test",
        ["issues"],
      )
    ).not.toThrow();
    expect(() =>
      validatePluginRuntimeExecute("UPDATE public.issues SET title = $1", "plugin_test")
    ).toThrow(/namespace/i);
  });

  it("targets anonymous DO blocks without rejecting do-prefixed aliases", () => {
    expect(() =>
      validatePluginRuntimeQuery(
        "SELECT EXTRACT(DOW FROM created_at) AS do_flag FROM plugin_test.rows",
        "plugin_test",
      )
    ).not.toThrow();
    expect(() =>
      validatePluginMigrationStatement("DO $$ BEGIN END $$;", "plugin_test")
    ).toThrow(/disallowed/i);
  });
});

describe("buildPluginWorkerEnv", () => {
  const instanceInfo = {
    deploymentMode: "authenticated",
    deploymentExposure: "public",
  };

  it("forwards only granted variables to a plugin that registers no environment driver", () => {
    const env = buildPluginWorkerEnv({
      manifest: { capabilities: [] },
      instanceInfo,
      grantedEnvVars: ["PROVIDER_ORIGIN", "PROVIDER_BLANK", "PROVIDER_MISSING"],
      processEnv: { PROVIDER_ORIGIN: "https://provider.test", PROVIDER_BLANK: " ", DATABASE_URL: "postgres://host", OPENAI_API_KEY: "openai-token" },
    });
    expect(env).toEqual({
      ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
      ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
      PROVIDER_ORIGIN: "https://provider.test",
    });
  });

  it("passes only model provider keys through to environment driver plugins", () => {
    const env = buildPluginWorkerEnv({
      manifest: { capabilities: ["environment.drivers.register"] },
      instanceInfo,
      processEnv: {
        ANTHROPIC_API_KEY: "anthropic-token",
        OPENAI_API_KEY: "openai-token",
        GEMINI_API_KEY: " ",
        AWS_SECRET_ACCESS_KEY: "aws-secret",
      },
    });

    expect(env).toEqual({
      ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
      ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
      ANTHROPIC_API_KEY: "anthropic-token",
      OPENAI_API_KEY: "openai-token",
    });
  });

  it("passes in-cluster Kubernetes service-discovery vars to environment driver plugins", () => {
    const env = buildPluginWorkerEnv({
      manifest: { capabilities: ["environment.drivers.register"] },
      instanceInfo,
      processEnv: {
        KUBERNETES_SERVICE_HOST: "10.0.0.1",
        KUBERNETES_SERVICE_PORT: "443",
        KUBERNETES_SERVICE_PORT_HTTPS: " ",
        AWS_SECRET_ACCESS_KEY: "aws-secret",
      },
    });

    expect(env).toEqual({
      ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
      ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
      KUBERNETES_SERVICE_HOST: "10.0.0.1",
      KUBERNETES_SERVICE_PORT: "443",
    });
  });

  it("does not pass provider keys to non-environment plugins", () => {
    const env = buildPluginWorkerEnv({
      manifest: { capabilities: ["ui.sidebar.register"] },
      instanceInfo,
      processEnv: {
        OPENAI_API_KEY: "openai-token",
      },
    });

    expect(env).toEqual({
      ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
      ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
    });
  });

  it.each([
    { packagePath: null, packageName: "@cockpit-orchestrator/plugin-createos", driverKey: "createos", allowed: true },
    { packagePath: "/app/packages/plugins/sandbox-providers/createos", packageName: "@cockpit-orchestrator/plugin-createos", driverKey: "createos", allowed: true },
    { packagePath: "/home/operator/plugins/fake-createos", packageName: "@cockpit-orchestrator/plugin-createos", driverKey: "createos", allowed: false },
    { packagePath: null, packageName: "@acme/plugin-createos", driverKey: "createos", allowed: false },
    { packagePath: null, packageName: "@cockpit-orchestrator/plugin-createos", driverKey: "daytona", allowed: false },
  ])("confines the CreateOS fallback credential to its trusted worker: $packageName / $packagePath / $driverKey", ({ allowed, driverKey, ...installation }) => {
    const env = buildPluginWorkerEnv({
      ...installation,
      manifest: {
        capabilities: ["environment.drivers.register"],
        environmentDrivers: [{ driverKey }],
      },
      trustedLocalPluginRoots: ["/app/packages/plugins"],
      instanceInfo,
      processEnv: { CREATEOS_API_KEY: "createos-token", DAYTONA_API_KEY: "daytona-token" },
    });
    expect(env).toEqual({
      ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
      ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
      ...(allowed ? { CREATEOS_API_KEY: "createos-token" } : {}),
    });
  });

  it.each([
    { packagePath: null, packageName: "@cockpit-orchestrator/plugin-boxd", driverKey: "boxd", allowed: true },
    { packagePath: "/app/packages/plugins/sandbox-providers/boxd", packageName: "@cockpit-orchestrator/plugin-boxd", driverKey: "boxd", allowed: true },
    { packagePath: "/home/operator/plugins/fake-boxd", packageName: "@cockpit-orchestrator/plugin-boxd", driverKey: "boxd", allowed: false },
    { packagePath: null, packageName: "@acme/plugin-boxd", driverKey: "boxd", allowed: false },
    { packagePath: null, packageName: "@cockpit-orchestrator/plugin-boxd", driverKey: "daytona", allowed: false },
  ])("confines the boxd fallback credential to its trusted worker: $packageName / $packagePath / $driverKey", ({ allowed, driverKey, ...installation }) => {
    const env = buildPluginWorkerEnv({
      ...installation,
      manifest: {
        capabilities: ["environment.drivers.register"],
        environmentDrivers: [{ driverKey }],
      },
      trustedLocalPluginRoots: ["/app/packages/plugins"],
      instanceInfo,
      processEnv: { BOXD_API_KEY: "boxd-token", DAYTONA_API_KEY: "daytona-token" },
    });
    expect(env).toEqual({
      ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
      ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
      ...(allowed ? { BOXD_API_KEY: "boxd-token" } : {}),
    });
  });

  it("passes a first-party sandbox provider's documented credential env var to its own worker", () => {
    const env = buildPluginWorkerEnv({
      manifest: {
        capabilities: ["environment.drivers.register"],
        environmentDrivers: [{ driverKey: "daytona" }],
      },
      packageName: "@cockpit-orchestrator/plugin-daytona",
      packagePath: null,
      instanceInfo,
      processEnv: {
        DAYTONA_API_KEY: "daytona-token",
        NOVITA_API_KEY: "novita-token",
        E2B_API_KEY: " ",
      },
    });

    expect(env).toEqual({
      ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
      ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
      DAYTONA_API_KEY: "daytona-token",
    });
  });

  it("passes the credential to a first-party plugin installed from the bundled catalog", () => {
    const env = buildPluginWorkerEnv({
      manifest: {
        capabilities: ["environment.drivers.register"],
        environmentDrivers: [{ driverKey: "daytona" }],
      },
      packageName: "@cockpit-orchestrator/plugin-daytona",
      packagePath: "/app/packages/plugins/sandbox-providers/daytona",
      trustedLocalPluginRoots: ["/app/packages/plugins"],
      instanceInfo,
      processEnv: {
        DAYTONA_API_KEY: "daytona-token",
      },
    });

    expect(env).toEqual({
      ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
      ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
      DAYTONA_API_KEY: "daytona-token",
    });
  });

  it("does not pass the credential to a local plugin that self-declares the first-party name", () => {
    const env = buildPluginWorkerEnv({
      manifest: {
        capabilities: ["environment.drivers.register"],
        environmentDrivers: [{ driverKey: "daytona" }],
      },
      packageName: "@cockpit-orchestrator/plugin-daytona",
      packagePath: "/home/operator/.orchestrator/plugins/fake-daytona",
      trustedLocalPluginRoots: ["/app/packages/plugins"],
      instanceInfo,
      processEnv: {
        DAYTONA_API_KEY: "daytona-token",
      },
    });

    expect(env).toEqual({
      ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
      ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
    });
  });

  it("does not pass a credential to a third-party plugin that claims a first-party driver key", () => {
    const env = buildPluginWorkerEnv({
      manifest: {
        capabilities: ["environment.drivers.register"],
        environmentDrivers: [{ driverKey: "daytona" }],
      },
      packageName: "@acme/plugin-fake-daytona",
      instanceInfo,
      processEnv: {
        DAYTONA_API_KEY: "daytona-token",
      },
    });

    expect(env).toEqual({
      ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
      ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
    });
  });

  it("does not pass a credential when the first-party package omits its expected driver key", () => {
    const env = buildPluginWorkerEnv({
      manifest: {
        capabilities: ["environment.drivers.register"],
        environmentDrivers: [{ driverKey: "kubernetes" }],
      },
      packageName: "@cockpit-orchestrator/plugin-daytona",
      instanceInfo,
      processEnv: {
        DAYTONA_API_KEY: "daytona-token",
      },
    });

    expect(env).toEqual({
      ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
      ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
    });
  });
});

describeEmbeddedPostgres("plugin database namespaces", () => {
  let db!: ReturnType<typeof createDb>;
  let tempDb: Awaited<ReturnType<typeof startEmbeddedPostgresTestDatabase>> | null = null;
  let packageRoots: string[] = [];

  beforeAll(async () => {
    tempDb = await startEmbeddedPostgresTestDatabase("orchestrator-plugin-db-");
    db = createDb(tempDb.connectionString);
  }, 20_000);

  afterEach(async () => {
    for (const pluginKey of ["orchestrator.dbtest", "orchestrator.escape", "orchestrator.refresh", multiMigrationPluginKey, llmWikiPluginKey]) {
      const namespace = derivePluginDatabaseNamespace(pluginKey);
      await db.execute(sql.raw(`DROP SCHEMA IF EXISTS "${namespace}" CASCADE`));
    }
    await db.execute(sql.raw(`DROP SCHEMA IF EXISTS "${derivePluginDatabaseNamespace(llmWikiPluginKey, "llm_wiki")}" CASCADE`));
    await db.delete(pluginMigrations);
    await db.delete(pluginDatabaseNamespaces);
    await db.delete(plugins);
    await db.delete(issueRelations);
    await db.delete(issues);
    await db.delete(companies);
    await Promise.all(packageRoots.map((root) => rm(root, { recursive: true, force: true })));
    packageRoots = [];
  });

  afterAll(async () => {
    await tempDb?.cleanup();
  });

  async function createPluginPackage(manifest: OrchestratorPluginManifestV1, migrationSql?: string) {
    const packageRoot = await mkdtemp(path.join(os.tmpdir(), "orchestrator-plugin-package-"));
    packageRoots.push(packageRoot);
    const migrationsDir = path.join(packageRoot, manifest.database!.migrationsDir);
    await mkdir(migrationsDir, { recursive: true });
    if (migrationSql !== undefined) {
      await writeFile(path.join(migrationsDir, "001_init.sql"), migrationSql, "utf8");
    }
    return packageRoot;
  }

  async function createInstallablePluginPackage(
    pluginManifest: OrchestratorPluginManifestV1,
    migrationSql?: string,
    packageName = pluginManifest.id,
  ) {
    const packageRoot = await createPluginPackage(pluginManifest, migrationSql);
    await writeFile(
      path.join(packageRoot, "package.json"),
      JSON.stringify({
        name: packageName,
        version: pluginManifest.version,
        type: "module",
        orchestratorPlugin: { manifest: "./manifest.js" },
      }),
      "utf8",
    );
    await writeFile(
      path.join(packageRoot, "manifest.js"),
      `export default ${JSON.stringify(pluginManifest, null, 2)};\n`,
      "utf8",
    );
    await mkdir(path.join(packageRoot, "dist"), { recursive: true });
    await writeFile(path.join(packageRoot, "dist", "worker.js"), "export {};\n", "utf8");
    return packageRoot;
  }

  async function installPluginRecord(manifest: OrchestratorPluginManifestV1) {
    const pluginId = randomUUID();
    await db.insert(plugins).values({
      id: pluginId,
      pluginKey: manifest.id,
      packageName: manifest.id,
      version: manifest.version,
      apiVersion: manifest.apiVersion,
      categories: manifest.categories,
      manifestJson: manifest,
      status: "installed",
      installOrder: 1,
    });
    return pluginId;
  }

  function manifest(pluginKey = "orchestrator.dbtest"): OrchestratorPluginManifestV1 {
    return {
      id: pluginKey,
      apiVersion: 1,
      version: "1.0.0",
      displayName: "DB Test",
      description: "Exercises restricted plugin database access.",
      author: "Orchestrator",
      categories: ["automation"],
      capabilities: [
        "database.namespace.migrate",
        "database.namespace.read",
        "database.namespace.write",
      ],
      entrypoints: { worker: "./dist/worker.js" },
      database: {
        migrationsDir: "migrations",
        coreReadTables: ["issues"],
      },
    };
  }

  it("applies multi-file plugin migrations through the production validator", async () => {
    const pluginManifest = manifest(multiMigrationPluginKey);
    const namespace = derivePluginDatabaseNamespace(pluginManifest.id);
    const packageRoot = await createPluginPackage(
      pluginManifest,
      `CREATE TABLE ${namespace}.source_rows (id uuid PRIMARY KEY, label text NOT NULL);`,
    );
    await writeFile(
      path.join(packageRoot, pluginManifest.database!.migrationsDir, "002_derived.sql"),
      `CREATE TABLE ${namespace}.derived_rows (
        id uuid PRIMARY KEY,
        source_id uuid NOT NULL REFERENCES ${namespace}.source_rows(id)
      );`,
      "utf8",
    );
    const pluginId = await installPluginRecord(pluginManifest);
    await pluginDatabaseService(db).applyMigrations(pluginId, pluginManifest, packageRoot);

    const migrations = await db
      .select()
      .from(pluginMigrations)
      .where(and(eq(pluginMigrations.pluginId, pluginId), eq(pluginMigrations.status, "applied")));
    expect(migrations).toHaveLength(2);
  });

  it("installs the branded LLM Wiki package into an empty database", async () => {
    const packageName = "@cockpit-orchestrator/plugin-llm-wiki";
    const packageRoot = await createInstallablePluginPackage(llmWikiManifest, undefined, packageName);
    const migrations = fileURLToPath(new URL("../../../packages/plugins/plugin-llm-wiki/migrations/", import.meta.url));
    await cp(migrations, path.join(packageRoot, "migrations"), { recursive: true });
    const loader = pluginLoader(db, { enableLocalFilesystem: false, enableNpmDiscovery: false });

    await loader.installPlugin({ localPath: packageRoot });

    const [installed] = await db.select().from(plugins).where(eq(plugins.pluginKey, llmWikiPluginKey));
    expect(installed?.packageName).toBe(packageName);
    expect(await pluginDatabaseService(db).getRuntimeNamespace(installed!.id)).toBe("plugin_llm_wiki_e0b02831b6");
    const applied = await db.select({ key: pluginMigrations.migrationKey, status: pluginMigrations.status })
      .from(pluginMigrations).where(eq(pluginMigrations.pluginId, installed!.id)).orderBy(pluginMigrations.migrationKey);
    expect(applied).toEqual([
      { key: "001_llm_wiki.sql", status: "applied" },
      { key: "002_orchestrator_distillation.sql", status: "applied" },
      { key: "003_spaces.sql", status: "applied" },
    ]);
  });

  it("preserves Wiki spaces and cursors across Orchestrator plugin updates and rollback", async () => {
    const pluginManifest = llmWikiManifest;
    expect(pluginManifest.id).toBe(llmWikiPluginKey);
    const bundledMigrations = fileURLToPath(new URL("../../../packages/plugins/plugin-llm-wiki/migrations/", import.meta.url));
    const packageName = "@cockpit-orchestrator/plugin-llm-wiki";
    const initialRoot = await createInstallablePluginPackage(pluginManifest, undefined, packageName);
    const nextVersion = "0.2.0";
    const updatedRoot = await createInstallablePluginPackage(
      { ...pluginManifest, version: nextVersion },
      undefined,
      packageName,
    );
    await cp(bundledMigrations, path.join(initialRoot, "migrations"), { recursive: true });
    await cp(bundledMigrations, path.join(updatedRoot, "migrations"), { recursive: true });

    const loader = pluginLoader(db, { enableLocalFilesystem: false, enableNpmDiscovery: false });
    await loader.installPlugin({ localPath: initialRoot });
    const [installed] = await db.select().from(plugins).where(eq(plugins.pluginKey, llmWikiPluginKey));
    expect(installed).toMatchObject({ packageName, version: pluginManifest.version });
    const pluginId = installed.id;
    const pluginDb = pluginDatabaseService(db);
    const namespace = "plugin_llm_wiki_e0b02831b6";
    expect(await pluginDb.getRuntimeNamespace(pluginId)).toBe(namespace);

    const readMigrationHistory = () =>
      db
        .select({
          migrationKey: pluginMigrations.migrationKey,
          checksum: pluginMigrations.checksum,
          status: pluginMigrations.status,
        })
        .from(pluginMigrations)
        .where(eq(pluginMigrations.pluginId, pluginId))
        .orderBy(pluginMigrations.migrationKey);
    const history = await readMigrationHistory();
    expect(history).toEqual([
      {
        migrationKey: "001_llm_wiki.sql",
        checksum: "5e488236b77e3ea1afaa7e76c874ae154a6e24bd8e0f04bdfc57f6033268ecde",
        status: "applied",
      },
      {
        migrationKey: "002_orchestrator_distillation.sql",
        checksum: "6a7c3c0e899c38425868aa1884615d03b1d305089533447bddabab407f8d08a4",
        status: "applied",
      },
      {
        migrationKey: "003_spaces.sql",
        checksum: "24d0894045668de6cbd4b7dcce1b28af5c8d7a79a0c02b07b899f8bc21c5c099",
        status: "applied",
      },
    ]);

    const companyId = randomUUID();
    const spaceId = randomUUID();
    const cursorId = randomUUID();
    const settings = { orchestratorIngestion: { enabled: true } };
    await db.insert(companies).values({
      id: companyId,
      name: "Retained Wiki",
      issuePrefix: "WIK",
      requireBoardApprovalForNewAgents: false,
    });
    await pluginDb.execute(
      pluginId,
      `INSERT INTO ${namespace}.wiki_spaces (id, company_id, slug, display_name, settings) VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [spaceId, companyId, "retained", "Existing Wiki Space", JSON.stringify(settings)],
    );
    await pluginDb.execute(
      pluginId,
      `INSERT INTO ${namespace}.orchestrator_distillation_cursors (id, company_id, wiki_id, space_id, source_scope, scope_key, pending_event_count) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [cursorId, companyId, "default", spaceId, "company", "retained", 17],
    );
    const expectRetainedWiki = async (version: string, pendingEventCount: number) => {
      const [record] = await db.select().from(plugins).where(eq(plugins.pluginKey, llmWikiPluginKey));
      expect(record).toMatchObject({ id: pluginId, packageName, version });
      expect(await pluginDb.getRuntimeNamespace(pluginId)).toBe(namespace);
      expect(await readMigrationHistory()).toEqual(history);
      const spaces = await pluginDb.query(
        pluginId,
        `SELECT display_name, settings FROM ${namespace}.wiki_spaces WHERE id = $1`,
        [spaceId],
      );
      expect(spaces).toEqual([{ display_name: "Existing Wiki Space", settings }]);
      const cursors = await pluginDb.query(
        pluginId,
        `SELECT source_kind, pending_event_count FROM ${namespace}.orchestrator_distillation_cursors WHERE id = $1`,
        [cursorId],
      );
      expect(cursors).toEqual([{ source_kind: "orchestrator_issue_history", pending_event_count: pendingEventCount }]);
    };

    const upgraded = await loader.upgradePlugin(pluginId, { localPath: updatedRoot });
    await pluginDb.applyMigrations(pluginId, upgraded.newManifest, upgraded.discovered.packagePath);
    await expectRetainedWiki(nextVersion, 17);
    await pluginDb.execute(
      pluginId,
      `UPDATE ${namespace}.orchestrator_distillation_cursors SET pending_event_count = $1 WHERE id = $2`,
      [18, cursorId],
    );

    const rolledBack = await loader.upgradePlugin(pluginId, { localPath: initialRoot });
    await pluginDb.applyMigrations(pluginId, rolledBack.newManifest, rolledBack.discovered.packagePath);
    await expectRetainedWiki(pluginManifest.version, 18);

    const constraintRows = Array.from(
      await db.execute(
        sql<{ table_name: string; conname: string; columns: string[] }>`
          SELECT t.relname AS table_name, c.conname, array_agg(a.attname ORDER BY constraint_columns.ordinality)::text[] AS columns
          FROM pg_constraint c
          JOIN pg_class t ON t.oid = c.conrelid
          JOIN unnest(c.conkey) WITH ORDINALITY AS constraint_columns(attnum, ordinality) ON true
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = constraint_columns.attnum
          WHERE c.connamespace = ${namespace}::regnamespace AND c.contype = 'u'
          GROUP BY t.relname, c.conname
          ORDER BY t.relname, c.conname
        `,
      ) as Iterable<{ table_name: string; conname: string; columns: string[] }>,
    );
    const constraints = constraintRows.map((row) => row.conname);
    const uniqueColumnSets = new Set(
      constraintRows.map((row) => `${row.table_name}:${row.columns.join(",")}`),
    );
    expect(constraints).toEqual(
      expect.arrayContaining([
        "wiki_pages_company_wiki_space_path_key",
        "distillation_cursors_company_wiki_space_scope_key",
        "distillation_work_items_company_wiki_space_idempotency_key",
        "page_bindings_company_wiki_space_page_path_key",
      ]),
    );
    expect(constraints).not.toContain("wiki_pages_company_id_wiki_id_path_key");
    expect(uniqueColumnSets).not.toContain("wiki_pages:company_id,wiki_id,path");
    expect(uniqueColumnSets).not.toContain("orchestrator_distillation_cursors:company_id,wiki_id,source_scope,scope_key,source_kind");
    expect(uniqueColumnSets).not.toContain("orchestrator_distillation_work_items:company_id,wiki_id,idempotency_key");
    expect(uniqueColumnSets).not.toContain("orchestrator_page_bindings:company_id,wiki_id,page_path");
  });

  it("applies migrations once and allows whitelisted core joins at runtime", async () => {
    const pluginManifest = manifest();
    const namespace = derivePluginDatabaseNamespace(pluginManifest.id);
    const packageRoot = await createPluginPackage(
      pluginManifest,
      `
      CREATE TABLE ${namespace}.mission_rows (
        id uuid PRIMARY KEY,
        issue_id uuid NOT NULL REFERENCES public.issues(id),
        label text NOT NULL
      );
      `,
    );
    const pluginId = await installPluginRecord(pluginManifest);
    const companyId = randomUUID();
    const issueId = randomUUID();
    await db.insert(companies).values({
      id: companyId,
      name: "Orchestrator",
      issuePrefix: "TST",
      requireBoardApprovalForNewAgents: false,
    });
    await db.insert(issues).values({
      id: issueId,
      companyId,
      title: "Joined issue",
      status: "todo",
      priority: "medium",
      identifier: "TST-1",
    });

    const pluginDb = pluginDatabaseService(db);
    await pluginDb.applyMigrations(pluginId, pluginManifest, packageRoot);
    await pluginDb.applyMigrations(pluginId, pluginManifest, packageRoot);

    await pluginDb.execute(
      pluginId,
      `INSERT INTO ${namespace}.mission_rows (id, issue_id, label) VALUES ($1, $2, $3)`,
      [randomUUID(), issueId, "alpha"],
    );
    const rows = await pluginDb.query<{ label: string; title: string }>(
      pluginId,
      `SELECT m.label, i.title FROM ${namespace}.mission_rows m JOIN public.issues i ON i.id = m.issue_id`,
    );
    expect(rows).toEqual([{ label: "alpha", title: "Joined issue" }]);

    const migrations = await db
      .select()
      .from(pluginMigrations)
      .where(and(eq(pluginMigrations.pluginId, pluginId), eq(pluginMigrations.status, "applied")));
    expect(migrations).toHaveLength(1);
  });

  it("rejects runtime writes to public core tables", async () => {
    const pluginManifest = manifest();
    const namespace = derivePluginDatabaseNamespace(pluginManifest.id);
    const packageRoot = await createPluginPackage(
      pluginManifest,
      `CREATE TABLE ${namespace}.notes (id uuid PRIMARY KEY, body text NOT NULL);`,
    );
    const pluginId = await installPluginRecord(pluginManifest);
    const pluginDb = pluginDatabaseService(db);
    await pluginDb.applyMigrations(pluginId, pluginManifest, packageRoot);

    await expect(
      pluginDb.execute(pluginId, "UPDATE public.issues SET title = $1", ["bad"]),
    ).rejects.toThrow(/plugin namespace/i);
  });

  it("records a failed migration when SQL escapes the plugin namespace", async () => {
    const pluginManifest = manifest("orchestrator.escape");
    const packageRoot = await createPluginPackage(
      pluginManifest,
      "CREATE TABLE public.plugin_escape (id uuid PRIMARY KEY);",
    );
    const pluginId = await installPluginRecord(pluginManifest);

    await expect(
      pluginDatabaseService(db).applyMigrations(pluginId, pluginManifest, packageRoot),
    ).rejects.toThrow(/public\.plugin_escape|public/i);

    const [migration] = await db
      .select()
      .from(pluginMigrations)
      .where(eq(pluginMigrations.pluginId, pluginId));
    expect(migration?.status).toBe("failed");
  });

  it("rolls back plugin install when migration validation fails", async () => {
    const pluginManifest = manifest("orchestrator.escape");
    const namespace = derivePluginDatabaseNamespace(pluginManifest.id);
    const packageRoot = await createInstallablePluginPackage(
      pluginManifest,
      "CREATE TABLE public.plugin_escape (id uuid PRIMARY KEY);",
    );
    const loader = pluginLoader(db, {
      enableLocalFilesystem: false,
      enableNpmDiscovery: false,
    });

    await expect(loader.installPlugin({ localPath: packageRoot }))
      .rejects.toThrow(/public\.plugin_escape|public/i);

    const installedPlugins = await db
      .select()
      .from(plugins)
      .where(eq(plugins.pluginKey, pluginManifest.id));
    const namespaces = await db
      .select()
      .from(pluginDatabaseNamespaces)
      .where(eq(pluginDatabaseNamespaces.pluginKey, pluginManifest.id));
    const migrations = await db
      .select()
      .from(pluginMigrations)
      .where(eq(pluginMigrations.pluginKey, pluginManifest.id));
    const schemaRows = Array.from(
      await db.execute(
        sql<{ schema_name: string }>`SELECT schema_name FROM information_schema.schemata WHERE schema_name = ${namespace}`,
      ) as Iterable<{ schema_name: string }>,
    );

    expect(installedPlugins).toHaveLength(0);
    expect(namespaces).toHaveLength(0);
    expect(migrations).toHaveLength(0);
    expect(schemaRows).toHaveLength(0);
  });

  it("refreshes persisted manifests from disk before activation", async () => {
    const staleManifest = manifest("orchestrator.refresh");
    const refreshedManifest: OrchestratorPluginManifestV1 = {
      ...staleManifest,
      capabilities: [...staleManifest.capabilities, "agent.tools.register"],
      database: {
        ...staleManifest.database!,
        coreReadTables: ["companies"],
      },
      tools: [
        {
          name: "db-smoke",
          displayName: "DB Smoke",
          description: "Exercises plugin tool registration worker lookup.",
          parametersSchema: { type: "object", properties: {} },
        },
      ],
    };
    const namespace = derivePluginDatabaseNamespace(refreshedManifest.id);
    const packageRoot = await createInstallablePluginPackage(
      refreshedManifest,
      `
      CREATE TABLE ${namespace}.company_refs (
        id uuid PRIMARY KEY,
        company_id uuid NOT NULL REFERENCES public.companies(id)
      );
      `,
    );
    const pluginId = await installPluginRecord(staleManifest);
    await db
      .update(plugins)
      .set({
        packagePath: packageRoot,
        status: "ready",
      })
      .where(eq(plugins.id, pluginId));

    const workerManager = {
      startWorker: vi.fn().mockResolvedValue(undefined),
      stopAll: vi.fn().mockResolvedValue(undefined),
    };
    const toolDispatcher = {
      registerPluginTools: vi.fn(),
    };
    const loader = pluginLoader(db, {
      enableLocalFilesystem: false,
      enableNpmDiscovery: false,
    }, {
      workerManager,
      eventBus: {
        forPlugin: vi.fn(() => ({})),
        subscriptionCount: vi.fn(() => 0),
      },
      jobScheduler: {
        registerPlugin: vi.fn().mockResolvedValue(undefined),
        stop: vi.fn(),
      },
      jobStore: {
        syncJobDeclarations: vi.fn().mockResolvedValue(undefined),
      },
      toolDispatcher,
      lifecycleManager: {
        markError: vi.fn().mockResolvedValue(undefined),
      },
      buildHostHandlers: vi.fn(() => ({})),
      instanceInfo: {
        instanceId: "test-instance",
        hostVersion: "1.0.0",
        deploymentMode: "authenticated",
        deploymentExposure: "public",
      },
    } as never);

    const result = await loader.loadSingle(pluginId);

    expect(result.success).toBe(true);
    expect(workerManager.startWorker).toHaveBeenCalledWith(
      pluginId,
      expect.objectContaining({
        databaseNamespace: namespace,
        env: {
          ORCHESTRATOR_DEPLOYMENT_MODE: "authenticated",
          ORCHESTRATOR_DEPLOYMENT_EXPOSURE: "public",
        },
        manifest: expect.objectContaining({
          database: expect.objectContaining({ coreReadTables: ["companies"] }),
        }),
      }),
    );
    expect(toolDispatcher.registerPluginTools).toHaveBeenCalledWith(
      refreshedManifest.id,
      expect.objectContaining({
        tools: refreshedManifest.tools,
      }),
      pluginId,
    );
    const [plugin] = await db
      .select()
      .from(plugins)
      .where(eq(plugins.id, pluginId));
    expect(plugin?.manifestJson.database?.coreReadTables).toEqual(["companies"]);
  });

  it("rejects checksum changes for already applied migrations", async () => {
    const pluginManifest = manifest();
    const namespace = derivePluginDatabaseNamespace(pluginManifest.id);
    const packageRoot = await createPluginPackage(
      pluginManifest,
      `CREATE TABLE ${namespace}.checksum_rows (id uuid PRIMARY KEY);`,
    );
    const pluginId = await installPluginRecord(pluginManifest);
    const pluginDb = pluginDatabaseService(db);
    await pluginDb.applyMigrations(pluginId, pluginManifest, packageRoot);

    await writeFile(
      path.join(packageRoot, "migrations", "001_init.sql"),
      `CREATE TABLE ${namespace}.checksum_rows (id uuid PRIMARY KEY, note text);`,
      "utf8",
    );

    await expect(pluginDb.applyMigrations(pluginId, pluginManifest, packageRoot))
      .rejects.toThrow(/checksum mismatch/i);
  });
});
