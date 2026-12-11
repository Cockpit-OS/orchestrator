import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_ORCHESTRATOR_INSTANCE_ID = "default";
export const ORCHESTRATOR_CONFIG_BASENAME = "config.json";
export const ORCHESTRATOR_ENV_FILENAME = ".env";

const PATH_SEGMENT_RE = /^[a-zA-Z0-9_-]+$/;

export function expandHomePrefix(value: string): string {
  if (value === "~") return os.homedir();
  if (value.startsWith("~/")) return path.resolve(os.homedir(), value.slice(2));
  return value;
}

export function resolveOrchestratorHomeDir(homeOverride?: string): string {
  const raw = homeOverride?.trim() || process.env.ORCHESTRATOR_HOME?.trim() || process.env.PAPERCLIP_HOME?.trim();
  if (raw) return path.resolve(expandHomePrefix(raw));
  const home = path.resolve(os.homedir(), ".orchestrator");
  const previousHome = path.resolve(os.homedir(), ".paperclip");
  return !existsSync(home) && existsSync(previousHome) ? previousHome : home;
}

export function resolveOrchestratorInstanceId(instanceIdOverride?: string): string {
  const raw = instanceIdOverride?.trim() || process.env.ORCHESTRATOR_INSTANCE_ID?.trim() || process.env.PAPERCLIP_INSTANCE_ID?.trim() || DEFAULT_ORCHESTRATOR_INSTANCE_ID;
  if (!PATH_SEGMENT_RE.test(raw)) {
    throw new Error(`Invalid ORCHESTRATOR_INSTANCE_ID '${raw}'.`);
  }
  return raw;
}

export function resolveOrchestratorInstanceRoot(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolveOrchestratorHomeDir(input.homeDir), "instances", resolveOrchestratorInstanceId(input.instanceId));
}

export function resolveOrchestratorInstanceConfigPath(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolveOrchestratorInstanceRoot(input), ORCHESTRATOR_CONFIG_BASENAME);
}

export function resolveOrchestratorConfigPathForInstance(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return resolveOrchestratorInstanceConfigPath(input);
}

export function resolveOrchestratorEnvPathForConfig(configPath: string): string {
  return path.resolve(path.dirname(configPath), ORCHESTRATOR_ENV_FILENAME);
}

export function resolveDefaultEmbeddedPostgresDir(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolveOrchestratorInstanceRoot(input), "db");
}

export function resolveDefaultLogsDir(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolveOrchestratorInstanceRoot(input), "logs");
}

export function resolveDefaultSecretsKeyFilePath(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolveOrchestratorInstanceRoot(input), "secrets", "master.key");
}

export function resolveDefaultStorageDir(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolveOrchestratorInstanceRoot(input), "data", "storage");
}

export function resolveDefaultBackupDir(input: {
  homeDir?: string;
  instanceId?: string;
} = {}): string {
  return path.resolve(resolveOrchestratorInstanceRoot(input), "data", "backups");
}

export function resolveHomeAwarePath(value: string): string {
  return path.resolve(expandHomePrefix(value));
}

// The archived workspace protocol imports these names from the installed shared package.
export {
  resolveOrchestratorConfigPathForInstance as resolvePaperclipConfigPathForInstance,
  resolveOrchestratorHomeDir as resolvePaperclipHomeDir,
  resolveOrchestratorInstanceId as resolvePaperclipInstanceId,
  resolveOrchestratorInstanceRoot as resolvePaperclipInstanceRoot,
};
