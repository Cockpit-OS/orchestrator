import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureCodexSkillsInjected } from "@cockpit-orchestrator/adapter-codex-local/server";

async function makeTempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function createOrchestratorRepoSkill(root: string, skillName: string) {
  await fs.mkdir(path.join(root, "server"), { recursive: true });
  await fs.mkdir(path.join(root, "packages", "adapter-utils"), { recursive: true });
  await fs.mkdir(path.join(root, "skills", skillName), { recursive: true });
  await fs.writeFile(path.join(root, "pnpm-workspace.yaml"), "packages:\n  - packages/*\n", "utf8");
  await fs.writeFile(path.join(root, "package.json"), '{"name":"orchestrator"}\n', "utf8");
  await fs.writeFile(
    path.join(root, "skills", skillName, "SKILL.md"),
    `---\nname: ${skillName}\n---\n`,
    "utf8",
  );
}

async function createCustomSkill(root: string, skillName: string) {
  await fs.mkdir(path.join(root, "custom", skillName), { recursive: true });
  await fs.writeFile(
    path.join(root, "custom", skillName, "SKILL.md"),
    `---\nname: ${skillName}\n---\n`,
    "utf8",
  );
}

describe("codex local adapter skill injection", () => {
  const orchestratorKey = "cockpit-os/orchestrator/orchestrator";
  const createAgentKey = "cockpit-os/orchestrator/orchestrator-create-agent";
  const cleanupDirs = new Set<string>();

  afterEach(async () => {
    await Promise.all(Array.from(cleanupDirs).map((dir) => fs.rm(dir, { recursive: true, force: true })));
    cleanupDirs.clear();
  });

  it("repairs a Codex Orchestrator skill symlink that still points at another live checkout", async () => {
    const currentRepo = await makeTempDir("orchestrator-codex-current-");
    const oldRepo = await makeTempDir("orchestrator-codex-old-");
    const skillsHome = await makeTempDir("orchestrator-codex-home-");
    cleanupDirs.add(currentRepo);
    cleanupDirs.add(oldRepo);
    cleanupDirs.add(skillsHome);

    await createOrchestratorRepoSkill(currentRepo, "orchestrator");
    await createOrchestratorRepoSkill(currentRepo, "orchestrator-create-agent");
    await createOrchestratorRepoSkill(oldRepo, "orchestrator");
    await fs.symlink(path.join(oldRepo, "skills", "orchestrator"), path.join(skillsHome, "orchestrator"));

    const logs: Array<{ stream: "stdout" | "stderr"; chunk: string }> = [];
    await ensureCodexSkillsInjected(
      async (stream, chunk) => {
        logs.push({ stream, chunk });
      },
      {
        skillsHome,
        skillsEntries: [
          {
            key: orchestratorKey,
            runtimeName: "orchestrator",
            source: path.join(currentRepo, "skills", "orchestrator"),
          },
          {
            key: createAgentKey,
            runtimeName: "orchestrator-create-agent",
            source: path.join(currentRepo, "skills", "orchestrator-create-agent"),
          },
        ],
      },
    );

    expect(await fs.realpath(path.join(skillsHome, "orchestrator"))).toBe(
      await fs.realpath(path.join(currentRepo, "skills", "orchestrator")),
    );
    expect(await fs.realpath(path.join(skillsHome, "orchestrator-create-agent"))).toBe(
      await fs.realpath(path.join(currentRepo, "skills", "orchestrator-create-agent")),
    );
    expect(logs).toContainEqual(
      expect.objectContaining({
        stream: "stdout",
        chunk: expect.stringContaining('Repaired Codex skill "orchestrator"'),
      }),
    );
    expect(logs).toContainEqual(
      expect.objectContaining({
        stream: "stdout",
        chunk: expect.stringContaining('Injected Codex skill "orchestrator-create-agent"'),
      }),
    );
  });

  it("preserves a custom Codex skill symlink outside Orchestrator repo checkouts", async () => {
    const currentRepo = await makeTempDir("orchestrator-codex-current-");
    const customRoot = await makeTempDir("orchestrator-codex-custom-");
    const skillsHome = await makeTempDir("orchestrator-codex-home-");
    cleanupDirs.add(currentRepo);
    cleanupDirs.add(customRoot);
    cleanupDirs.add(skillsHome);

    await createOrchestratorRepoSkill(currentRepo, "orchestrator");
    await createCustomSkill(customRoot, "orchestrator");
    await fs.symlink(path.join(customRoot, "custom", "orchestrator"), path.join(skillsHome, "orchestrator"));

    await ensureCodexSkillsInjected(async () => {}, {
      skillsHome,
      skillsEntries: [{
        key: orchestratorKey,
        runtimeName: "orchestrator",
        source: path.join(currentRepo, "skills", "orchestrator"),
      }],
    });

    expect(await fs.realpath(path.join(skillsHome, "orchestrator"))).toBe(
      await fs.realpath(path.join(customRoot, "custom", "orchestrator")),
    );
  });

  it("prunes broken symlinks for unavailable Orchestrator repo skills before Codex starts", async () => {
    const currentRepo = await makeTempDir("orchestrator-codex-current-");
    const oldRepo = await makeTempDir("orchestrator-codex-old-");
    const skillsHome = await makeTempDir("orchestrator-codex-home-");
    cleanupDirs.add(currentRepo);
    cleanupDirs.add(oldRepo);
    cleanupDirs.add(skillsHome);

    await createOrchestratorRepoSkill(currentRepo, "orchestrator");
    await createOrchestratorRepoSkill(oldRepo, "agent-browser");
    const staleTarget = path.join(oldRepo, "skills", "agent-browser");
    await fs.symlink(staleTarget, path.join(skillsHome, "agent-browser"));
    await fs.rm(staleTarget, { recursive: true, force: true });

    const logs: Array<{ stream: "stdout" | "stderr"; chunk: string }> = [];
    await ensureCodexSkillsInjected(
      async (stream, chunk) => {
        logs.push({ stream, chunk });
      },
      {
        skillsHome,
        skillsEntries: [{
          key: orchestratorKey,
          runtimeName: "orchestrator",
          source: path.join(currentRepo, "skills", "orchestrator"),
        }],
      },
    );

    await expect(fs.lstat(path.join(skillsHome, "agent-browser"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(logs).toContainEqual(
      expect.objectContaining({
        stream: "stdout",
        chunk: expect.stringContaining('Removed stale Codex skill "agent-browser"'),
      }),
    );
  });

  it("preserves other live Orchestrator skill symlinks in the shared workspace skill directory", async () => {
    const currentRepo = await makeTempDir("orchestrator-codex-current-");
    const skillsHome = await makeTempDir("orchestrator-codex-home-");
    cleanupDirs.add(currentRepo);
    cleanupDirs.add(skillsHome);

    await createOrchestratorRepoSkill(currentRepo, "orchestrator");
    await createOrchestratorRepoSkill(currentRepo, "agent-browser");
    await fs.symlink(
      path.join(currentRepo, "skills", "agent-browser"),
      path.join(skillsHome, "agent-browser"),
    );

    await ensureCodexSkillsInjected(async () => {}, {
      skillsHome,
      skillsEntries: [{
        key: orchestratorKey,
        runtimeName: "orchestrator",
        source: path.join(currentRepo, "skills", "orchestrator"),
      }],
    });

    expect((await fs.lstat(path.join(skillsHome, "orchestrator"))).isSymbolicLink()).toBe(true);
    expect((await fs.lstat(path.join(skillsHome, "agent-browser"))).isSymbolicLink()).toBe(true);
    expect(await fs.realpath(path.join(skillsHome, "agent-browser"))).toBe(
      await fs.realpath(path.join(currentRepo, "skills", "agent-browser")),
    );
  });
});
