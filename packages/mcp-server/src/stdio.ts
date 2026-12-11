#!/usr/bin/env node
import { runServer } from "./index.js";

void runServer().catch((error) => {
  console.error("Failed to start Orchestrator MCP server:", error);
  process.exit(1);
});
