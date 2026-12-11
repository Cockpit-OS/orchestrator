import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  listOpenCodeSkills,
  syncOpenCodeSkills,
} from "@cockpit-orchestrator/adapter-opencode-local/server";

async function makeTempDir(prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

describe("opencode local skill sync", () => {
  const orchestratorKey = "cockpit-os/orchestrator/orchestrator";
  const cleanupDirs = new Set<string>();

  afterEach(async () => {
    await Promise.all(Array.from(cleanupDirs).map((dir) => fs.rm(dir, { recursive: true, force: true })));
    cleanupDirs.clear();
  });

  it("defaults and installs the operational Orchestrator skill in the shared Claude/OpenCode skills home", async () => {
    const home = await makeTempDir("orchestrator-opencode-skill-sync-");
    cleanupDirs.add(home);

    const ctx = {
      agentId: "agent-1",
      companyId: "company-1",
      adapterType: "opencode_local",
      config: {
        env: {
          HOME: home,
        },
      },
    } as const;

    const before = await listOpenCodeSkills(ctx);
    expect(before.mode).toBe("persistent");
    expect(before.warnings).toContain("OpenCode currently uses the shared Claude skills home (~/.claude/skills).");
    expect(before.desiredSkills).toContain(orchestratorKey);
    expect(before.entries.find((entry) => entry.key === orchestratorKey)?.state).toBe("missing");

    const after = await syncOpenCodeSkills(ctx, [orchestratorKey]);
    expect(after.entries.find((entry) => entry.key === orchestratorKey)?.state).toBe("installed");
    expect((await fs.lstat(path.join(home, ".claude", "skills", "orchestrator"))).isSymbolicLink()).toBe(true);
  });
});
