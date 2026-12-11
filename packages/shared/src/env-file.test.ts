import { describe, expect, it } from "vitest";
import { encodeEnvValue, updateEnvFileContents } from "./env-file.js";

describe("env file editor", () => {
  it("pins minimal and JSON value encoding", () => {
    expect(encodeEnvValue("plain-value", "minimal")).toBe("plain-value");
    expect(encodeEnvValue("#439edb", "minimal")).toBe('"#439edb"');
    expect(encodeEnvValue("plain-value", "json")).toBe('"plain-value"');
  });

  it("preserves unrelated content and CRLF while updating every stale duplicate", () => {
    const original = [
      "# operator comment",
      "UNKNOWN='keep this encoding'",
      "",
      "export ORCHESTRATOR_HOME = '/old path'  # managed path",
      "ORCHESTRATOR_DUPLICATE=stale",
      'ORCHESTRATOR_DUPLICATE="current"',
      "TRAILING=untouched",
      "",
    ].join("\r\n");

    const updated = updateEnvFileContents(
      original,
      {
        ORCHESTRATOR_HOME: "/new path",
        ORCHESTRATOR_DUPLICATE: "current",
        ORCHESTRATOR_WORKTREE_COLOR: "#439edb",
      },
      { valueEncoding: "minimal" },
    );

    expect(updated).toBe([
      "# operator comment",
      "UNKNOWN='keep this encoding'",
      "",
      'export ORCHESTRATOR_HOME = "/new path"  # managed path',
      "ORCHESTRATOR_DUPLICATE=current",
      'ORCHESTRATOR_DUPLICATE="current"',
      "TRAILING=untouched",
      'ORCHESTRATOR_WORKTREE_COLOR="#439edb"',
      "",
    ].join("\r\n"));
    expect(updated.replaceAll("\r\n", "")).not.toContain("\n");
  });

  it("uses JSON encoding for changed values without re-encoding current assignments", () => {
    const original = [
      "ORCHESTRATOR_CURRENT=plain-value",
      "ORCHESTRATOR_CHANGED=old",
      "UNKNOWN=\"operator value\"",
      "",
    ].join("\n");

    expect(
      updateEnvFileContents(
        original,
        {
          ORCHESTRATOR_CURRENT: "plain-value",
          ORCHESTRATOR_CHANGED: "new",
          ORCHESTRATOR_ADDED: "added",
        },
        { valueEncoding: "json" },
      ),
    ).toBe([
      "ORCHESTRATOR_CURRENT=plain-value",
      'ORCHESTRATOR_CHANGED="new"',
      'UNKNOWN="operator value"',
      'ORCHESTRATOR_ADDED="added"',
      "",
    ].join("\n"));
  });

  it("does not treat an unquoted dotenv comment as the managed value", () => {
    expect(
      updateEnvFileContents(
        ["ORCHESTRATOR_COLOR=#439edb", "ORCHESTRATOR_HOME=old# keep this comment"].join("\n"),
        {
          ORCHESTRATOR_COLOR: "#439edb",
          ORCHESTRATOR_HOME: "new",
        },
        { valueEncoding: "minimal" },
      ),
    ).toBe(
      ['ORCHESTRATOR_COLOR="#439edb"#439edb', "ORCHESTRATOR_HOME=new# keep this comment"].join("\n"),
    );
  });

  it("is a no-op when every managed duplicate is already current", () => {
    const original = [
      "export ORCHESTRATOR_HOME = '/same path' # first",
      'ORCHESTRATOR_HOME="/same path"',
      "UNKNOWN=value",
    ].join("\n");

    expect(updateEnvFileContents(original, { ORCHESTRATOR_HOME: "/same path" })).toBe(original);
  });
});
