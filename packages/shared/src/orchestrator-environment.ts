// The embedded server still passes some historical keys to retained integrations.
export function applyOrchestratorEnvironment(): void {
  for (const name of [
    "HOME", "CONFIG", "INSTANCE_ID", "AGENT_JWT_SECRET", "TEAMS_CATALOG_DIR",
    "MIGRATION_AUTO_APPLY", "ANNOUNCEMENTS_ENABLED", "UPDATE_CHECK", "NO_BROWSER",
    "API_URL", "API_KEY", "RUN_ID", "RUNNER_REMOTE_PROVIDER_PACK_PATH",
  ]) {
    const current = process.env[`ORCHESTRATOR_${name}`];
    if (current !== undefined) process.env[`PAPERCLIP_${name}`] = current;
  }
}
