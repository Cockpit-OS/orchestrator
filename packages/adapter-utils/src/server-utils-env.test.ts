import { describe, expect, it } from "vitest";
import { sanitizeInheritedOrchestratorEnv } from "./server-utils.js";

describe("sanitizeInheritedOrchestratorEnv", () => {
  it("drops the host-only Orchestrator CLI command pointer", () => {
    expect(sanitizeInheritedOrchestratorEnv({
      COCKPIT_ORCHESTRATOR_CMD: "node /missing/cockpit-orchestrator/dist/index.js",
      ORCHESTRATOR_RUNTIME_API_URL: "http://127.0.0.1:3100",
      PATH: "/usr/bin",
    })).toEqual({
      ORCHESTRATOR_RUNTIME_API_URL: "http://127.0.0.1:3100",
      PATH: "/usr/bin",
    });
  });
});
