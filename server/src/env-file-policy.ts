export function shouldLoadWorkingDirectoryEnv(input: {
  cwdEnvExists: boolean;
  isOrchestratorEnvFile: boolean;
  env?: NodeJS.ProcessEnv;
}): boolean {
  const env = input.env ?? process.env;
  return env.ORCHESTRATOR_DISABLE_CWD_ENV_FILE !== "true"
    && input.cwdEnvExists
    && !input.isOrchestratorEnvFile;
}
