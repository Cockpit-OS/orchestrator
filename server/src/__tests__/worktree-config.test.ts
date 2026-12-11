import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { orchestratorConfigSchema } from "@cockpit-orchestrator/shared";
import {
  applyRuntimePortSelectionToConfig,
  maybePersistWorktreeRuntimePorts,
  maybeRepairLegacyWorktreeConfigAndEnvFiles,
} from "../worktree-config.js";

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_CWD = process.cwd();

// The ambient shell can carry real ORCHESTRATOR_* settings (agent shells export
// ORCHESTRATOR_CONFIG pointing at the live default instance). Repair helpers
// resolve paths from these, so a test that forgets to override one would
// otherwise rewrite the machine's real config/env files.
beforeEach(() => {
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("ORCHESTRATOR_")) {
      delete process.env[key];
    }
  }
  process.env.ORCHESTRATOR_INSTANCE_ID = "default";
});

afterEach(() => {
  process.chdir(ORIGINAL_CWD);

  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) {
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    process.env[key] = value;
  }
});

function buildLegacyConfig(sharedRoot: string, publicBaseUrl = "http://127.0.0.1:3100") {
  return {
    $meta: {
      version: 1,
      updatedAt: "2026-03-26T00:00:00.000Z",
      source: "configure",
    },
    database: {
      mode: "embedded-postgres" as const,
      embeddedPostgresDataDir: path.join(sharedRoot, "db"),
      embeddedPostgresPort: 54329,
      backup: {
        enabled: true,
        intervalMinutes: 60,
        retentionDays: 30,
        dir: path.join(sharedRoot, "data", "backups"),
      },
    },
    logging: {
      mode: "file" as const,
      logDir: path.join(sharedRoot, "logs"),
    },
    server: {
      deploymentMode: "local_trusted" as const,
      exposure: "private" as const,
      host: "127.0.0.1",
      port: 3100,
      allowedHostnames: [],
      serveUi: true,
    },
    auth: {
      baseUrlMode: "explicit" as const,
      publicBaseUrl,
      disableSignUp: false,
    },
    storage: {
      provider: "local_disk" as const,
      localDisk: {
        baseDir: path.join(sharedRoot, "data", "storage"),
      },
      s3: {
        bucket: "orchestrator",
        region: "us-east-1",
        prefix: "",
        forcePathStyle: false,
      },
    },
    secrets: {
      provider: "local_encrypted" as const,
      strictMode: false,
      localEncrypted: {
        keyFilePath: path.join(sharedRoot, "secrets", "master.key"),
      },
    },
  };
}

function buildIsolatedConfig(instanceRoot: string, serverPort: number, databasePort: number) {
  const config = buildLegacyConfig(instanceRoot, `http://127.0.0.1:${serverPort}`);
  return {
    ...config,
    database: {
      ...config.database,
      embeddedPostgresPort: databasePort,
      backup: {
        ...config.database.backup,
        enabled: false,
      },
    },
    server: {
      ...config.server,
      port: serverPort,
    },
  };
}

