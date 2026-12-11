/**
 * @deprecated Paperclip ID is identity-only. Import the Paperclip Cloud
 * connector names from `orchestrator-cloud-connector.ts` for new code.
 *
 * These aliases keep source compatibility while deployments and persisted app
 * definitions move from the former Paperclip ID broker prototype.
 */
export {
  GMAIL_CONNECTOR_SCOPES,
  GMAIL_MCP_URL,
  GOOGLE_WORKSPACE_CONNECTOR_PROFILES,
  OrchestratorCloudConnectorError as PaperclipIdConnectorError,
  createOrchestratorCloudConnector as createPaperclipIdGmailConnector,
  orchestratorCloudConnectorCapabilitiesFromEnv as paperclipIdGoogleConnectorCapabilitiesFromEnv,
  orchestratorCloudConnectorConfigFromEnv as paperclipIdGmailConnectorConfigFromEnv,
} from "./orchestrator-cloud-connector.js";

export type {
  OrchestratorCloudConnector as PaperclipIdGmailConnector,
  OrchestratorCloudConnector as PaperclipIdGoogleWorkspaceConnector,
  OrchestratorCloudConnectorConfig as PaperclipIdGmailConnectorConfig,
  OrchestratorCloudConnectorEnvironment as PaperclipIdConnectorEnvironment,
  OrchestratorCloudConnectorOperation as PaperclipIdConnectorOperation,
  SealedGmailCredentials,
  SealedGoogleWorkspaceCredentials,
} from "./orchestrator-cloud-connector.js";
