import { describe, expect, it } from "vitest";
import { sanitizeInheritedOrchestratorEnv } from "./server-utils.js";

describe("sanitizeInheritedOrchestratorEnv", () => {
  it("drops the host-only Orchestrator CLI command pointer", () => {
    expect(sanitizeInheritedOrchestratorEnv({
      PAPERCLIPAI_CMD: "node /missing/paperclipai/dist/index.js",
      PAPERCLIP_RUNTIME_API_URL: "http://127.0.0.1:3100",
      PATH: "/usr/bin",
    })).toEqual({
      PAPERCLIP_RUNTIME_API_URL: "http://127.0.0.1:3100",
      PATH: "/usr/bin",
    });
  });
});