describe("worktree config repair", () => {
  it("repairs legacy repo-local worktree config and env files into an isolated instance", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-repair-"));
    const worktreeRoot = path.join(tempRoot, "PAP-884-ai-commits-component");
    const orchestratorDir = path.join(worktreeRoot, ".orchestrator");
    const configPath = path.join(orchestratorDir, "config.json");
    const envPath = path.join(orchestratorDir, ".env");
    const sharedRoot = path.join(tempRoot, ".orchestrator", "instances", "default");
    const isolatedHome = path.join(tempRoot, ".orchestrator-worktrees");

    await fs.mkdir(orchestratorDir, { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(buildLegacyConfig(sharedRoot), null, 2) + "\n", "utf8");
    await fs.writeFile(
      envPath,
      [
        "# Orchestrator environment variables",
        "ORCHESTRATOR_IN_WORKTREE=true",
        "ORCHESTRATOR_WORKTREE_NAME=PAP-884-ai-commits-component",
        "ORCHESTRATOR_AGENT_JWT_SECRET=shared-secret",
        "",
      ].join("\n"),
      "utf8",
    );

    process.chdir(worktreeRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "PAP-884-ai-commits-component";
    process.env.ORCHESTRATOR_WORKTREES_DIR = isolatedHome;
    delete process.env.PORT;
    delete process.env.ORCHESTRATOR_HOME;
    delete process.env.ORCHESTRATOR_INSTANCE_ID;
    delete process.env.ORCHESTRATOR_CONFIG;
    delete process.env.ORCHESTRATOR_CONTEXT;

    const result = maybeRepairLegacyWorktreeConfigAndEnvFiles();

    expect(result).toEqual({
      repairedConfig: true,
      repairedEnv: true,
    });

    const repairedConfig = JSON.parse(await fs.readFile(configPath, "utf8"));
    const repairedEnv = await fs.readFile(envPath, "utf8");
    const instanceRoot = path.join(isolatedHome, "instances", "pap-884-ai-commits-component");

    expect(repairedConfig.database.embeddedPostgresDataDir).toBe(path.join(instanceRoot, "db"));
    expect(repairedConfig.database.backup.enabled).toBe(false);
    expect(repairedConfig.database.backup.dir).toBe(path.join(instanceRoot, "data", "backups"));
    expect(repairedConfig.logging.logDir).toBe(path.join(instanceRoot, "logs"));
    expect(repairedConfig.storage.localDisk.baseDir).toBe(path.join(instanceRoot, "data", "storage"));
    expect(repairedConfig.secrets.localEncrypted.keyFilePath).toBe(path.join(instanceRoot, "secrets", "master.key"));
    expect(repairedEnv).toContain(`ORCHESTRATOR_HOME=${JSON.stringify(isolatedHome)}`);
    expect(repairedEnv).toContain('ORCHESTRATOR_INSTANCE_ID="pap-884-ai-commits-component"');
    expect(repairedEnv).toContain(`ORCHESTRATOR_CONFIG=${JSON.stringify(await fs.realpath(configPath))}`);
    expect(repairedEnv).toContain(`ORCHESTRATOR_CONTEXT=${JSON.stringify(path.join(isolatedHome, "context.json"))}`);
    expect(repairedEnv).toContain('ORCHESTRATOR_DB_BACKUP_ENABLED="false"');
    expect(repairedEnv).toContain("ORCHESTRATOR_AGENT_JWT_SECRET=shared-secret");
    expect(repairedEnv).toContain("ORCHESTRATOR_TOOL_ACTION_SIGNING_SECRET=");
    expect(process.env.ORCHESTRATOR_HOME).toBe(isolatedHome);
    expect(process.env.PORT).toBe("3101");
    expect(process.env.ORCHESTRATOR_INSTANCE_ID).toBe("pap-884-ai-commits-component");
    expect(process.env.ORCHESTRATOR_DB_BACKUP_ENABLED).toBe("false");
    expect(process.env.ORCHESTRATOR_TOOL_ACTION_SIGNING_SECRET).toHaveLength(64);
  });

  it("disables backups in an otherwise isolated existing worktree config", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-backup-migration-"));
    const worktreeRoot = path.join(tempRoot, "disable-worktree-backups");
    const orchestratorDir = path.join(worktreeRoot, ".orchestrator");
    const configPath = path.join(orchestratorDir, "config.json");
    const envPath = path.join(orchestratorDir, ".env");
    const isolatedHome = path.join(tempRoot, ".orchestrator-worktrees");
    const instanceRoot = path.join(isolatedHome, "instances", "disable-worktree-backups");

    await fs.mkdir(orchestratorDir, { recursive: true });
    const legacyIsolatedConfig = buildIsolatedConfig(instanceRoot, 3110, 54339);
    legacyIsolatedConfig.database.backup.enabled = true;
    await fs.writeFile(configPath, JSON.stringify(legacyIsolatedConfig, null, 2) + "\n", "utf8");
    await fs.writeFile(
      envPath,
      [
        "# Orchestrator environment variables",
        "# Keep this operator note during repair",
        `ORCHESTRATOR_HOME=${JSON.stringify(isolatedHome)}`,
        'ORCHESTRATOR_INSTANCE_ID="disable-worktree-backups"',
        `ORCHESTRATOR_CONFIG=${JSON.stringify(configPath)}`,
        'ORCHESTRATOR_DB_BACKUP_ENABLED="true" # managed worktree policy',
        'ORCHESTRATOR_IN_WORKTREE="true"',
        'ORCHESTRATOR_WORKTREE_NAME="disable-worktree-backups"',
        "# Keep this trailing note too",
        "",
      ].join("\n"),
      "utf8",
    );

    process.chdir(worktreeRoot);
    process.env.ORCHESTRATOR_HOME = isolatedHome;
    process.env.ORCHESTRATOR_INSTANCE_ID = "disable-worktree-backups";
    process.env.ORCHESTRATOR_CONFIG = configPath;
    process.env.ORCHESTRATOR_DB_BACKUP_ENABLED = "true";
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "disable-worktree-backups";

    const result = maybeRepairLegacyWorktreeConfigAndEnvFiles();
    const repairedConfig = JSON.parse(await fs.readFile(configPath, "utf8"));
    const repairedEnv = await fs.readFile(envPath, "utf8");

    expect(result).toEqual({ repairedConfig: true, repairedEnv: true });
    expect(repairedConfig.database.backup.enabled).toBe(false);
    expect(repairedEnv).toContain(
      'ORCHESTRATOR_DB_BACKUP_ENABLED="false" # managed worktree policy',
    );
    expect(repairedEnv).toContain("# Keep this operator note during repair");
    expect(repairedEnv).toContain("# Keep this trailing note too");
    expect(process.env.ORCHESTRATOR_DB_BACKUP_ENABLED).toBe("false");
  });

  it("preserves an externally supplied PORT while repairing worktree config", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-repair-external-port-"));
    const worktreeRoot = path.join(tempRoot, "PAP-10341-runtime-managed-port");
    const orchestratorDir = path.join(worktreeRoot, ".orchestrator");
    const configPath = path.join(orchestratorDir, "config.json");
    const envPath = path.join(orchestratorDir, ".env");
    const sharedRoot = path.join(tempRoot, ".orchestrator", "instances", "default");
    const isolatedHome = path.join(tempRoot, ".orchestrator-worktrees");

    await fs.mkdir(orchestratorDir, { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(buildLegacyConfig(sharedRoot), null, 2) + "\n", "utf8");
    await fs.writeFile(
      envPath,
      [
        "# Orchestrator environment variables",
        "ORCHESTRATOR_IN_WORKTREE=true",
        "ORCHESTRATOR_WORKTREE_NAME=PAP-10341-runtime-managed-port",
        "",
      ].join("\n"),
      "utf8",
    );

    process.chdir(worktreeRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "PAP-10341-runtime-managed-port";
    process.env.ORCHESTRATOR_WORKTREES_DIR = isolatedHome;
    process.env.PORT = "32987";
    delete process.env.ORCHESTRATOR_HOME;
    delete process.env.ORCHESTRATOR_INSTANCE_ID;
    delete process.env.ORCHESTRATOR_CONFIG;
    delete process.env.ORCHESTRATOR_CONTEXT;

    const result = maybeRepairLegacyWorktreeConfigAndEnvFiles();
    const repairedConfig = JSON.parse(await fs.readFile(configPath, "utf8"));

    expect(result.repairedConfig).toBe(true);
    expect(repairedConfig.server.port).toBe(3101);
    expect(process.env.PORT).toBe("32987");
    expect(process.env.ORCHESTRATOR_HOME).toBe(isolatedHome);
  });

  it("never rewrites a main-instance env when ambient worktree flags leak into the process", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-leak-"));
    const homeDir = path.join(tempRoot, ".orchestrator");
    const instanceRoot = path.join(homeDir, "instances", "default");
    const configPath = path.join(instanceRoot, "config.json");
    const envPath = path.join(instanceRoot, ".env");

    await fs.mkdir(instanceRoot, { recursive: true });
    const originalConfig = JSON.stringify(buildLegacyConfig(instanceRoot), null, 2) + "\n";
    await fs.writeFile(configPath, originalConfig, "utf8");
    const cleanEnv = [
      "# Orchestrator environment variables",
      "# Generated by `orchestrator onboard`",
      `ORCHESTRATOR_HOME=${JSON.stringify(homeDir)}`,
      'ORCHESTRATOR_INSTANCE_ID="default"',
      `ORCHESTRATOR_CONFIG=${JSON.stringify(configPath)}`,
      "",
    ].join("\n");
    await fs.writeFile(envPath, cleanEnv, "utf8");

    process.chdir(tempRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "PAP-884-ai-commits-component";
    process.env.ORCHESTRATOR_HOME = homeDir;
    process.env.ORCHESTRATOR_INSTANCE_ID = "default";
    process.env.ORCHESTRATOR_CONFIG = configPath;
    delete process.env.ORCHESTRATOR_CONTEXT;

    const result = maybeRepairLegacyWorktreeConfigAndEnvFiles();

    expect(result).toEqual({ repairedConfig: false, repairedEnv: false });
    expect(await fs.readFile(envPath, "utf8")).toBe(cleanEnv);
    expect(await fs.readFile(configPath, "utf8")).toBe(originalConfig);
    expect(process.env.ORCHESTRATOR_HOME).toBe(homeDir);
    expect(process.env.ORCHESTRATOR_INSTANCE_ID).toBe("default");
  });

  it("does not persist runtime ports into a main-instance config when ambient worktree flags leak in", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-leak-ports-"));
    const homeDir = path.join(tempRoot, ".orchestrator");
    const instanceRoot = path.join(homeDir, "instances", "default");
    const configPath = path.join(instanceRoot, "config.json");

    await fs.mkdir(instanceRoot, { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(buildLegacyConfig(instanceRoot), null, 2) + "\n", "utf8");

    process.chdir(tempRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "PAP-884-ai-commits-component";
    process.env.ORCHESTRATOR_HOME = homeDir;
    process.env.ORCHESTRATOR_INSTANCE_ID = "default";
    process.env.ORCHESTRATOR_CONFIG = configPath;
    delete process.env.PORT;
    delete process.env.DATABASE_URL;

    maybePersistWorktreeRuntimePorts({ serverPort: 3999, databasePort: 54399 });

    const writtenConfig = JSON.parse(await fs.readFile(configPath, "utf8"));
    expect(writtenConfig.server.port).toBe(3100);
    expect(writtenConfig.database.embeddedPostgresPort).toBe(54329);
  });

  it("does not adopt a .orchestrator config whose own env does not declare a worktree", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-unattested-"));
    const repoRoot = path.join(tempRoot, "repo");
    const orchestratorDir = path.join(repoRoot, ".orchestrator");
    const configPath = path.join(orchestratorDir, "config.json");
    const envPath = path.join(orchestratorDir, ".env");

    await fs.mkdir(orchestratorDir, { recursive: true });
    const originalConfig =
      JSON.stringify(buildLegacyConfig(path.join(tempRoot, "shared")), null, 2) + "\n";
    await fs.writeFile(configPath, originalConfig, "utf8");
    const nonWorktreeEnv = [
      "# Orchestrator environment variables",
      `ORCHESTRATOR_CONFIG=${JSON.stringify(configPath)}`,
      "",
    ].join("\n");
    await fs.writeFile(envPath, nonWorktreeEnv, "utf8");

    process.chdir(repoRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "PAP-884-ai-commits-component";
    process.env.ORCHESTRATOR_WORKTREES_DIR = path.join(tempRoot, ".orchestrator-worktrees");
    delete process.env.ORCHESTRATOR_HOME;
    delete process.env.ORCHESTRATOR_INSTANCE_ID;
    delete process.env.ORCHESTRATOR_CONFIG;

    const result = maybeRepairLegacyWorktreeConfigAndEnvFiles();

    expect(result).toEqual({ repairedConfig: false, repairedEnv: false });
    expect(await fs.readFile(envPath, "utf8")).toBe(nonWorktreeEnv);
    expect(await fs.readFile(configPath, "utf8")).toBe(originalConfig);
  });

  it("avoids sibling worktree ports when repairing legacy configs", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-repair-ports-"));
    const worktreeRoot = path.join(tempRoot, "PAP-880-thumbs-capture-for-evals-feature");
    const orchestratorDir = path.join(worktreeRoot, ".orchestrator");
    const configPath = path.join(orchestratorDir, "config.json");
    const envPath = path.join(orchestratorDir, ".env");
    const sharedRoot = path.join(tempRoot, ".orchestrator", "instances", "default");
    const isolatedHome = path.join(tempRoot, ".orchestrator-worktrees");
    const siblingInstanceRoot = path.join(isolatedHome, "instances", "pap-878-create-a-mine-tab-in-inbox");

    await fs.mkdir(orchestratorDir, { recursive: true });
    await fs.mkdir(siblingInstanceRoot, { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(buildLegacyConfig(sharedRoot), null, 2) + "\n", "utf8");
    await fs.writeFile(
      envPath,
      [
        "# Orchestrator environment variables",
        "ORCHESTRATOR_IN_WORKTREE=true",
        "ORCHESTRATOR_WORKTREE_NAME=PAP-880-thumbs-capture-for-evals-feature",
        "",
      ].join("\n"),
      "utf8",
    );
    const siblingConfig = buildLegacyConfig(siblingInstanceRoot);
    await fs.writeFile(
      path.join(siblingInstanceRoot, "config.json"),
      JSON.stringify(
        {
          ...siblingConfig,
          database: {
            ...siblingConfig.database,
            embeddedPostgresPort: 54330,
          },
          server: {
            ...siblingConfig.server,
            port: 3101,
          },
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );

    process.chdir(worktreeRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "PAP-880-thumbs-capture-for-evals-feature";
    process.env.ORCHESTRATOR_WORKTREES_DIR = isolatedHome;
    delete process.env.ORCHESTRATOR_HOME;
    delete process.env.ORCHESTRATOR_INSTANCE_ID;
    delete process.env.ORCHESTRATOR_CONFIG;
    delete process.env.ORCHESTRATOR_CONTEXT;

    const result = maybeRepairLegacyWorktreeConfigAndEnvFiles();
    const repairedConfig = JSON.parse(await fs.readFile(configPath, "utf8"));

    expect(result.repairedConfig).toBe(true);
    expect(repairedConfig.server.port).toBe(3102);
    expect(repairedConfig.database.embeddedPostgresPort).toBe(54331);
  });

  it("serializes and persists cross-repo worktree port reservations", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-port-registry-"));
    const isolatedHome = path.join(tempRoot, ".orchestrator-worktrees");
    const firstWorktreeRoot = path.join(tempRoot, "repo-one", "PAP-14013-import-bulk-skills");
    const secondWorktreeRoot = path.join(tempRoot, "repo-two", "PAP-14069-port-conflicts");
    const firstConfigPath = path.join(firstWorktreeRoot, ".orchestrator", "config.json");
    const secondConfigPath = path.join(secondWorktreeRoot, ".orchestrator", "config.json");

    const writeWorktree = async (
      worktreeRoot: string,
      name: string,
      databaseMode: "embedded-postgres" | "postgres" = "embedded-postgres",
    ) => {
      const orchestratorDir = path.join(worktreeRoot, ".orchestrator");
      const instanceRoot = path.join(isolatedHome, "instances", name.toLowerCase());
      const config = buildIsolatedConfig(instanceRoot, 45439, 55439);
      await fs.mkdir(orchestratorDir, { recursive: true });
      await fs.writeFile(
        path.join(orchestratorDir, "config.json"),
        `${JSON.stringify({
          ...config,
          database: {
            ...config.database,
            mode: databaseMode,
            ...(databaseMode === "postgres"
              ? { connectionString: "postgres://orchestrator:orchestrator@127.0.0.1:55439/orchestrator" }
              : {}),
          },
        }, null, 2)}\n`,
        "utf8",
      );
      await fs.writeFile(
        path.join(orchestratorDir, ".env"),
        [
          "# Orchestrator environment variables",
          "ORCHESTRATOR_IN_WORKTREE=true",
          `ORCHESTRATOR_WORKTREE_NAME=${name}`,
          `ORCHESTRATOR_HOME=${JSON.stringify(isolatedHome)}`,
          `ORCHESTRATOR_INSTANCE_ID=${name.toLowerCase()}`,
          `ORCHESTRATOR_CONFIG=${JSON.stringify(path.join(orchestratorDir, "config.json"))}`,
          "",
        ].join("\n"),
        "utf8",
      );
    };

    const activateWorktree = (worktreeRoot: string, name: string) => {
      process.chdir(worktreeRoot);
      process.env.ORCHESTRATOR_IN_WORKTREE = "true";
      process.env.ORCHESTRATOR_WORKTREE_NAME = name;
      process.env.ORCHESTRATOR_WORKTREES_DIR = isolatedHome;
      process.env.ORCHESTRATOR_HOME = isolatedHome;
      process.env.ORCHESTRATOR_INSTANCE_ID = name.toLowerCase();
      process.env.ORCHESTRATOR_CONFIG = path.join(worktreeRoot, ".orchestrator", "config.json");
      delete process.env.PORT;
      delete process.env.DATABASE_URL;
    };

    await writeWorktree(firstWorktreeRoot, "PAP-14013-import-bulk-skills", "postgres");
    await writeWorktree(secondWorktreeRoot, "PAP-14069-port-conflicts");
    const staleLockPath = path.join(isolatedHome, ".worktree-port-reservations.lock");
    await fs.mkdir(staleLockPath, { recursive: true });
    const staleLockTime = new Date(Date.now() - 6_000);
    await fs.utimes(staleLockPath, staleLockTime, staleLockTime);
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    activateWorktree(firstWorktreeRoot, "PAP-14013-import-bulk-skills");
    expect(maybeRepairLegacyWorktreeConfigAndEnvFiles().repairedConfig).toBe(false);
    await expect(fs.stat(staleLockPath)).rejects.toMatchObject({ code: "ENOENT" });

    activateWorktree(secondWorktreeRoot, "PAP-14069-port-conflicts");
    expect(maybeRepairLegacyWorktreeConfigAndEnvFiles().repairedConfig).toBe(true);

    const firstConfig = JSON.parse(await fs.readFile(firstConfigPath, "utf8"));
    const secondConfig = JSON.parse(await fs.readFile(secondConfigPath, "utf8"));
    const registry = JSON.parse(
      await fs.readFile(path.join(isolatedHome, "worktree-port-reservations.json"), "utf8"),
    );

    expect(firstConfig.server.port).toBe(45439);
    expect(firstConfig.database.embeddedPostgresPort).toBe(55439);
    expect(secondConfig.server.port).toBe(45440);
    expect(secondConfig.database.embeddedPostgresPort).toBe(55440);
    expect(secondConfig.auth.publicBaseUrl).toBe("http://127.0.0.1:45440/");
    expect(registry.configPaths).toEqual([firstConfigPath, secondConfigPath].sort());
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("Worktree port conflict detected"));
    expect(warning).toHaveBeenCalledWith(expect.stringContaining("server: 45439 -> 45440"));

    warning.mockClear();
    expect(maybeRepairLegacyWorktreeConfigAndEnvFiles().repairedConfig).toBe(false);
    const persistedConfig = JSON.parse(await fs.readFile(secondConfigPath, "utf8"));
    expect(persistedConfig.server.port).toBe(45440);
    expect(persistedConfig.database.embeddedPostgresPort).toBe(55440);
    expect(warning).not.toHaveBeenCalled();
  });

  it("ignores stale migrated env paths when the dev runner resolved the local config", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-migrated-env-"));
    const worktreeRoot = path.join(tempRoot, "PAP-9940-what-can-we-learn");
    const orchestratorDir = path.join(worktreeRoot, ".orchestrator");
    const configPath = path.join(orchestratorDir, "config.json");
    const envPath = path.join(orchestratorDir, ".env");
    const oldHome = "/old/home/.orchestrator-worktrees";
    const isolatedHome = path.join(tempRoot, ".orchestrator-worktrees");

    await fs.mkdir(orchestratorDir, { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(buildLegacyConfig(oldHome), null, 2) + "\n", "utf8");
    await fs.writeFile(
      envPath,
      [
        "# Orchestrator environment variables",
        "ORCHESTRATOR_HOME=/old/home/.orchestrator-worktrees",
        "ORCHESTRATOR_INSTANCE_ID=pap-9940-what-can-we-learn",
        "ORCHESTRATOR_CONFIG=/old/home/orchestrator/.orchestrator/worktrees/PAP-9940-what-can-we-learn/.orchestrator/config.json",
        "ORCHESTRATOR_CONTEXT=/old/home/.orchestrator-worktrees/context.json",
        "ORCHESTRATOR_IN_WORKTREE=true",
        "ORCHESTRATOR_WORKTREE_NAME=PAP-9940-what-can-we-learn",
        "",
      ].join("\n"),
      "utf8",
    );

    process.chdir(worktreeRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_CONFIG = configPath;
    process.env.ORCHESTRATOR_WORKTREES_DIR = isolatedHome;
    delete process.env.ORCHESTRATOR_HOME;
    delete process.env.ORCHESTRATOR_INSTANCE_ID;
    delete process.env.ORCHESTRATOR_CONTEXT;

    const result = maybeRepairLegacyWorktreeConfigAndEnvFiles();
    const repairedConfig = JSON.parse(await fs.readFile(configPath, "utf8"));
    const repairedEnv = await fs.readFile(envPath, "utf8");
    const instanceRoot = path.join(isolatedHome, "instances", "pap-9940-what-can-we-learn");

    expect(result).toEqual({
      repairedConfig: true,
      repairedEnv: true,
    });
    expect(repairedConfig.database.embeddedPostgresDataDir).toBe(path.join(instanceRoot, "db"));
    expect(repairedConfig.secrets.localEncrypted.keyFilePath).toBe(path.join(instanceRoot, "secrets", "master.key"));
    expect(repairedEnv).toContain(`ORCHESTRATOR_HOME=${JSON.stringify(isolatedHome)}`);
    expect(repairedEnv).toContain(`ORCHESTRATOR_CONFIG=${JSON.stringify(configPath)}`);
    expect(repairedEnv).not.toContain("/old/home");
  });

  it("does not persist transient runtime home overrides over repo-local worktree env", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-runtime-override-"));
    const isolatedHome = path.join(tempRoot, ".orchestrator-worktrees");
    const transientHome = path.join(tempRoot, "tests", "e2e", ".tmp", "multiuser-authenticated");
    const worktreeRoot = path.join(tempRoot, "PAP-989-multi-user-implementation-using-plan-from-pap-958");
    const orchestratorDir = path.join(worktreeRoot, ".orchestrator");
    const configPath = path.join(orchestratorDir, "config.json");
    const envPath = path.join(orchestratorDir, ".env");
    const instanceId = "pap-989-multi-user-implementation-using-plan-from-pap-958";
    const stableInstanceRoot = path.join(isolatedHome, "instances", instanceId);

    await fs.mkdir(orchestratorDir, { recursive: true });
    await fs.writeFile(
      configPath,
      JSON.stringify(
        {
          ...buildLegacyConfig(transientHome),
          database: {
            mode: "embedded-postgres",
            embeddedPostgresDataDir: path.join(transientHome, "instances", instanceId, "db"),
            embeddedPostgresPort: 54334,
            backup: {
              enabled: true,
              intervalMinutes: 60,
              retentionDays: 30,
              dir: path.join(transientHome, "instances", instanceId, "data", "backups"),
            },
          },
          logging: {
            mode: "file",
            logDir: path.join(transientHome, "instances", instanceId, "logs"),
          },
          server: {
            deploymentMode: "local_trusted",
            exposure: "private",
            host: "127.0.0.1",
            port: 3104,
            allowedHostnames: [],
            serveUi: true,
          },
          storage: {
            provider: "local_disk",
            localDisk: {
              baseDir: path.join(transientHome, "instances", instanceId, "data", "storage"),
            },
            s3: {
              bucket: "orchestrator",
              region: "us-east-1",
              prefix: "",
              forcePathStyle: false,
            },
          },
          secrets: {
            provider: "local_encrypted",
            strictMode: false,
            localEncrypted: {
              keyFilePath: path.join(transientHome, "instances", instanceId, "secrets", "master.key"),
            },
          },
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
    await fs.writeFile(
      envPath,
      [
        "# Orchestrator environment variables",
        `ORCHESTRATOR_HOME=${JSON.stringify(isolatedHome)}`,
        `ORCHESTRATOR_INSTANCE_ID=${JSON.stringify(instanceId)}`,
        `ORCHESTRATOR_CONFIG=${JSON.stringify(configPath)}`,
        `ORCHESTRATOR_CONTEXT=${JSON.stringify(path.join(isolatedHome, "context.json"))}`,
        'ORCHESTRATOR_IN_WORKTREE="true"',
        'ORCHESTRATOR_WORKTREE_NAME="PAP-989-multi-user-implementation-using-plan-from-pap-958"',
        "",
      ].join("\n"),
      "utf8",
    );

    process.chdir(worktreeRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "PAP-989-multi-user-implementation-using-plan-from-pap-958";
    process.env.ORCHESTRATOR_HOME = transientHome;
    process.env.ORCHESTRATOR_INSTANCE_ID = instanceId;
    process.env.ORCHESTRATOR_CONFIG = configPath;

    const result = maybeRepairLegacyWorktreeConfigAndEnvFiles();
    const repairedConfig = JSON.parse(await fs.readFile(configPath, "utf8"));
    const repairedEnv = await fs.readFile(envPath, "utf8");

    expect(result).toEqual({
      repairedConfig: true,
      repairedEnv: true,
    });
    expect(repairedConfig.database.embeddedPostgresDataDir).toBe(path.join(stableInstanceRoot, "db"));
    expect(repairedConfig.database.backup.dir).toBe(path.join(stableInstanceRoot, "data", "backups"));
    expect(repairedConfig.logging.logDir).toBe(path.join(stableInstanceRoot, "logs"));
    expect(repairedConfig.storage.localDisk.baseDir).toBe(path.join(stableInstanceRoot, "data", "storage"));
    expect(repairedConfig.secrets.localEncrypted.keyFilePath).toBe(
      path.join(stableInstanceRoot, "secrets", "master.key"),
    );
    expect(repairedEnv).toContain(`ORCHESTRATOR_HOME=${JSON.stringify(isolatedHome)}`);
    expect(repairedEnv).toContain('ORCHESTRATOR_DB_BACKUP_ENABLED="false"');
    expect(repairedEnv).not.toContain(`ORCHESTRATOR_HOME=${JSON.stringify(transientHome)}`);
    expect(process.env.ORCHESTRATOR_HOME).toBe(isolatedHome);
  });

  it("rebalances duplicate ports for already isolated worktree configs", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-rebalance-"));
    const isolatedHome = path.join(tempRoot, ".orchestrator-worktrees");
    const repoWorktreesRoot = path.join(tempRoot, "repo", ".orchestrator", "worktrees");
    const siblingWorktreeRoot = path.join(repoWorktreesRoot, "PAP-878-create-a-mine-tab-in-inbox");
    const siblingInstanceRoot = path.join(isolatedHome, "instances", "pap-878-create-a-mine-tab-in-inbox");
    const currentWorktreeRoot = path.join(repoWorktreesRoot, "PAP-884-ai-commits-component");
    const orchestratorDir = path.join(currentWorktreeRoot, ".orchestrator");
    const configPath = path.join(orchestratorDir, "config.json");
    const envPath = path.join(orchestratorDir, ".env");
    const currentInstanceRoot = path.join(isolatedHome, "instances", "pap-884-ai-commits-component");
    const siblingConfigPath = path.join(siblingWorktreeRoot, ".orchestrator", "config.json");

    await fs.mkdir(orchestratorDir, { recursive: true });
    await fs.mkdir(path.dirname(siblingConfigPath), { recursive: true });
    const currentConfig = buildLegacyConfig(currentInstanceRoot);
    await fs.writeFile(
      configPath,
      JSON.stringify(
        {
          ...currentConfig,
          database: {
            ...currentConfig.database,
            embeddedPostgresPort: 54330,
          },
          server: {
            ...currentConfig.server,
            port: 3101,
          },
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );
    await fs.writeFile(
      envPath,
      [
        "# Orchestrator environment variables",
        "ORCHESTRATOR_IN_WORKTREE=true",
        "ORCHESTRATOR_WORKTREE_NAME=PAP-884-ai-commits-component",
        "",
      ].join("\n"),
      "utf8",
    );
    const siblingConfig = buildLegacyConfig(siblingInstanceRoot);
    await fs.writeFile(
      siblingConfigPath,
      JSON.stringify(
        {
          ...siblingConfig,
          database: {
            ...siblingConfig.database,
            embeddedPostgresPort: 54330,
          },
          server: {
            ...siblingConfig.server,
            port: 3101,
          },
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );

    process.chdir(currentWorktreeRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "PAP-884-ai-commits-component";
    process.env.ORCHESTRATOR_WORKTREES_DIR = isolatedHome;
    delete process.env.ORCHESTRATOR_HOME;
    delete process.env.ORCHESTRATOR_INSTANCE_ID;
    delete process.env.ORCHESTRATOR_CONFIG;
    delete process.env.ORCHESTRATOR_CONTEXT;

    const result = maybeRepairLegacyWorktreeConfigAndEnvFiles();
    const repairedConfig = JSON.parse(await fs.readFile(configPath, "utf8"));

    expect(result.repairedConfig).toBe(true);
    expect(repairedConfig.server.port).toBe(3102);
    expect(repairedConfig.database.embeddedPostgresPort).toBe(54331);
  });

  it("persists runtime-selected worktree ports back into explicit-port auth URLs", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-ports-"));
    const worktreeRoot = path.join(tempRoot, "PAP-878-create-a-mine-tab-in-inbox");
    const orchestratorDir = path.join(worktreeRoot, ".orchestrator");
    const configPath = path.join(orchestratorDir, "config.json");
    const isolatedHome = path.join(tempRoot, ".orchestrator-worktrees");
    const instanceRoot = path.join(isolatedHome, "instances", "pap-878-create-a-mine-tab-in-inbox");

    await fs.mkdir(orchestratorDir, { recursive: true });
    const config = buildLegacyConfig(instanceRoot, "http://my-host.ts.net:3100");
    await fs.writeFile(
      configPath,
      JSON.stringify(
        {
          ...config,
          database: {
            ...config.database,
            embeddedPostgresPort: 54331,
          },
          server: {
            ...config.server,
            port: 3101,
          },
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );

    await fs.writeFile(
      path.join(orchestratorDir, ".env"),
      ["# Orchestrator environment variables", "ORCHESTRATOR_IN_WORKTREE=true", ""].join("\n"),
      "utf8",
    );

    process.chdir(worktreeRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "PAP-878-create-a-mine-tab-in-inbox";
    process.env.ORCHESTRATOR_HOME = isolatedHome;
    process.env.ORCHESTRATOR_INSTANCE_ID = "pap-878-create-a-mine-tab-in-inbox";
    process.env.ORCHESTRATOR_CONFIG = configPath;
    delete process.env.PORT;
    delete process.env.DATABASE_URL;

    maybePersistWorktreeRuntimePorts({
      serverPort: 3103,
      databasePort: 54335,
    });

    const writtenConfig = JSON.parse(await fs.readFile(configPath, "utf8"));

    expect(writtenConfig.server.port).toBe(3103);
    expect(writtenConfig.database.embeddedPostgresPort).toBe(54335);
    expect(writtenConfig.auth.publicBaseUrl).toBe("http://my-host.ts.net:3103/");
  });

  it("does not rewrite no-port public auth URLs when persisting runtime-selected ports", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-public-ports-"));
    const worktreeRoot = path.join(tempRoot, "PAP-125-public-base-url");
    const orchestratorDir = path.join(worktreeRoot, ".orchestrator");
    const configPath = path.join(orchestratorDir, "config.json");
    const isolatedHome = path.join(tempRoot, ".orchestrator-worktrees");
    const instanceRoot = path.join(isolatedHome, "instances", "pap-125-public-base-url");

    await fs.mkdir(orchestratorDir, { recursive: true });
    const config = buildLegacyConfig(instanceRoot, "https://orchestrator.example");
    await fs.writeFile(
      configPath,
      JSON.stringify(
        {
          ...config,
          database: {
            ...config.database,
            embeddedPostgresPort: 54331,
          },
          server: {
            ...config.server,
            port: 3101,
          },
        },
        null,
        2,
      ) + "\n",
      "utf8",
    );

    await fs.writeFile(
      path.join(orchestratorDir, ".env"),
      ["# Orchestrator environment variables", "ORCHESTRATOR_IN_WORKTREE=true", ""].join("\n"),
      "utf8",
    );

    process.chdir(worktreeRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "PAP-125-public-base-url";
    process.env.ORCHESTRATOR_HOME = isolatedHome;
    process.env.ORCHESTRATOR_INSTANCE_ID = "pap-125-public-base-url";
    process.env.ORCHESTRATOR_CONFIG = configPath;
    delete process.env.PORT;
    delete process.env.DATABASE_URL;

    maybePersistWorktreeRuntimePorts({
      serverPort: 3103,
      databasePort: 54335,
    });

    const writtenConfig = JSON.parse(await fs.readFile(configPath, "utf8"));

    expect(writtenConfig.server.port).toBe(3103);
    expect(writtenConfig.database.embeddedPostgresPort).toBe(54335);
    expect(writtenConfig.auth.publicBaseUrl).toBe("https://orchestrator.example");
  });

  it("preserves top-level and nested config extensions while persisting runtime ports", async () => {
    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "orchestrator-worktree-config-extensions-"));
    const worktreeRoot = path.join(tempRoot, "config-extensions");
    const orchestratorDir = path.join(worktreeRoot, ".orchestrator");
    const configPath = path.join(orchestratorDir, "config.json");
    const isolatedHome = path.join(tempRoot, ".orchestrator-worktrees");
    const instanceRoot = path.join(isolatedHome, "instances", "config-extensions");
    const base = buildIsolatedConfig(instanceRoot, 3101, 54331);
    const config = {
      ...base,
      topLevelExtension: { enabled: true },
      database: {
        ...base.database,
        backup: {
          ...base.database.backup,
          backupExtension: "keep",
        },
      },
      server: {
        ...base.server,
        serverExtension: "keep",
      },
      storage: {
        ...base.storage,
        localDisk: {
          ...base.storage.localDisk,
          driverExtension: "keep",
        },
      },
    };

    await fs.mkdir(orchestratorDir, { recursive: true });
    await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`, "utf8");
    await fs.writeFile(
      path.join(orchestratorDir, ".env"),
      ["# Orchestrator environment variables", "ORCHESTRATOR_IN_WORKTREE=true", ""].join("\n"),
      "utf8",
    );

    process.chdir(worktreeRoot);
    process.env.ORCHESTRATOR_IN_WORKTREE = "true";
    process.env.ORCHESTRATOR_WORKTREE_NAME = "config-extensions";
    process.env.ORCHESTRATOR_HOME = isolatedHome;
    process.env.ORCHESTRATOR_INSTANCE_ID = "config-extensions";
    process.env.ORCHESTRATOR_CONFIG = configPath;
    delete process.env.PORT;
    delete process.env.DATABASE_URL;

    const open = vi.spyOn(fsSync, "openSync");
    const sync = vi.spyOn(fsSync, "fsyncSync");
    maybePersistWorktreeRuntimePorts({ serverPort: 3103, databasePort: 54335 });

    expect(open).toHaveBeenCalledWith(orchestratorDir, "r");
    expect(sync).toHaveBeenCalled();

    const writtenConfig = JSON.parse(await fs.readFile(configPath, "utf8"));
    expect(writtenConfig).toMatchObject({
      topLevelExtension: { enabled: true },
      database: {
        embeddedPostgresPort: 54335,
        backup: { backupExtension: "keep" },
      },
      server: {
        port: 3103,
        serverExtension: "keep",
      },
      storage: {
        localDisk: { driverExtension: "keep" },
      },
    });

    const stableTime = new Date("2020-01-01T00:00:00.000Z");
    await fs.utimes(configPath, stableTime, stableTime);
    maybePersistWorktreeRuntimePorts({ serverPort: 3103, databasePort: 54335 });
    expect((await fs.stat(configPath)).mtimeMs).toBe(stableTime.getTime());
  });

  it("can update the in-memory config when auth URL already includes a port", () => {
    const { config, changed } = applyRuntimePortSelectionToConfig(
      orchestratorConfigSchema.parse(buildLegacyConfig("/tmp/shared", "http://my-host.ts.net:3100")),
      {
        serverPort: 3104,
        databasePort: 54340,
        allowServerPortWrite: false,
        allowDatabasePortWrite: true,
      },
    );

    expect(changed).toBe(true);
    expect(config.server.port).toBe(3100);
    expect(config.database.embeddedPostgresPort).toBe(54340);
    expect(config.auth.publicBaseUrl).toBe("http://my-host.ts.net:3104/");
  });

  it("does not rewrite the in-memory config when auth URL has no explicit port", () => {
    const { config, changed } = applyRuntimePortSelectionToConfig(
      orchestratorConfigSchema.parse(buildLegacyConfig("/tmp/shared", "https://orchestrator.example")),
      {
        serverPort: 3104,
        databasePort: 54340,
        allowServerPortWrite: false,
        allowDatabasePortWrite: true,
      },
    );

    expect(changed).toBe(true);
    expect(config.server.port).toBe(3100);
    expect(config.database.embeddedPostgresPort).toBe(54340);
    expect(config.auth.publicBaseUrl).toBe("https://orchestrator.example");
  });
});
