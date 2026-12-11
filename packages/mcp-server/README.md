# Orchestrator MCP Server

Model Context Protocol server for Orchestrator.

This package is a thin MCP wrapper over the existing Orchestrator REST API. It does
not talk to the database directly and it does not reimplement business logic.

## Authentication

The server reads its configuration from environment variables:

- `ORCHESTRATOR_API_URL` - Orchestrator base URL, for example `http://localhost:3100`
- `ORCHESTRATOR_API_KEY` - bearer token used for `/api` requests
- `ORCHESTRATOR_COMPANY_ID` - optional default company for company-scoped tools
- `ORCHESTRATOR_AGENT_ID` - optional default agent for checkout helpers
- `ORCHESTRATOR_RUN_ID` - optional run id forwarded on mutating requests

Inside an active heartbeat, Orchestrator also injects `ORCHESTRATOR_RUNTIME_TOOLS_*` variables. They enable the run-scoped `connections_search` and `connection_request` tools and expire with the run.

## Usage

```sh
npx -y @cockpit-orchestrator/mcp-server
```

Or locally in this repo:

```sh
pnpm --filter @cockpit-orchestrator/mcp-server build
node packages/mcp-server/dist/stdio.js
```

## Tool Surface

Run-scoped connection tools:

- `connections_search`
- `connection_request`

Read tools:

- `orchestratorMe`
- `orchestratorInboxLite`
- `orchestratorListAgents`
- `orchestratorGetAgent`
- `orchestratorListIssues`
- `orchestratorGetIssue`
- `orchestratorGetHeartbeatContext`
- `orchestratorListComments`
- `orchestratorGetComment`
- `orchestratorListIssueApprovals`
- `orchestratorListDocuments`
- `orchestratorGetDocument`
- `orchestratorListDocumentRevisions`
- `orchestratorListProjects`
- `orchestratorGetProject`
- `orchestratorGetIssueWorkspaceRuntime`
- `orchestratorWaitForIssueWorkspaceService`
- `orchestratorListGoals`
- `orchestratorGetGoal`
- `orchestratorListApprovals`
- `orchestratorGetApproval`
- `orchestratorGetApprovalIssues`
- `orchestratorListApprovalComments`

Write tools:

- `orchestratorCreateIssue`
- `orchestratorUpdateIssue`
- `orchestratorCheckoutIssue`
- `orchestratorReleaseIssue`
- `orchestratorAddComment`
- `orchestratorSuggestTasks`
- `orchestratorAskUserQuestions`
- `orchestratorRequestConfirmation`
- `orchestratorUpsertIssueDocument`
- `orchestratorRestoreIssueDocumentRevision`
- `orchestratorControlIssueWorkspaceServices`
- `orchestratorCreateApproval`
- `orchestratorLinkIssueApproval`
- `orchestratorUnlinkIssueApproval`
- `orchestratorApprovalDecision`
- `orchestratorAddApprovalComment`

Escape hatch:

- `orchestratorApiRequest`

`orchestratorApiRequest` is limited to paths under `/api` and JSON bodies. It is
meant for endpoints that do not yet have a dedicated MCP tool.
