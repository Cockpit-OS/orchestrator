/**
 * @deprecated Orchestrator ID is identity-only. Import the Orchestrator Cloud
 * connector names from `orchestrator-cloud-connector.ts` for new code.
 *
 * These aliases keep source compatibility while deployments and persisted app
 * definitions move from the former Orchestrator ID broker prototype.
 */
export {
  GMAIL_CONNECTOR_SCOPES,
  GMAIL_MCP_URL,
  GOOGLE_WORKSPACE_CONNECTOR_PROFILES,
  OrchestratorCloudConnectorError as OrchestratorIdConnectorError,
  createOrchestratorCloudConnector as createOrchestratorIdGmailConnector,
  orchestratorCloudConnectorCapabilitiesFromEnv as orchestratorIdGoogleConnectorCapabilitiesFromEnv,
  orchestratorCloudConnectorConfigFromEnv as orchestratorIdGmailConnectorConfigFromEnv,
} from "./orchestrator-cloud-connector.js";

export type {
  OrchestratorCloudConnector as OrchestratorIdGmailConnector,
  OrchestratorCloudConnector as OrchestratorIdGoogleWorkspaceConnector,
  OrchestratorCloudConnectorConfig as OrchestratorIdGmailConnectorConfig,
  OrchestratorCloudConnectorEnvironment as OrchestratorIdConnectorEnvironment,
  OrchestratorCloudConnectorOperation as OrchestratorIdConnectorOperation,
  SealedGmailCredentials,
  SealedGoogleWorkspaceCredentials,
} from "./orchestrator-cloud-connector.js";
