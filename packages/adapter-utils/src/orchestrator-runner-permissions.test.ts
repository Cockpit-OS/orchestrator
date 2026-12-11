import { resolveOrchestratorRunnerPiThinkingLevel } from "./orchestrator-runner-permissions.js";
import { describe, expect, it } from "vitest";

import {
  ORCHESTRATOR_RUNNER_DEFAULT_MODELS,
  ORCHESTRATOR_RUNNER_ACPX_PROFILES,
  orchestratorRunnerTransitionConfig,
  isOrchestratorRunnerProvider,
  resolveOrchestratorRunnerModel,
  resolveOrchestratorRunnerPermissionMode,
  resolveOrchestratorRunnerCursorMode,
} from "./orchestrator-runner-permissions.js";

describe("Orchestrator Runner permission defaults", () => {
  it("exposes qualified Kimi Code with an explicit runtime credential", () => {
    expect(ORCHESTRATOR_RUNNER_ACPX_PROFILES.find(profile => profile.value === "kimi"))
      .toMatchObject({ qualified: true, credentialEnvironment: ["KIMI_API_KEY"] });
  });
  it("marks Pi and Copilot qualified with their provider credential bindings", () => {
    expect(ORCHESTRATOR_RUNNER_ACPX_PROFILES.find(profile => profile.value === "pi"))
      .toMatchObject({ qualified: true, credentialEnvironment: expect.arrayContaining(["OPENROUTER_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) });
    expect(ORCHESTRATOR_RUNNER_ACPX_PROFILES.find(profile => profile.value === "copilot"))
      .toMatchObject({ qualified: true, credentialEnvironment: ["COPILOT_GITHUB_TOKEN"] });
  });
  it("defaults Codex to the only qualified non-interactive mode", () => {
    expect(resolveOrchestratorRunnerPermissionMode("codex", undefined)).toBe(
      "never",
    );
    expect(resolveOrchestratorRunnerPermissionMode("codex", "on-request")).toBe("never");
    expect(resolveOrchestratorRunnerPermissionMode("codex", "untrusted")).toBe("never");
  });

  it("defaults Claude and OpenCode to full auto", () => {
    expect(resolveOrchestratorRunnerPermissionMode("opencode", undefined)).toBe(
      "allow",
    );
    expect(resolveOrchestratorRunnerPermissionMode("acpx", undefined)).toBe(
      "approve-all",
    );
  });

  it.each(["approve-orchestrator", "approve-reads", "deny-all", "approve-all"])("preserves explicit Claude %s settings", (mode) => {
    expect(resolveOrchestratorRunnerPermissionMode("acpx", mode)).toBe(mode);
  });

  it.each([
    ["claude_local", "acpxPermissionMode", "approve-all"],
    ["codex_local", "codexPermissionMode", "never"],
    ["opencode_local", "opencodePermissionMode", "allow"],
    ["pi_local", "acpxPermissionMode", "approve-all"],
    ["grok_local", "acpxPermissionMode", "approve-all"],
  ])("uses full auto when converting %s to the new runner", (adapter, key, value) => {
    expect(orchestratorRunnerTransitionConfig(adapter, undefined)).toMatchObject({ [key]: value });
  });

  it("keeps Pi models explicit during conversion", () => {
    expect(orchestratorRunnerTransitionConfig("pi_local", undefined)).toMatchObject({ provider: "acpx", acpxAgent: "pi", model: "" });
    expect(orchestratorRunnerTransitionConfig("pi_local", "openrouter/provider/model")).toMatchObject({ provider: "acpx", acpxAgent: "pi", model: "openrouter/provider/model" });
  });

  it("keeps Grok's harness and model when converting its adapter", () => {
    expect(orchestratorRunnerTransitionConfig("grok_local", "grok-4.7"))
      .toMatchObject({ provider: "acpx", acpxAgent: "grok", model: "grok-4.7" });
  });

  it.each([undefined, "", "grok-build"])("resolves Grok's legacy default %s to the native model", model => {
    expect(orchestratorRunnerTransitionConfig("grok_local", model)).toMatchObject({ model: "grok-4.7" });
  });

  it("recognizes only exact provider identifiers", () => {
    expect(isOrchestratorRunnerProvider("cursor_cloud")).toBe(true);
    expect(isOrchestratorRunnerProvider("codex")).toBe(true);
    expect(isOrchestratorRunnerProvider("opencode")).toBe(true);
    expect(isOrchestratorRunnerProvider("claude_managed")).toBe(true);
    expect(isOrchestratorRunnerProvider("aws_agentcore")).toBe(true);
    expect(isOrchestratorRunnerProvider("acpx")).toBe(true);
    expect(isOrchestratorRunnerProvider("toString")).toBe(false);
    expect(isOrchestratorRunnerProvider("__proto__")).toBe(false);
  });

  it("keeps managed provider permissions under the qualified profile", () => {
    expect(resolveOrchestratorRunnerPermissionMode("cursor_cloud", "never")).toBe("provider-managed");
    expect(resolveOrchestratorRunnerPermissionMode("claude_managed", "never"))
      .toBe("provider-managed");
    expect(resolveOrchestratorRunnerPermissionMode("aws_agentcore", "approve-all"))
      .toBe("provider-managed");
  });

  it("converts Cursor Cloud without substituting an implicit model or adding command permission controls", () => {
    expect(orchestratorRunnerTransitionConfig("cursor_cloud", "custom-model")).toEqual({ provider: "cursor_cloud", model: "custom-model", lifecycleMode: "per_turn" });
    expect(orchestratorRunnerTransitionConfig("cursor_cloud", undefined)).toEqual({ provider: "cursor_cloud", model: "", lifecycleMode: "per_turn" });
  });

  it("uses the Codex default for missing or blank models", () => {
    expect(resolveOrchestratorRunnerModel("codex", undefined)).toBe(
      ORCHESTRATOR_RUNNER_DEFAULT_MODELS.codex,
    );
    expect(resolveOrchestratorRunnerModel("codex", "   ")).toBe(
      ORCHESTRATOR_RUNNER_DEFAULT_MODELS.codex,
    );
  });

  it("preserves an explicit Codex model", () => {
    expect(resolveOrchestratorRunnerModel("codex", "gpt-5.5")).toBe("gpt-5.5");
    expect(resolveOrchestratorRunnerModel("codex", "  gpt-5.5  ")).toBe("gpt-5.5");
  });
});


describe("Cursor session mode admission", () => {
  it.each([undefined, "agent", "plan", "ask"])("retains mode %s with an explicit Cursor default", mode => {
    expect(resolveOrchestratorRunnerCursorMode("acpx", "cursor", mode)).toBe(mode ?? "agent");
  });
  it.each([null, "", "auto", "PLAN", true, {}, ["plan"]])("rejects invalid mode %j", mode => {
    expect(() => resolveOrchestratorRunnerCursorMode("acpx", "cursor", mode)).toThrow("Cursor session mode");
  });
  it.each([["codex", "cursor"], ["acpx", "copilot"], ["acpx", "pi"], ["acpx", "claude"]])("rejects mode on %s/%s", (provider, agent) => {
    expect(resolveOrchestratorRunnerCursorMode(provider, agent, undefined)).toBeUndefined();
    expect(() => resolveOrchestratorRunnerCursorMode(provider, agent, "plan")).toThrow("only for Cursor");
  });
});

describe("Pi thinking configuration", () => {
  it.each([undefined, "off", "low", "high", "max"] as const)("persists exact level %s with low as the fresh-config default", value => {
    expect(resolveOrchestratorRunnerPiThinkingLevel("acpx", "pi", value)).toBe(value ?? "low");
  });
  it.each(["medium", "minimal", "xhigh", "", null, 1])("rejects unsupported alias %s", value => {
    expect(() => resolveOrchestratorRunnerPiThinkingLevel("acpx", "pi", value)).toThrow();
  });
  it("rejects foreign provider settings", () => {
    expect(() => resolveOrchestratorRunnerPiThinkingLevel("codex", "pi", "low")).toThrow(/only/);
    expect(() => resolveOrchestratorRunnerPiThinkingLevel("acpx", "cursor", "low")).toThrow(/only/);
    expect(resolveOrchestratorRunnerPiThinkingLevel("codex", undefined, undefined)).toBeUndefined();
  });
});
