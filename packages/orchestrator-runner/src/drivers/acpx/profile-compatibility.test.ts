import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { QUALIFIED_ACPX_PROFILE_DATA } from "./generated-profiles.js";
import { isSupportedAcpxProfileVersion } from "./profile-compatibility.js";

// A profile version changes only to reset saved sessions on purpose. An upstream
// release changes the commandDigest and keeps the version; a new provider starts
// at 1. Update this table, with the reason, only for a deliberate reset.
const PROFILE_VERSIONS: Readonly<Record<string, number>> = {
  antigravity: 1, claude: 1, codex: 1, copilot: 92, cursor: 17, grok: 20, pi: 37,
  // Released Kimi uses revision 17 to refuse saved pending-candidate sessions.
  // The upstream-only attestation migration retains that existing revision.
  kimi: 17,
};

describe("ACPX profile versions", () => {
  it("change only for a deliberate session reset", () => {
    for (const [agent, profile] of Object.entries(QUALIFIED_ACPX_PROFILE_DATA)) {
      expect(profile.agentProfileVersion, `${agent}: a profile version bump resets every saved ${agent} session. `
        + "An upstream release changes only the commandDigest. See rules/acpx-profile-identity.mdc.")
        .toBe(PROFILE_VERSIONS[agent] ?? 1);
    }
  });
});

