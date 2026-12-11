import {
  orchestratorCloudConnectorEnrollmentStatus,
  type OrchestratorCloudConnectorEnrollmentStatus,
} from "./orchestrator-cloud-connector-enrollment.js";
import {
  createOrchestratorCloudConnector,
  orchestratorCloudConnectorConfigFromEnv,
} from "./orchestrator-cloud-connector.js";

export async function reconcileOrchestratorCloudConnectorEnrollmentStatus(
  env: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = fetch,
): Promise<OrchestratorCloudConnectorEnrollmentStatus> {
  const local = orchestratorCloudConnectorEnrollmentStatus(env);
  if (!local.configured) return local;
  const config = orchestratorCloudConnectorConfigFromEnv(env);
  if (!config) return { ...local, configured: false, status: "not_configured" };
  try {
    const status = await createOrchestratorCloudConnector({ config, request }).getInstanceStatus();
    if (status === "active") return { ...local, configured: true, status: "active" };
    if (status === "suspended") return { ...local, configured: false, status: "suspended" };
    return { ...local, configured: false, status: "not_configured" };
  } catch {
    return { ...local, configured: false, status: "unverified" };
  }
}
