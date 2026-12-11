import { AGENT_OBSERVABILITY_ENV_KEYS } from "./drivers/agent-observability.js";
/** Names minted by the controller from the resolved task configuration.
 * Values remain in the process environment, never in argv or this manifest.
 * Do not mint this projection from ambient process.env.
 */
export const CONFIGURED_ENVIRONMENT_KEYS = "ORCHESTRATOR_CONFIGURED_ENV_KEYS";

export const GENERATED_RUNTIME_ENVIRONMENT_KEYS: ReadonlySet<string> = new Set([
  CONFIGURED_ENVIRONMENT_KEYS,
  ...AGENT_OBSERVABILITY_ENV_KEYS,
  "ORCHESTRATOR_AGENT_ID", "ORCHESTRATOR_AGENT_KEY_ID", "ORCHESTRATOR_AGENT_PUBLIC_KEY", "ORCHESTRATOR_AGENT_PRIVATE_KEY",
  "ORCHESTRATOR_API_KEY", "ORCHESTRATOR_API_URL", "ORCHESTRATOR_API_BRIDGE_MODE", "ORCHESTRATOR_COMPANY_ID", "ORCHESTRATOR_INSTANCE_ID",
  "ORCHESTRATOR_RUNTIME_NOTIFICATION_HELPER", "ORCHESTRATOR_RUNTIME_NOTIFICATION_CONTEXT", "ORCHESTRATOR_RUN_ID", "ORCHESTRATOR_NORMALIZED_SESSION_ID", "ORCHESTRATOR_RUNNER_INSTANCE_ID", "ORCHESTRATOR_RUNNER_BOOTSTRAP_TICKET", "ORCHESTRATOR_RUNNER_BOOTSTRAP_TICKET", "ORCHESTRATOR_TASK_ID", "ORCHESTRATOR_APPROVAL_ID", "ORCHESTRATOR_APPROVAL_STATUS", "ORCHESTRATOR_LINKED_ISSUE_IDS",
  "ORCHESTRATOR_WAKE_REASON", "ORCHESTRATOR_WAKE_COMMENT_ID", "ORCHESTRATOR_WAKE_PAYLOAD_JSON", "ORCHESTRATOR_EXECUTION_MODE",
  "ORCHESTRATOR_WORKSPACES_JSON", "ORCHESTRATOR_WORKSPACE_ID", "ORCHESTRATOR_WORKSPACE_CWD", "ORCHESTRATOR_WORKSPACE_SOURCE",
  "ORCHESTRATOR_WORKSPACE_REPO_URL", "ORCHESTRATOR_WORKSPACE_REPO_REF", "ORCHESTRATOR_WORKSPACE_BRANCH",
  "ORCHESTRATOR_WORKSPACE_WORKTREE_PATH", "ORCHESTRATOR_WORKSPACE_REALIZATION_MODE", "ORCHESTRATOR_WORKSPACE_AUTHORITATIVE_ROOT",
  "ORCHESTRATOR_RUNTIME_PRIMARY_URL", "ORCHESTRATOR_RUNTIME_SERVICES_JSON", "ORCHESTRATOR_RUNTIME_SERVICE_INTENTS_JSON",
  "ORCHESTRATOR_AGENT_MESSAGE_KEY", "ORCHESTRATOR_HARNESS_CHECKOUT_KEY", "ORCHESTRATOR_EXTERNAL_CHAT_EXECUTION_BOUND_KEY",
  "ORCHESTRATOR_NATIVE_MCP_STDIO", "ORCHESTRATOR_NATIVE_MCP_PROXY",
  "ORCHESTRATOR_NATIVE_MCP_NAME", "ORCHESTRATOR_NATIVE_MCP_URL", "ORCHESTRATOR_NATIVE_MCP_TOKEN", "ORCHESTRATOR_AI_PROVIDER_KEY",
  "ORCHESTRATOR_PROVIDER_TRACE_PATH", "ORCHESTRATOR_PROVIDER_TRACE_MAX_BYTES", "ORCHESTRATOR_ACPX_CREDENTIAL_BINDING",
  "ORCHESTRATOR_RUNNER_NETWORK_ACCESS", "ORCHESTRATOR_RUNNER_NETWORK_ROOTS", "ORCHESTRATOR_RUNNER_EXTERNAL_SANDBOX",
  "ORCHESTRATOR_GITHUB_AUTH_MODE", "ORCHESTRATOR_GITHUB_HOST_HOME", "ORCHESTRATOR_GIT_METADATA_ROOTS",
  "ORCHESTRATOR_GITHUB_BROKER_TOKEN", "ORCHESTRATOR_GITHUB_BROKER_URL", "ORCHESTRATOR_GITHUB_BRIDGE_TOKEN", "ORCHESTRATOR_GITHUB_LAUNCHER_DIR",
]);

