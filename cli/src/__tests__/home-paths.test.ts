import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  describeLocalInstancePaths,
  expandHomePrefix,
  resolvePaperclipHomeDir,
  resolvePaperclipInstanceId,
} from "../config/home.js";

const ORIGINAL_ENV = { ...process.env };

describe("home path resolution", () => {
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("uses the new default for clean installs and opens existing legacy state in place", () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "orchestrator-home-paths-"));
    try {
      process.env.HOME = home;
      process.env.USERPROFILE = home;
      delete process.env.ORCHESTRATOR_HOME;
      delete process.env.PAPERCLIP_HOME;
      delete process.env.ORCHESTRATOR_INSTANCE_ID;
      delete process.env.PAPERCLIP_INSTANCE_ID;

      const paths = describeLocalInstancePaths();
      expect(paths.homeDir).toBe(path.resolve(home, ".orchestrator"));
      expect(paths.instanceId).toBe("default");
      expect(paths.configPath).toBe(path.resolve(paths.homeDir, "instances", "default", "config.json"));
      const previousHome = path.join(home, ".paperclip");
      fs.mkdirSync(previousHome);
      expect(resolvePaperclipHomeDir()).toBe(previousHome);
      fs.mkdirSync(paths.homeDir);
      expect(resolvePaperclipHomeDir()).toBe(paths.homeDir);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  it("prefers Orchestrator settings and accepts the previous environment names", () => {
    delete process.env.ORCHESTRATOR_HOME;
    process.env.PAPERCLIP_HOME = "~/paperclip-home";
    expect(resolvePaperclipHomeDir()).toBe(path.resolve(os.homedir(), "paperclip-home"));
    process.env.ORCHESTRATOR_HOME = "~/orchestrator-home";
    expect(resolvePaperclipHomeDir()).toBe(path.resolve(os.homedir(), "orchestrator-home"));
    expect(resolvePaperclipInstanceId("dev_1")).toBe("dev_1");
  });

  it("rejects invalid instance ids", () => {
    expect(() => resolvePaperclipInstanceId("bad/id")).toThrow(/Invalid ORCHESTRATOR_INSTANCE_ID/);
  });

  it("expands ~ prefixes", () => {
    expect(expandHomePrefix("~")).toBe(os.homedir());
    expect(expandHomePrefix("~/x/y")).toBe(path.resolve(os.homedir(), "x/y"));
  });
});