describe("historical ACPX profile decoding", () => {
  it("keeps both reconciled historical lineages immutable and decode-only", () => {
    const lineage = JSON.parse(readFileSync(new URL("../../../test/fixtures/profile-history-lineage.json", import.meta.url), "utf8")) as {
      schema: string; historicalDecodeOnly: boolean; executionRequiresExactCurrentProfile: boolean;
      records: Array<{ path: string; originRevision: string; sha256: string; agent: keyof typeof QUALIFIED_ACPX_PROFILE_DATA;
        version: number; commandDigest: string; launchAuthority: boolean }>;
    };
    expect(lineage.schema).toBe("orchestrator.acpx-profile-history-lineage.v1");
    expect(lineage.historicalDecodeOnly).toBe(true);
    expect(lineage.executionRequiresExactCurrentProfile).toBe(true);
    const reconciled = lineage.records.filter(record => [
      "42e9d3d710a2ef5b387f9bb29bf615973b4adba9", "59da15066acd2077b1161b06217acfbd11f8da04",
    ].includes(record.originRevision));
    expect(reconciled).toHaveLength(6);
    const paths = new Set<string>();
    for (const record of reconciled) {
      expect(paths.has(record.path), record.path).toBe(false);
      paths.add(record.path);
      expect(record.originRevision, record.path).toMatch(/^[a-f0-9]{40}$/u);
      expect(record.launchAuthority, record.path).toBe(false);
      const bytes = readFileSync(new URL(`../../../../../${record.path}`, import.meta.url));
      expect(createHash("sha256").update(bytes).digest("hex"), record.path).toBe(record.sha256);
      const identity = JSON.parse(bytes.toString("utf8"));
      expect(identity.declaration.agent, record.path).toBe(record.agent);
      expect(identity.declaration.agentProfileVersion, record.path).toBe(record.version);
      expect(identity.commandDigest, record.path).toBe(record.commandDigest);
      expect(isSupportedAcpxProfileVersion(record.agent, record.version), record.path).toBe(true);
      expect(identity.commandDigest, record.path).not.toBe(QUALIFIED_ACPX_PROFILE_DATA[record.agent].commandDigest);
    }
  });

  it.each([
    ["copilot", "copilot-profile-v88-identity.json", "73e296950326037e5a944e2b93bbdabee0b018e7dcb783625cae8dac2e535bd0", "published cd5"],
    ["copilot", "copilot-profile-v88-cursor-cloud-qualification-historical-identity.json", "60a6689d3e9e74998a9e8b5b62bc0041fd5431801da993cc81f3d241f41d1a38", "private Cloud qualification"],
    ["grok", "grok-profile-v15-identity.json", "c4eecbcc3e209439bef1bb713938c2eb1b6611ef57c5792212dce49d8f9c056d", "published cd5"],
    ["grok", "grok-profile-v15-cursor-cloud-qualification-historical-identity.json", "731bffd79f0c21719ee860bed0e915f2e452175caf9e2cd99550c04fa1fdf31e", "private Cloud qualification"],
    ["copilot", "copilot-profile-v86-identity.json", "049c3d8c0b0d0fdfc57ebb4380d2112da0819668506615a800be6ac2777c6bd8", "published a8"],
    ["copilot", "copilot-profile-v86-cursor-cloud-qualification-historical-identity.json", "44dbdc84669ccec95e33297fe4bfc147a2be1e5d7d9badc2b48cc5908b203fd7", "private Cloud qualification"],
    ["copilot", "copilot-profile-v87-identity.json", "ff9ec4283f156d624a8499a2d2eda229a89461ca3a4505f9c479c18fd156c895", "published a8"],
    ["copilot", "copilot-profile-v87-cursor-cloud-qualification-historical-identity.json", "315689e4d066436f63b6fb18f1a5b657e5eb26366e3c8ac616694db39b021e7d", "private Cloud qualification"],
    ["copilot", "copilot-profile-v85-identity.json", "50985ef93e5bbc3746757629a1c670f0ef1c731f224ed4e3704e7fafdcb6ada3", "published ed8"],
    ["copilot", "copilot-profile-v85-cursor-cloud-qualification-historical-identity.json", "97c2bf7aaaeccf7ff0dedd96ebed441879c119f51274cac31e1a34c48686852d", "private Cloud qualification"],
    ["grok", "grok-profile-v14-identity.json", "407eb9bcab401f253435fd8fd3f22cfc3dc184d2b23b2f2118e1a7614e92a687", "published ed8"],
    ["grok", "grok-profile-v14-cursor-cloud-qualification-historical-identity.json", "dc6cc9029e775d2b391ddf8f0d583698c069c4d6018006bbe5e8b030c51a62ee", "private Cloud qualification"],
  ] as const)("keeps %s identity %s immutable and decode-only", (agent, filename, checksum, _source) => {
    const bytes = readFileSync(new URL(`../../../test/fixtures/${filename}`, import.meta.url));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(checksum);
    const identity = JSON.parse(bytes.toString("utf8"));
    expect(isSupportedAcpxProfileVersion(agent, identity.declaration.agentProfileVersion)).toBe(true);
    expect(identity.commandDigest).not.toBe(QUALIFIED_ACPX_PROFILE_DATA[agent].commandDigest);
  });

  it("decodes every retained Copilot identity so saved runs can reach recovery", () => {
    const root = new URL("../../../test/fixtures/", import.meta.url);
    const files = readdirSync(root).filter(name => /^copilot-profile-v\d+.*-identity\.json$/u.test(name));
    expect(files.length).toBeGreaterThan(30);
    for (const file of files) {
      const identity = JSON.parse(readFileSync(new URL(file, root), "utf8"));
      expect(isSupportedAcpxProfileVersion("copilot", identity.declaration.agentProfileVersion), file).toBe(true);
    }
  });
  it("decodes every retained Grok identity so saved runs can reach recovery", () => {
    const root = new URL("../../../test/fixtures/", import.meta.url);
    const files = readdirSync(root).filter(name => /^grok-profile-v\d+.*-identity\.json$/u.test(name));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const identity = JSON.parse(readFileSync(new URL(file, root), "utf8"));
      expect(isSupportedAcpxProfileVersion("grok", identity.declaration.agentProfileVersion), file).toBe(true);
    }
  });
  it("decodes every revision from 1 through the current one so saved runs reach recovery", () => {
    for (const [agent, current] of Object.entries(QUALIFIED_ACPX_PROFILE_DATA)) {
      for (let version = 1; version <= current.agentProfileVersion; version += 1) {
        expect(isSupportedAcpxProfileVersion(agent, version), `${agent} v${version}`).toBe(true);
      }
    }
  });
  it("does not decode a revision newer than the current one", () => {
    for (const agent of ["copilot", "grok", "pi", "cursor", "antigravity", "kimi"] as const) {
      expect(isSupportedAcpxProfileVersion(agent, QUALIFIED_ACPX_PROFILE_DATA[agent].agentProfileVersion + 1)).toBe(false);
    }
  });
  it("keeps Claude and Codex revisions 1 through 5 decodable", () => {
    for (const agent of ["claude", "codex"]) {
      expect(isSupportedAcpxProfileVersion(agent, 5)).toBe(true);
      expect(isSupportedAcpxProfileVersion(agent, 6)).toBe(false);
    }
  });
  it.each([0, -1, 1.5, "11", null, undefined, NaN, Number.MAX_SAFE_INTEGER + 1])("rejects invalid revisions: %s", version => {
    expect(isSupportedAcpxProfileVersion("cursor", version)).toBe(false);
  });
  it.each(["unknown", "toString", "__proto__"])("rejects unregistered providers: %s", agent => {
    expect(isSupportedAcpxProfileVersion(agent, 1)).toBe(false);
  });
});
