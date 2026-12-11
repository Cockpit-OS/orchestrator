import path from "node:path";
import {
  expandHomePrefix,
  resolveDefaultConfigPath,
  resolveDefaultContextPath,
  resolveOrchestratorInstanceId,
} from "./home.js";

export interface DataDirOptionLike {
  dataDir?: string;
  config?: string;
  context?: string;
  instance?: string;
}

export interface DataDirCommandSupport {
  hasConfigOption?: boolean;
  hasContextOption?: boolean;
}

export function applyDataDirOverride(
  options: DataDirOptionLike,
  support: DataDirCommandSupport = {},
): string | null {
  const rawDataDir = options.dataDir?.trim();
  if (!rawDataDir) return null;

  const resolvedDataDir = path.resolve(expandHomePrefix(rawDataDir));
  process.env.ORCHESTRATOR_HOME = resolvedDataDir;

  if (support.hasConfigOption) {
    const hasConfigOverride = Boolean(options.config?.trim()) || Boolean(process.env.ORCHESTRATOR_CONFIG?.trim());
    if (!hasConfigOverride) {
      const instanceId = resolveOrchestratorInstanceId(options.instance);
      process.env.ORCHESTRATOR_INSTANCE_ID = instanceId;
      process.env.ORCHESTRATOR_CONFIG = resolveDefaultConfigPath(instanceId);
    }
  }

  if (support.hasContextOption) {
    const hasContextOverride = Boolean(options.context?.trim()) || Boolean(process.env.ORCHESTRATOR_CONTEXT?.trim());
    if (!hasContextOverride) {
      process.env.ORCHESTRATOR_CONTEXT = resolveDefaultContextPath();
    }
  }

  return resolvedDataDir;
}
