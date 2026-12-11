import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { OrchestratorApiClient } from "./client.js";
import { readConfigFromEnv, type OrchestratorMcpConfig } from "./config.js";
import { createToolDefinitions } from "./tools.js";

export function createOrchestratorMcpServer(config: OrchestratorMcpConfig = readConfigFromEnv()) {
  const server = new McpServer({
    name: "orchestrator",
    version: "0.1.0",
  });

  const client = new OrchestratorApiClient(config);
  const tools = createToolDefinitions(client);
  for (const tool of tools) {
    server.tool(tool.name, tool.description, tool.schema.shape, tool.execute);
  }

  return {
    server,
    tools,
    client,
  };
}

export async function runServer(config: OrchestratorMcpConfig = readConfigFromEnv()) {
  const { server } = createOrchestratorMcpServer(config);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
