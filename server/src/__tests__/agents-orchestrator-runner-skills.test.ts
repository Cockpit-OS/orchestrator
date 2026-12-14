import { describe, expect, it } from "vitest";
import { ORCHESTRATOR_RUNNER_DEFAULT_MODELS } from "@cockpit-orchestrator/adapter-utils/orchestrator-runner-permissions";
import {
  normalizeOrchestratorOperationalSkillPreference,
  normalizeOrchestratorRunnerAdapterConfig,
  ORCHESTRATOR_OPERATIONAL_SKILL_KEY,
  resolveLegacyOrchestratorDesiredSkillNames,
} from "@cockpit-orchestrator/adapter-utils/server-utils";

const legacyConfig = {
  orchestratorSkillSync: {
    desiredSkills: [ORCHESTRATOR_OPERATIONAL_SKILL_KEY],
  },
};

describe("orchestrator_runner operational skill normalization", () => {
  it("applies full-auto native runner defaults at persistence boundaries", () => {
    expect(normalizeOrchestratorRunnerAdapterConfig("orchestrator_runner", {})).toEqual({
      provider: "codex",
      model: ORCHESTRATOR_RUNNER_DEFAULT_MODELS.codex,
      codexPermissionMode: "never",
    });
  });

  it("repairs an existing blank model without replacing an explicit model", () => {
    expect(normalizeOrchestratorRunnerAdapterConfig("orchestrator_runner", { model: "" }))
      .toMatchObject({ model: ORCHESTRATOR_RUNNER_DEFAULT_MODELS.codex });
    expect(normalizeOrchestratorRunnerAdapterConfig("orchestrator_runner", { model: "gpt-5.5" }))
      .toMatchObject({ model: "gpt-5.5" });
  });

  it("does not replace a non-Codex provider model with the Codex default", () => {
    expect(normalizeOrchestratorRunnerAdapterConfig("orchestrator_runner", {
      provider: "claude_managed",
      model: "claude-sonnet-5",
    })).toMatchObject({
      provider: "claude_managed",
      model: "claude-sonnet-5",
    });
  });

  it("removes the legacy operational skill while preserving optional skills", () => {
    const normalized = normalizeOrchestratorOperationalSkillPreference("orchestrator_runner", {
      orchestratorSkillSync: {
        desiredSkills: [ORCHESTRATOR_OPERATIONAL_SKILL_KEY, "company-1/reviewer"],
      },
    });

    expect(normalized).toEqual({
      orchestratorSkillSync: { desiredSkills: ["company-1/reviewer"] },
    });
  });

  it("restores the required operational skill through the legacy resolver after switching back", () => {
    const normalized = normalizeOrchestratorOperationalSkillPreference("orchestrator_runner", legacyConfig);
    expect(resolveLegacyOrchestratorDesiredSkillNames(normalized, [{
      key: ORCHESTRATOR_OPERATIONAL_SKILL_KEY,
      runtimeName: "orchestrator",
    }])).toEqual([ORCHESTRATOR_OPERATIONAL_SKILL_KEY]);
  });

  it("does not change direct adapter preferences", () => {
    expect(normalizeOrchestratorOperationalSkillPreference("codex_local", legacyConfig)).toBe(legacyConfig);
  });
});