export const PROVIDER_CREDENTIAL_ENVIRONMENT_KEYS: readonly string[] = [
  "OPENAI_API_KEY", "CODEX_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN",
  "AWS_BEARER_TOKEN_BEDROCK", "OPENROUTER_API_KEY", "XAI_API_KEY", "CURSOR_API_KEY", "CURSOR_AUTH_TOKEN",
  "COPILOT_GITHUB_TOKEN", "KIMI_API_KEY", "GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN", "ORCHESTRATOR_GIT_TOKEN",
];

const RESERVED_KEYS = new Set([
  "PATH", "HOME", "USERPROFILE", "CODEX_HOME", "AGENT_HOME", "SHELL", "NODE_OPTIONS", "NODE_PATH",
  "PYTHONPATH", "PYTHONHOME", "RUBYOPT", "RUBYLIB", "PERL5OPT", "PERL5LIB", "BASH_ENV", "ENV", "ZDOTDIR", "GH_CONFIG_DIR",
  ...PROVIDER_CREDENTIAL_ENVIRONMENT_KEYS,
]);

function eligibleKey(key: string): boolean {
  const upper = key.toUpperCase();
  return /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(key)
    && !GENERATED_RUNTIME_ENVIRONMENT_KEYS.has(upper)
    && !RESERVED_KEYS.has(upper)
    && !/^(?:LD_|DYLD_|GIT_CONFIG_|ORCHESTRATOR_(?:RUNNER_|NATIVE_|GITHUB_|ACPX_|CURSOR_CLOUD_|VERIFIED_))/.test(upper);
}

function checkedNames(names: unknown): string[] {
  if (!Array.isArray(names) || names.length > 128 || names.some(name => typeof name !== "string" || !eligibleKey(name))
    || new Set(names).size !== names.length) throw new Error("Invalid configured environment projection");
  return (names as string[]).sort();
}

/** Mint at the server's resolved configuration boundary, before host inheritance. */
export function configuredEnvironmentProjection(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const names = checkedNames(Object.keys(source).filter(key => source[key] !== undefined && eligibleKey(key)));
  return configuredEnvironment({ ...source, [CONFIGURED_ENVIRONMENT_KEYS]: JSON.stringify(names) });
}

/** Accept only an explicitly supplied, controller-minted projection. */
export function configuredEnvironment(source: NodeJS.ProcessEnv | undefined): NodeJS.ProcessEnv {
  const raw = source?.[CONFIGURED_ENVIRONMENT_KEYS];
  if (raw === undefined) return {};
  if (Buffer.byteLength(raw) > 20_000) throw new Error("Invalid configured environment projection");
  let names: string[];
  try { names = checkedNames(JSON.parse(raw)); } catch { throw new Error("Invalid configured environment projection"); }
  const result: NodeJS.ProcessEnv = {};
  let bytes = 0;
  for (const name of names) {
    const value = source?.[name];
    if (typeof value !== "string" || value.includes("\0")) throw new Error("Invalid configured environment value");
    const size = Buffer.byteLength(name) + Buffer.byteLength(value);
    bytes += size;
    if (size > 65_536 || bytes > 262_144) throw new Error("Configured environment exceeds its bounded launch size");
    result[name] = value;
  }
  result[CONFIGURED_ENVIRONMENT_KEYS] = JSON.stringify(names);
  return result;
}

export function configuredEnvironmentKeys(source: NodeJS.ProcessEnv | undefined): string[] {
  return Object.keys(configuredEnvironment(source)).filter(key => key !== CONFIGURED_ENVIRONMENT_KEYS).sort();
}
