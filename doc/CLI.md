# CLI Reference

Use the `cockpit-orchestrator` executable bundled with Cockpit. The examples
using `npx cockpit-orchestrator` assume the fork CLI is locally available.
With the bundled executable, run the same subcommand directly.

The Orchestrator CLI supports:

- installation and lifecycle management (`install`, `uninstall`, `update`, `upgrade`, `service`)
- instance setup/diagnostics (`onboard`, `doctor`, `configure`, `env`, `allowed-hostname`, `env-lab`)
- control-plane client operations (issues, approvals, agents, activity, dashboard)

## Browser-approved Board authentication

`npx cockpit-orchestrator auth login --api-base <instance-url>` creates a ten-minute
challenge and prints a browser approval link. Sign in to the instance, review
the requesting command and full Board access, then approve. The pending token
cannot authenticate before approval. The CLI verifies its resulting identity
before storing its credential in its private auth store. The default Board key
expires after thirty days; `npx cockpit-orchestrator auth logout` attempts server-side revocation and removes the
local credential; check its `revoked` result.

A requested company supplies audit context, not a restriction on the key's
access. Approval requires current access to that company (active membership or
instance-admin authority). A different person cannot take over an approved
challenge. Cancellation and approval serialize on the same challenge; cancelling
an already approved challenge does not revoke its key.

The instance limits challenge creation to twenty requests per minute per client
IP, and polling to 120, using separate process-local budgets. The normal
one-second poll interval remains supported. HTTP 429 includes `Retry-After`.
Operators behind a proxy must configure `TRUST_PROXY` for their actual trusted
proxy boundary; client-supplied forwarding headers alone never mint a budget.
These limits are per instance process, not a distributed denial-of-service or
historical-record retention guarantee.

The browser approval page retries only rate-limited challenge reads, up to
three times. It honors the server delay, or waits sixty seconds when no valid
delay is provided. Scheduling stops at ten minutes or a known earlier
challenge expiry. Browser suspension can delay a queued read. The server still
enforces the original expiry. Approval is never resubmitted automatically.

Cloud front doors must preserve only anonymous challenge creation and
capability-bound status polling. Approval uses the normal signed-in browser;
no Cloud user identity is synthesized for the CLI's unauthenticated requests.

## Security: safe invocation for content-bearing arguments

Use `npx cockpit-orchestrator` for any command whose argument can hold untrusted or
semi-trusted content. Untrusted content includes issue text, comment bodies,
Markdown, pasted snippets, and model output. `npx` runs the CLI binary directly.
It passes the argument as an inert `argv` value. It does not run a shell over the
value. `npx cockpit-orchestrator` works on any machine with Node: it runs a local install
of the `cockpit-orchestrator` package, and it fetches the published package when no local
install is present.

Do not use `pnpm cockpit-orchestrator` for a content-bearing argument. `pnpm cockpit-orchestrator`
is a `package.json` script. `pnpm` builds a `/bin/sh` command string and appends
the argument to it, so the shell reads the argument first. The shell interprets
these spans before the CLI starts:

- command substitution: a backtick pair or `$( )`
- variable expansion: `$NAME` or `${NAME}` (this can leak a secret value into the persisted argument)

A crafted value can run an arbitrary command as the invoking user. A crafted
value can also expand an environment variable into the stored argument. No
CLI-side check stops this, because the shell runs before `cli/src` starts. This
is true even when the argument comes from a quoted shell variable, because `pnpm`
re-evaluates the value in its own shell.

Safe forms:

- `npx cockpit-orchestrator <command> <args>` — the documented default. It passes an inert
  `argv` value and runs on any machine.
- `node cli/node_modules/tsx/dist/cli.mjs cli/src/index.ts <command> <args>` —
  the safe form to run the local source from a monorepo checkout. It is the exact
  command that the `pnpm cockpit-orchestrator` script wraps, but it runs directly, so no
  shell reads the argument. Use it when you must test your local `cli/src`
  changes with a content-bearing argument.

Unsafe or broken forms:

- `pnpm cockpit-orchestrator <command> <args>` — unsafe. `pnpm` runs the argument through a
  shell first.
- `pnpm run <script> -- <args>`, or any `package.json` script that wraps the CLI —
  unsafe for the same reason.
- `pnpm exec cockpit-orchestrator <command> <args>` — broken. The root workspace does not
  depend on the `cockpit-orchestrator` package, so `pnpm` does not link its binary into
  `node_modules/.bin`. The command fails with `Command "cockpit-orchestrator" not found`,
  even after a build. Do not use it.

Static placeholders only: a document must show a static placeholder such as
`<host>` in a command example, never a live `$( )` or `$NAME` span. The reader's
own shell expands such a span on paste, before any CLI or `npx` receives argv, so
a direct-exec form does not stop it.

`pnpm cockpit-orchestrator` stays acceptable only for a fully literal local lifecycle or
setup command. A fully literal command carries no substitutable value. It has no
placeholder, no example value the reader replaces, no interpolation, no path, no
ref, no id, and no name. It holds the subcommand and, at most, flags that take no
value.

The allowlist of literal commands lives in one place:
`server/src/__tests__/cli-invocation-safety.test.ts`. A guard test enforces it
fail-closed. Any `pnpm cockpit-orchestrator` line whose command string is not an exact
allowlist entry is an offender. The allowlist holds commands such as `run`,
`onboard`, `onboard --yes`, `doctor`, `configure --section <name>`, `connect`,
`env-lab up`, `env-lab down`, `context show`, `context list`,
`worktree ensure-seeded`, and `worktree env`.

Every invocation that carries a positional value or an option value uses
`npx cockpit-orchestrator` instead. This covers a hostname (`allowed-hostname`), an import
URL or folder (`company import`), an identifier or secret (`--company-id`,
`--agent-id`, `--claim-secret`), a payload (`--payload-json`), free text
(`--body`, `--title`, `--comment`), a data directory (`--data-dir`), an instance
(`--instance`), a bind preset (`--bind`), a context-profile name, and every
worktree path, ref, id, or name option. A runtime value counts as non-fixed even
when it looks safe. The private-hostname guard builds `allowed-hostname <value>`
from the request Host header, so it uses `npx cockpit-orchestrator`.

For a command that must run the local checked-out source with a value, use the
direct-exec form: `node cli/node_modules/tsx/dist/cli.mjs cli/src/index.ts
<command> <args>`.

The `pnpm --filter @cockpit-orchestrator/*` build and test commands are not CLI
invocation. They do not change.

### Offline and air-gapped use

Cockpit bundles the CLI and its runtime dependencies. Use the installed
`cockpit-orchestrator` executable directly. In a project that already has the
fork CLI installed or cached, `npx --offline cockpit-orchestrator` also works.

To prepare a standalone runtime for an offline host, build the pinned fork
packages using the [repository README](../README.md), then use Cockpit's
`prepare-orchestrator-runtime.ts` to install and audit the local archives.
Transfer the staged runtime for the target platform. Commands that call a
backend still require access to that backend.

## Base Usage

Use repo script in development:

```sh
pnpm cockpit-orchestrator --help
```

Cockpit supplies the backend and CLI. See [installation](INSTALLING.md)
for the fork build and the separate upstream installation instructions.

First-time local bootstrap from a source checkout:

```sh
pnpm cockpit-orchestrator run
```

Choose local instance:

```sh
npx cockpit-orchestrator run --instance dev
```

## Isolated Manual Test Drives

`cockpit-orchestrator test-drive` creates or reuses an isolated local data directory,
ensures one usable CEO agent exists in a fresh database, starts Orchestrator in the
foreground, and opens the browser after initialization succeeds. It never
installs a background service and never creates a goal, project, issue, task,
or heartbeat.

```sh
npx cockpit-orchestrator test-drive \
  [-d, --data-dir <path>] \
  [--company-name <name>] \
  [--agent-name <name>] \
  [--harness <claude|codex|opencode>] \
  [--model <model-id>] \
  [--api-key-env <variable> | --api-key <value>] \
  [--no-browser]
```

Defaults are `Test Company`, a `CEO` agent with the `ceo` role, and the Claude
harness. Without `--data-dir`, every invocation creates a unique OS temporary
directory and prints its absolute path. The directory is retained after exit
for inspection. An explicit data directory is reused and is never reset. The
reused directory must use Orchestrator's embedded database; `DATABASE_URL`,
`DATABASE_MIGRATION_URL`, and configs with `database.mode: postgres` are
rejected so test-drive cannot mutate an external database. The server also
ignores the invocation directory's `.env` for test-drive launches, while still
loading the selected instance's own environment file. Reused directories also
retain the normal guard against colliding with a managed Orchestrator service. The
server uses the first available loopback port at or above `3100`, so an
unrelated local Orchestrator process can remain running.

Harness configuration:

| Harness | Agent adapter | Agent credential variable | Model |
| --- | --- | --- | --- |
| `claude` | `claude_local` | `ANTHROPIC_API_KEY` | Optional; omitted uses the adapter default |
| `codex` | `codex_local` | `OPENAI_API_KEY` | Optional; omitted uses the adapter default |
| `opencode` | `opencode_local` | `OPENROUTER_API_KEY` | Required and must begin with `openrouter/` |

OpenCode model references retain their complete path, including additional
slashes:

```sh
OPENROUTER_API_KEY=... npx cockpit-orchestrator test-drive \
  --harness opencode \
  --model openrouter/anthropic/claude-sonnet-4.5
```

Credentials come from `--api-key`, the variable named by `--api-key-env`, or
the harness's canonical environment variable shown in the table. `--api-key`
and `--api-key-env` are mutually exclusive. A custom source variable is still
stored and projected under the canonical target variable:

```sh
MY_ROUTER_KEY=... npx cockpit-orchestrator test-drive \
  --harness opencode \
  --model openrouter/openai/gpt-5.4 \
  --api-key-env MY_ROUTER_KEY
```

Credentials are stored through Orchestrator's user-secret reference path and are
redacted from Orchestrator command output. Orchestrator does not print `--api-key`,
and it removes the value from its JavaScript argument view immediately after
Commander parses it. Orchestrator does not put the raw argument list in telemetry,
API metadata, or diagnostics. Command wrappers, operating-system process
listings, and shell history can still expose values passed in arguments. This
is an explicit tradeoff for the local test-drive workflow. Prefer an exported
canonical variable or `--api-key-env` when that matters. Provider connectivity,
local harness installation, credential validity, and model availability are
intentionally checked only when the agent first runs.

When invoked inside a linked Git worktree, the command ignores inherited
`ORCHESTRATOR_IN_WORKTREE` state, launches in worktree mode, and verifies **Run
tasks in this worktree** is armed for the current instance before opening the
browser. In a primary checkout or non-Git directory it launches without
worktree mode and does not alter the setting. On reuse, if any company already
exists, all bootstrap flags are ignored and companies, agents, and secrets are
left untouched; worktree-setting reconciliation is the only permitted
mutation.

Use `--no-browser` for a foreground instance that prints its ready URL without
opening it.

## Install, Update, And Uninstall

Managed installs keep CLI payloads under `~/.orchestrator/cli`, expose a stable
`~/.local/bin/cockpit-orchestrator` shim, switch versions atomically, and retain two
previous payloads for rollback.

```sh
cockpit-orchestrator install
cockpit-orchestrator install --canary
cockpit-orchestrator install --version <version>
cockpit-orchestrator install --ref <branch|tag|sha> [--repo owner/repo]
cockpit-orchestrator update
cockpit-orchestrator update --latest|--canary|--version <version>
cockpit-orchestrator update --rollback
cockpit-orchestrator upgrade
cockpit-orchestrator uninstall
```

`upgrade` aliases `update`. `uninstall` removes managed code and the shim but
preserves instance data under `~/.orchestrator/instances/`. See
`doc/INSTALLING.md` for installation methods, security notes, PATH setup, and
the complete update and rollback behavior.

## Onboarding And Service Management

Interactive onboarding offers to install a background service on supported
platforms. `--yes` never installs it implicitly; automation must opt in.

```sh
cockpit-orchestrator onboard
cockpit-orchestrator onboard --yes
cockpit-orchestrator onboard --yes --install-service
cockpit-orchestrator onboard --yes --no-install-service
```

Service lifecycle commands remain under the `service` namespace:

```sh
cockpit-orchestrator service install [--no-start-now] [--no-start-on-login]
cockpit-orchestrator service uninstall
cockpit-orchestrator service start
cockpit-orchestrator service stop
cockpit-orchestrator service restart [--wait]
cockpit-orchestrator service status [--json]
cockpit-orchestrator service logs [-f]
```

Every service verb supports `--instance <id>` and `--json`. Linux and WSL2 use
a systemd user unit when available; macOS uses a LaunchAgent. Unsupported
environments receive foreground `cockpit-orchestrator run` guidance.

`cockpit-orchestrator doctor` includes managed-install and service-health diagnostics in
addition to configuration, storage, database, logging, and port checks.

## Deployment Modes

Mode taxonomy and design intent are documented in `doc/DEPLOYMENT-MODES.md`.

Current CLI behavior:

- `cockpit-orchestrator onboard` and `cockpit-orchestrator configure --section server` set deployment mode in config
- server onboarding/configure ask for reachability intent and write `server.bind`
- `cockpit-orchestrator run --bind <loopback|lan|tailnet>` passes a quickstart bind preset into first-run onboarding when config is missing
- runtime can override mode with `ORCHESTRATOR_DEPLOYMENT_MODE`
- `cockpit-orchestrator run` and `cockpit-orchestrator doctor` still do not expose a direct low-level `--mode` flag

Canonical behavior is documented in `doc/DEPLOYMENT-MODES.md`.

Allow an authenticated/private hostname (for example custom Tailscale DNS):

```sh
npx cockpit-orchestrator allowed-hostname dotta-macbook-pro
```

Bring up the default local SSH fixture for environment testing:

```sh
pnpm cockpit-orchestrator env-lab up
pnpm cockpit-orchestrator env-lab doctor
pnpm cockpit-orchestrator env-lab status --json
pnpm cockpit-orchestrator env-lab down
```

All client commands support:

- `--data-dir <path>`
- `--api-base <url>`
- `--api-key <token>`
- `--context <path>`
- `--profile <name>`
- `--json`

Company-scoped commands also support `--company-id <id>`.

API base resolution order:

1. `--api-base <url>`
2. `ORCHESTRATOR_API_URL`
3. selected context profile `apiBase`
4. local Orchestrator config server port
5. `http://localhost:3100`

Connection failures include the attempted URL and a `GET /api/health` check hint.

## Connect Wizard

```sh
pnpm cockpit-orchestrator connect
```

`connect` confirms the resolved API base, verifies `GET /api/health`, authenticates board access when needed, and saves a persona-aware profile:

- `persona=board` for board operator profiles
- `persona=agent` with `agentId` and `agentName` for agent profiles

Profiles store token env-var names, not plaintext tokens. The wizard prints shell exports for the newly created token.

Use `--data-dir` on any CLI command to isolate all default local state (config/context/db/logs/storage/secrets) away from `~/.orchestrator`:

```sh
npx cockpit-orchestrator run --data-dir ./tmp/orchestrator-dev
npx cockpit-orchestrator issue list --data-dir ./tmp/orchestrator-dev
```

## Context Profiles

Store local defaults in `~/.orchestrator/context.json`:

```sh
npx cockpit-orchestrator context set --api-base http://localhost:3100 --company-id <company-id>
npx cockpit-orchestrator context set --persona agent --agent-id <agent-id> --api-key-env-var-name ORCHESTRATOR_API_KEY
pnpm cockpit-orchestrator context show
pnpm cockpit-orchestrator context list
npx cockpit-orchestrator context use default
```

To avoid storing secrets in context, set `apiKeyEnvVarName` and keep the key in env:

```sh
npx cockpit-orchestrator context set --api-key-env-var-name ORCHESTRATOR_API_KEY
export ORCHESTRATOR_API_KEY=...
```

## Organization Commands

```sh
npx cockpit-orchestrator company list
npx cockpit-orchestrator company get <company-id>
npx cockpit-orchestrator company current [--company-id <company-id>]
npx cockpit-orchestrator company stats
npx cockpit-orchestrator company create --payload-json '{...}'
npx cockpit-orchestrator company update <company-id> --payload-json '{...}'
npx cockpit-orchestrator company branding:update <company-id> --payload-json '{...}'
npx cockpit-orchestrator company archive <company-id>
npx cockpit-orchestrator company export <company-id> --out ./company --include company,agents,projects,issues,skills
npx cockpit-orchestrator company export:preview <company-id> --payload-json '{...}'
npx cockpit-orchestrator company export:api <company-id> --payload-json '{...}'
npx cockpit-orchestrator company import ./company --target new --new-company-name "Imported Company"
npx cockpit-orchestrator company import:preview <company-id> --payload-json '{...}'
npx cockpit-orchestrator company import:apply <company-id> --payload-json '{...}'
npx cockpit-orchestrator company delete <company-id-or-prefix> --yes --confirm <same-id-or-prefix>
```

Examples:

```sh
npx cockpit-orchestrator company delete ORC --yes --confirm ORC
npx cockpit-orchestrator company delete 5cbe79ee-acb3-4597-896e-7662742593cd --yes --confirm 5cbe79ee-acb3-4597-896e-7662742593cd
```

Notes:

- With agent authentication, `company list` and `company current` are
  agent-safe company selectors. `company list` first tries the board-wide list;
  if that is forbidden, it uses `--company-id`, `ORCHESTRATOR_COMPANY_ID`, context,
  or `/api/agents/me` and then reads only that scoped company.
- `company create` requires board/instance-admin authentication because it is
  an instance-wide setup command.
- Deletion is server-gated by `ORCHESTRATOR_ENABLE_COMPANY_DELETION`.
- With agent authentication, company deletion is company-scoped. Use the current company ID/prefix (for example via `--company-id` or `ORCHESTRATOR_COMPANY_ID`), not another company.

## Issue Commands

```sh
npx cockpit-orchestrator issue list --company-id <company-id> [--status todo,in_progress] [--assignee-agent-id <agent-id>] [--match text]
npx cockpit-orchestrator issue get <issue-id-or-identifier>
npx cockpit-orchestrator issue create --company-id <company-id> --title "..." [--description "..."] [--status todo] [--priority high] [--parent-id <issue-id> | --standalone]
npx cockpit-orchestrator issue update <issue-id> [--status in_progress] [--comment "..."]
npx cockpit-orchestrator issue delete <issue-id> --yes
npx cockpit-orchestrator issue comment <issue-id> --body "..." [--attachment-id <id...>] [--reopen]
npx cockpit-orchestrator issue comments <issue-id> [--limit 50]
npx cockpit-orchestrator issue comment:get <issue-id> <comment-id>
npx cockpit-orchestrator issue comment:delete <issue-id> <comment-id>
npx cockpit-orchestrator issue runs <issue-id-or-identifier>
npx cockpit-orchestrator issue live-runs <issue-id-or-identifier>
npx cockpit-orchestrator issue active-run <issue-id-or-identifier>
npx cockpit-orchestrator issue heartbeat-context <issue-id>
npx cockpit-orchestrator issue checkout <issue-id> --agent-id <agent-id> [--expected-statuses todo,backlog,blocked]
npx cockpit-orchestrator issue release <issue-id>
npx cockpit-orchestrator issue force-release <issue-id>
```

`issue create` sent from an agent run bound to an ordinary execution task is parented under that task when `--parent-id` is omitted; pass `--standalone` to create intentionally top-level work (`parentId: null`). The two flags are mutually exclusive.

Issue subresources are exposed as Orchestrator API wrappers. Commands that map to broad server schemas accept JSON payloads and validate them with shared schemas before sending.

```sh
npx cockpit-orchestrator issue child:create <issue-id> --payload-json '{"title":"Child task"}'
npx cockpit-orchestrator issue approvals <issue-id>
npx cockpit-orchestrator issue approval:link <issue-id> <approval-id>
npx cockpit-orchestrator issue approval:unlink <issue-id> <approval-id>
npx cockpit-orchestrator issue read <issue-id>
npx cockpit-orchestrator issue unread <issue-id>
npx cockpit-orchestrator issue archive <issue-id>
npx cockpit-orchestrator issue unarchive <issue-id>
npx cockpit-orchestrator issue recovery-actions <issue-id>
npx cockpit-orchestrator issue recovery:resolve <issue-id> --outcome restored --source-issue-status todo
```

```sh
npx cockpit-orchestrator issue documents <issue-id> [--include-system]
npx cockpit-orchestrator issue document:get <issue-id> <key>
npx cockpit-orchestrator issue document:put <issue-id> <key> --body-file ./plan.md [--title Plan]
npx cockpit-orchestrator issue document:lock <issue-id> <key>
npx cockpit-orchestrator issue document:unlock <issue-id> <key>
npx cockpit-orchestrator issue document:revisions <issue-id> <key>
npx cockpit-orchestrator issue document:restore <issue-id> <key> <revision-id>
npx cockpit-orchestrator issue document:delete <issue-id> <key>
```

```sh
npx cockpit-orchestrator issue work-products <issue-id>
npx cockpit-orchestrator issue work-product:create <issue-id> --payload-json '{"type":"pull_request","provider":"github","title":"PR"}'
npx cockpit-orchestrator issue work-product:update <work-product-id> --payload-json '{"status":"archived"}'
npx cockpit-orchestrator issue work-product:delete <work-product-id>
npx cockpit-orchestrator issue interactions <issue-id>
npx cockpit-orchestrator issue interaction:create <issue-id> --payload-json '{"kind":"request_confirmation","payload":{"version":1,"prompt":"Continue?"}}'
npx cockpit-orchestrator issue interaction:accept <issue-id> <interaction-id> [--selected-client-keys key1,key2]
npx cockpit-orchestrator issue interaction:reject <issue-id> <interaction-id> [--reason "..."]
npx cockpit-orchestrator issue interaction:respond <issue-id> <interaction-id> --answers-json '[{"questionId":"q1","optionIds":["yes"]}]'
npx cockpit-orchestrator issue interaction:cancel <issue-id> <interaction-id> [--reason "..."]
```

```sh
npx cockpit-orchestrator issue tree-state <issue-id>
npx cockpit-orchestrator issue tree-preview <issue-id> --payload-json '{"mode":"pause"}'
npx cockpit-orchestrator issue tree-holds <issue-id> [--status active] [--include-members]
npx cockpit-orchestrator issue tree-hold:create <issue-id> --payload-json '{"mode":"pause","reason":"review"}'
npx cockpit-orchestrator issue tree-hold:get <issue-id> <hold-id>
npx cockpit-orchestrator issue tree-hold:release <issue-id> <hold-id> [--payload-json '{"reason":"done"}']
npx cockpit-orchestrator issue attachments <issue-id>
npx cockpit-orchestrator issue attachment:upload <issue-id> --company-id <company-id> --file ./artifact.txt
npx cockpit-orchestrator issue attachment:download <attachment-id> [--out ./artifact.txt]
npx cockpit-orchestrator issue attachment:delete <attachment-id>
npx cockpit-orchestrator issue label:list --company-id <company-id>
npx cockpit-orchestrator issue label:create --company-id <company-id> --name bug --color '#ff0000'
npx cockpit-orchestrator issue label:delete <label-id>
npx cockpit-orchestrator issue feedback:votes <issue-id>
npx cockpit-orchestrator issue feedback:vote <issue-id> --payload-json '{"targetType":"issue_comment","targetId":"...","vote":"up"}'
```

## Project Commands

```sh
npx cockpit-orchestrator project list --company-id <company-id>
npx cockpit-orchestrator project get <project-id-or-shortname> [--company-id <company-id>]
npx cockpit-orchestrator project create --company-id <company-id> --name "Launch Site" [--goal-ids <id1,id2>] [--lead-agent-id <id>]
npx cockpit-orchestrator project update <project-id-or-shortname> [--status in_progress] [--company-id <company-id>]
npx cockpit-orchestrator project delete <project-id-or-shortname> --yes [--company-id <company-id>]
```

Advanced project fields accept JSON:

```sh
npx cockpit-orchestrator project create --company-id <company-id> --name "Ops" --env-json '{"OPENAI_API_KEY":{"kind":"secret","secretName":"openai-api-key"}}'
npx cockpit-orchestrator project update <project-id> --execution-workspace-policy-json '{"enabled":true,"defaultMode":"shared_workspace"}'
```

## Goal Commands

```sh
npx cockpit-orchestrator goal list --company-id <company-id>
npx cockpit-orchestrator goal get <goal-id>
npx cockpit-orchestrator goal create --company-id <company-id> --title "Grow revenue" [--level company] [--status active]
npx cockpit-orchestrator goal update <goal-id> [--title "..."] [--status achieved]
npx cockpit-orchestrator goal delete <goal-id> --yes
```

## Agent Commands

```sh
npx cockpit-orchestrator agent list --company-id <company-id>
npx cockpit-orchestrator agent get <agent-id>
npx cockpit-orchestrator agent create --company-id <company-id> --payload-json '{"name":"Builder","adapterType":"codex_local"}'
npx cockpit-orchestrator agent hire --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator agent update <agent-id> --payload-json '{"title":"Senior Builder"}'
npx cockpit-orchestrator agent delete <agent-id> --yes
npx cockpit-orchestrator agent me
npx cockpit-orchestrator agent inbox
npx cockpit-orchestrator agent inbox-mine --user-id <board-user-id>
npx cockpit-orchestrator agent wake <agent-id-or-shortname> [--company-id <company-id>] [--reason "..."] [--payload '{"issueId":"..."}']
npx cockpit-orchestrator agent pause <agent-id>
npx cockpit-orchestrator agent resume <agent-id>
npx cockpit-orchestrator agent approve <agent-id>
npx cockpit-orchestrator agent terminate <agent-id>
npx cockpit-orchestrator agent heartbeat:invoke <agent-id>
npx cockpit-orchestrator agent claude-login <agent-id>
npx cockpit-orchestrator agent local-cli <agent-id-or-shortname> --company-id <company-id>
```

Agent configuration and runtime endpoints:

```sh
npx cockpit-orchestrator agent permissions:update <agent-id> --payload-json '{"canCreateAgents":true,"canCreateSkills":true,"canAssignTasks":true}'
npx cockpit-orchestrator agent configuration <agent-id>
npx cockpit-orchestrator agent config-revisions <agent-id>
npx cockpit-orchestrator agent config-revision:get <agent-id> <revision-id>
npx cockpit-orchestrator agent config-revision:rollback <agent-id> <revision-id>
npx cockpit-orchestrator agent runtime-state <agent-id>
npx cockpit-orchestrator agent runtime-state:reset-session <agent-id> [--task-key <key>]
npx cockpit-orchestrator agent task-sessions <agent-id>
npx cockpit-orchestrator agent skills <agent-id>
npx cockpit-orchestrator agent skills:sync <agent-id> --desired-skills orchestrator,github --mode add
npx cockpit-orchestrator agent instructions-path:update <agent-id> --payload-json '{"path":"/path/to/AGENTS.md"}'
npx cockpit-orchestrator agent instructions-bundle <agent-id>
npx cockpit-orchestrator agent instructions-bundle:update <agent-id> --payload-json '{"mode":"managed"}'
npx cockpit-orchestrator agent instructions-file:get <agent-id> --path AGENTS.md
npx cockpit-orchestrator agent instructions-file:put <agent-id> --path AGENTS.md --content-file ./AGENTS.md
npx cockpit-orchestrator agent instructions-file:delete <agent-id> --path AGENTS.md --yes
```

Agent config, instructions, skills, project env, environment, secret, and workspace edits affect the next run. Active runs finish with the config they started with. When a saved session, reused workspace, or sandbox lease no longer matches the effective next-run config, Orchestrator may start fresh execution and records non-sensitive freshness categories in run result JSON and workspace operation logs.

`agent local-cli` is the quickest way to run local Claude/Codex manually as an Orchestrator agent:

- creates a new long-lived agent API key
- installs missing Orchestrator skills into `~/.codex/skills` and `~/.claude/skills`
- prints `export ...` lines for `ORCHESTRATOR_API_URL`, `ORCHESTRATOR_COMPANY_ID`, `ORCHESTRATOR_AGENT_ID`, and `ORCHESTRATOR_API_KEY`

Example for shortname-based local setup:

```sh
npx cockpit-orchestrator agent local-cli codexcoder --company-id <company-id>
npx cockpit-orchestrator agent local-cli claudecoder --company-id <company-id>
```

## Token Commands

Agent API keys are scoped to one company and one agent. Plaintext tokens are printed once at creation.

```sh
npx cockpit-orchestrator token agent create --company-id <company-id> --agent <agent-id-or-name> --name external-worker
npx cockpit-orchestrator token agent list --company-id <company-id> --agent <agent-id-or-name>
npx cockpit-orchestrator token agent revoke --company-id <company-id> --agent <agent-id-or-name> <key-id>
```

Named board API keys use the board authorization model, support revocation and expiration metadata, and are audited server-side.

```sh
npx cockpit-orchestrator token board create --company-id <company-id> --name external-admin
npx cockpit-orchestrator token board create --name short-lived --ttl-days 7
npx cockpit-orchestrator token board list
npx cockpit-orchestrator token board revoke <key-id>
```

## Run Commands

`cockpit-orchestrator run` without a subcommand still bootstraps and starts a local Orchestrator instance. The subcommands below inspect and control API heartbeat runs.

```sh
npx cockpit-orchestrator run list --company-id <company-id> [--agent-id <agent-id>] [--limit 50]
npx cockpit-orchestrator run live --company-id <company-id> [--limit 50] [--min-count 0]
npx cockpit-orchestrator run get <run-id>
npx cockpit-orchestrator run events <run-id> [--after-seq 0] [--limit 200]
npx cockpit-orchestrator run log <run-id> [--offset 0] [--limit-bytes 16384] [--text]
npx cockpit-orchestrator run cancel <run-id>
npx cockpit-orchestrator run issues <run-id>
npx cockpit-orchestrator run workspace-operations <run-id>
npx cockpit-orchestrator run workspace-log <operation-id> [--offset 0] [--limit-bytes 16384] [--text]
npx cockpit-orchestrator run watchdog-decision <run-id> --decision continue [--reason "..."]
```

## Routine Commands

`cockpit-orchestrator routines disable-all` remains the local maintenance command. The singular `routine` group maps to the REST API.

```sh
npx cockpit-orchestrator routine list --company-id <company-id> [--project-id <project-id>]
npx cockpit-orchestrator routine create --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator routine get <routine-id>
npx cockpit-orchestrator routine update <routine-id> --payload-json '{...}'
npx cockpit-orchestrator routine revisions <routine-id>
npx cockpit-orchestrator routine revision:restore <routine-id> <revision-id>
npx cockpit-orchestrator routine runs <routine-id> [--limit 50]
npx cockpit-orchestrator routine run <routine-id> [--payload-json '{...}']
npx cockpit-orchestrator routine trigger:create <routine-id> --payload-json '{...}'
npx cockpit-orchestrator routine trigger:update <trigger-id> --payload-json '{...}'
npx cockpit-orchestrator routine trigger:delete <trigger-id>
npx cockpit-orchestrator routine trigger:rotate-secret <trigger-id>
npx cockpit-orchestrator routine trigger:fire <public-id> [--payload-json '{...}']
```

## Prompt Handoff

Prompt handoff creates Orchestrator work. It does not create a chat session.

```sh
npx cockpit-orchestrator agent-prompt <agent-name-or-id> <agent-api-key> "Prompt here"
npx cockpit-orchestrator agent prompt --agent <agent-name-or-id> --api-key-env ORCHESTRATOR_API_KEY "Prompt here"
npx cockpit-orchestrator agent prompt --profile my-agent "Prompt here"
npx cockpit-orchestrator board prompt --company-id <company-id> --agent <agent-name-or-id> "Prompt here"
```

By default the command creates a `todo` issue assigned to the target agent and wakes the agent. Use `--issue <issue-id>` to add a comment to existing work, and `--no-wake` to skip the wakeup.

## Skills Commands

`cockpit-orchestrator skills` covers three distinct operations:

1. **Company install** — adds or updates a row in `company_skills` for the
   whole company. This is what `skills install`, `skills import`, `skills create`,
   and `skills scan-projects` do.
2. **Agent attach** — merges an agent's *desired* company skill set with an
   explicit `add`, `remove`, or `replace` mode (`skills agent sync`/`clear`).
   This is a desired-state operation on the agent's adapter config; it does not
   change the company library.
3. **Adapter runtime sync** — the adapter reconciles the desired skill set
   with files on disk and reports an `AgentSkillSnapshot` (`skills agent list`).
   `skills agent sync` triggers this automatically after updating desired state.

Required Orchestrator runtime skills (heartbeat, etc.) remain server-enforced and
are added on top of whatever the desired set names.

Company skill mutations (`skills install`, `skills import`, `skills create`, and
`skills scan-projects`) are open to same-company actors by default. Missing
`skills:create` grants and `canCreateSkills` settings do not deny these commands;
only an explicit company skill policy restriction does. Core safety and company
boundary checks still apply, and `agents:create` remains required when a command
also creates agents.

### Catalog (app-shipped skills)

The Orchestrator app ships a curated catalog under `@cockpit-orchestrator/skills-catalog`.
Browse and inspect commands never mutate company state; `install` adds a catalog
skill to the company library.

```sh
npx cockpit-orchestrator skills browse [--kind bundled|optional] [--category <slug>] [--query <text>]
npx cockpit-orchestrator skills search "<text>" [--kind bundled|optional] [--category <slug>]
npx cockpit-orchestrator skills inspect <catalog-id-or-key-or-slug>
npx cockpit-orchestrator skills install <catalog-id-or-key-or-slug> [--as <slug>] [--force] --company-id <company-id>
```

Catalog semantics:

- **Bundled** skills live in `packages/skills-catalog/catalog/bundled/<category>/<slug>`
  and are recommended defaults for most companies. They use canonical key
  `cockpit-orchestrator/bundled/<category>/<slug>`.
- **Optional** skills live in `packages/skills-catalog/catalog/optional/<category>/<slug>`
  and are role-specific or domain-specific (browser, AWS ops, etc.). Same key
  shape with `optional` in place of `bundled`.
- `skills install` materializes the catalog files into a company-managed skill
  directory and records provenance (`catalogId`, `catalogKey`, `packageVersion`,
  `originHash`, …) so future updates and audit decisions stay consistent.
- `--as <slug>` overrides the company skill slug. `--force` may replace a
  same-key catalog-managed skill but never bypasses hard validation or hard-stop
  audit findings.

Examples:

```sh
npx cockpit-orchestrator skills browse --kind bundled --company-id <company-id>
npx cockpit-orchestrator skills search "pull request" --kind bundled
npx cockpit-orchestrator skills inspect github-pr-workflow
npx cockpit-orchestrator skills install github-pr-workflow --company-id <company-id>
npx cockpit-orchestrator skills install cockpit-orchestrator:optional:browser:agent-browser --company-id <company-id>
```

External GitHub, skills.sh, local-path, and URL sources still go through
`skills import`; catalog commands are for the app-shipped catalog only.

### Organization library

```sh
npx cockpit-orchestrator skills list --company-id <company-id>
npx cockpit-orchestrator skills show <skill-id-or-key-or-slug> --company-id <company-id>
npx cockpit-orchestrator skills file <skill-id-or-key-or-slug> [--path SKILL.md] --company-id <company-id>
npx cockpit-orchestrator skills import <source> --company-id <company-id>
npx cockpit-orchestrator skills create --name "Review PRs" [--slug review-prs] [--description "..."] [--body-file SKILL.md] --company-id <company-id>
npx cockpit-orchestrator skills scan-projects [--project-id <id>...] [--workspace-id <id>...] --company-id <company-id>
npx cockpit-orchestrator skills check [skill-id-or-key-or-slug] --company-id <company-id>
npx cockpit-orchestrator skills update <skill-id-or-key-or-slug> [--force] --company-id <company-id>
npx cockpit-orchestrator skills update --all [--force] --company-id <company-id>
npx cockpit-orchestrator skills audit [skill-id-or-key-or-slug] --company-id <company-id>
npx cockpit-orchestrator skills reset <skill-id-or-key-or-slug> [--yes] [--force] --company-id <company-id>
npx cockpit-orchestrator skills remove <skill-id-or-key-or-slug> --yes --company-id <company-id>
```

`skills import <source>` accepts a skills.sh URL, the equivalent
`<owner>/<repo>/<skill>` shorthand, a GitHub URL, a local path, or an
`npx skills add …` command. See `references/company-skills.md` in the agent
skill bundle for the source-type table.

`skills check`, `skills update`, `skills audit`, and `skills reset` are the
maintenance loop for catalog-installed skills:

- `check` reports whether each skill's installed bytes match its pinned origin
  (`hasUpdate`, `installedHash`, `originHash`, `updateHoldReason`,
  `auditVerdict`).
- `update` installs the pinned update through the existing install-update API.
  `--all` checks every company skill and updates only those with
  `hasUpdate=true`. `--force` discards local-modification or soft-audit holds;
  hard-stop audit findings still block the update.
- `audit` re-scans installed bytes and reports findings without executing
  anything.
- `reset` reinstalls a catalog-managed skill from its pinned origin, discarding
  local edits. Prompts in a TTY; requires `--yes` for non-interactive use.

### Agent attach

```sh
npx cockpit-orchestrator skills agent list <agent-id-or-shortname> --company-id <company-id>
npx cockpit-orchestrator skills agent sync <agent-id-or-shortname> --skill <skill-id-or-key-or-slug> [--skill <skill-id-or-key-or-slug>...] --mode <add|remove|replace> --company-id <company-id>
npx cockpit-orchestrator skills agent clear <agent-id-or-shortname> --yes --company-id <company-id>
```

`skills agent sync` requires a merge mode and returns the resulting adapter
`AgentSkillSnapshot`. `add` preserves all unnamed assignments, `remove` deletes
only named assignments, and `replace` destructively overwrites the complete
non-required desired skill set.
`skills agent clear` sends an empty desired list. Required Orchestrator skills are
still enforced by the server in both cases.

### Notes

- Skill references accept company skill `id`, canonical `key`, or unique
  `slug`; catalog references accept catalog `id`, `key`, or unique `slug`.
- `skills file` prints raw file content in human mode so it can be piped.
- `skills create --body-file -` reads the skill markdown body from stdin.
- `skills remove`, `skills reset`, and `skills agent clear` prompt in a TTY and
  require `--yes` in non-interactive use.
- `--json` prints the raw API result for each command.

## Teams Commands

`cockpit-orchestrator teams` works with the app-shipped team catalog in
`@cockpit-orchestrator/teams-catalog`. Browse, search, inspect, and file reads do not
change company state. `preview` runs the company import planner, and `install`
imports the catalog team into an existing company.

```sh
npx cockpit-orchestrator teams browse [--kind bundled|optional] [--category <slug>] [--query <text>]
npx cockpit-orchestrator teams search "<text>" [--kind bundled|optional] [--category <slug>]
npx cockpit-orchestrator teams inspect <catalog-id-or-key-or-slug> [--file TEAM.md]
npx cockpit-orchestrator teams preview <catalog-id-or-key-or-slug> --company-id <company-id>
npx cockpit-orchestrator teams install <catalog-id-or-key-or-slug> --company-id <company-id>
```

Preview/install options:

- Under agent authentication, use `cockpit-orchestrator company list --json`,
  `cockpit-orchestrator company current --json`, or `ORCHESTRATOR_COMPANY_ID` to select the
  target company. `company list` falls back to the scoped current company when
  board-wide listing is forbidden. `teams install` creates agents and therefore
  requires board authentication, an `agents:create` grant, or an agent with the
  `canCreateAgents` permission (enabled by default for newly created
  standard-trust agents; low-trust agents and pre-existing agents without an
  explicit value stay disabled).
- `--request-approval-on-forbidden` turns a 403 install denial into a linked
  board approval request instead of a raw failed command; use
  `--approval-issue-id <id>` to attach it to a specific issue. During Orchestrator
  task runs with `ORCHESTRATOR_TASK_ID` set, this fallback is automatic so
  agent-run walkthroughs leave a pending approval path instead of a raw 403.
- `--target-manager-agent-id <id>` or `--target-manager-slug <slug>` reparents
  catalog root agents under an existing manager.
- `--agent <slug>` and `--selected-file <path>` narrow the import.
- `--collision-strategy rename|skip|replace` controls name/key collisions.
- `--allow-external-sources`, `--allow-unpinned-optional-sources`, and
  `--allow-local-path-sources` explicitly opt into higher-trust source policy.
  Local-path sources are development-only and stay blocked unless that flag is
  passed.

## Secrets Commands

```sh
npx cockpit-orchestrator secrets list --company-id <company-id>
npx cockpit-orchestrator secrets declarations --company-id <company-id> [--include agents,projects] [--kind secret]
npx cockpit-orchestrator secrets create --company-id <company-id> --name anthropic-api-key --value-env ANTHROPIC_API_KEY
npx cockpit-orchestrator secrets link --company-id <company-id> --name prod-stripe-key --provider aws_secrets_manager --external-ref <provider-ref>
npx cockpit-orchestrator secrets doctor --company-id <company-id>
npx cockpit-orchestrator secrets provider-configs --company-id <company-id>
npx cockpit-orchestrator secrets provider-config:create --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator secrets provider-config:discovery-preview --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator secrets provider-config:get <config-id>
npx cockpit-orchestrator secrets provider-config:update <config-id> --payload-json '{...}'
npx cockpit-orchestrator secrets provider-config:default <config-id>
npx cockpit-orchestrator secrets provider-config:health <config-id>
npx cockpit-orchestrator secrets provider-config:delete <config-id>
npx cockpit-orchestrator secrets remote-import:preview --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator secrets remote-import --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator secrets migrate-inline-env --company-id <company-id> [--apply]
```

Secret listing and declarations never print secret values. `create` accepts
`--value-env` so shell history does not capture the value. `link` records
provider-owned references without copying the secret value into Orchestrator.
For AWS-backed secrets, `secrets doctor` reports missing non-secret provider
env and the expected AWS SDK runtime credential source; do not store AWS
bootstrap credentials in Orchestrator secrets.

Per-company provider vaults (multiple vault instances per provider, default
vault selection, coming-soon GCP/Vault) can be configured from the board UI under
`Organization Settings → Secrets → Provider vaults` or through the provider-config CLI
commands above. See the
[secrets deploy guide](../docs/deploy/secrets.md#provider-vaults) and
[API reference](../docs/api/secrets.md#provider-vaults) for the contract.

## Approval Commands

```sh
npx cockpit-orchestrator approval list --company-id <company-id> [--status pending]
npx cockpit-orchestrator approval get <approval-id>
npx cockpit-orchestrator approval create --company-id <company-id> --type hire_agent --payload '{"name":"..."}' [--issue-ids <id1,id2>]
npx cockpit-orchestrator approval approve <approval-id> [--decision-note "..."]
npx cockpit-orchestrator approval reject <approval-id> [--decision-note "..."]
npx cockpit-orchestrator approval request-revision <approval-id> [--decision-note "..."]
npx cockpit-orchestrator approval resubmit <approval-id> [--payload '{"...":"..."}']
npx cockpit-orchestrator approval comment <approval-id> --body "..."
```

## Activity Commands

```sh
npx cockpit-orchestrator activity list --company-id <company-id> [--agent-id <agent-id>] [--entity-type issue] [--entity-id <id>]
npx cockpit-orchestrator activity create --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator activity issue <issue-id>
```

## Dashboard Commands

```sh
npx cockpit-orchestrator dashboard get --company-id <company-id>
```

## Org And Agent Config Commands

```sh
npx cockpit-orchestrator whoami
npx cockpit-orchestrator openapi
npx cockpit-orchestrator org get --company-id <company-id>
npx cockpit-orchestrator org svg --company-id <company-id> [--out org.svg]
npx cockpit-orchestrator org png --company-id <company-id> [--out org.png]
npx cockpit-orchestrator agent-config list --company-id <company-id>
```

## Access, Profile, And Instance Commands

```sh
npx cockpit-orchestrator profile session
npx cockpit-orchestrator profile get
npx cockpit-orchestrator profile update --payload-json '{...}'
npx cockpit-orchestrator profile company-user <user-slug> --company-id <company-id>
npx cockpit-orchestrator invite list --company-id <company-id>
npx cockpit-orchestrator invite create --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator invite revoke <invite-id>
npx cockpit-orchestrator invite show <token>
npx cockpit-orchestrator invite accept <token> [--payload-json '{...}']
npx cockpit-orchestrator invite onboarding:text <token>
npx cockpit-orchestrator join list --company-id <company-id> [--status pending_approval]
npx cockpit-orchestrator join approve <request-id> --company-id <company-id>
npx cockpit-orchestrator join reject <request-id> --company-id <company-id>
npx cockpit-orchestrator join claim-key <request-id> --claim-secret <secret>
npx cockpit-orchestrator member list --company-id <company-id>
npx cockpit-orchestrator member update <member-id> --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator member role-and-grants <member-id> --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator member permissions <member-id> --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator member archive <member-id> --company-id <company-id> [--payload-json '{...}']
npx cockpit-orchestrator admin user list [--query <text>]
npx cockpit-orchestrator admin user promote <user-id>
npx cockpit-orchestrator admin user demote <user-id>
npx cockpit-orchestrator admin user company-access <user-id>
npx cockpit-orchestrator admin user company-access:update <user-id> --payload-json '{...}'
```

CLI auth challenge endpoints are also exposed for tooling that needs the raw challenge lifecycle:

```sh
npx cockpit-orchestrator auth challenge create --payload-json '{...}'
ORCHESTRATOR_CHALLENGE_SECRET=<challenge-secret> npx cockpit-orchestrator auth challenge get <challenge-id> --token-env ORCHESTRATOR_CHALLENGE_SECRET
ORCHESTRATOR_CHALLENGE_SECRET=<challenge-secret> npx cockpit-orchestrator auth challenge approve <challenge-id> --token-env ORCHESTRATOR_CHALLENGE_SECRET
ORCHESTRATOR_CHALLENGE_SECRET=<challenge-secret> npx cockpit-orchestrator auth challenge cancel <challenge-id> --token-env ORCHESTRATOR_CHALLENGE_SECRET
npx cockpit-orchestrator auth revoke-current
```

`--token <challenge-secret>` is still supported for compatibility, but `--token-env` avoids putting challenge secrets in shell history or process arguments.

Use the challenge UUID returned by `auth challenge create` for get, approve, and
cancel. With the required secret and approval authentication present, malformed
IDs return HTTP 400 before database access. A status request without a secret
returns HTTP 404. Unknown challenges or incorrect challenge secrets still return
HTTP 404. Approval requires board authentication, checked before ID validation.

## Instance Settings Commands

```sh
npx cockpit-orchestrator instance scheduler-heartbeats
npx cockpit-orchestrator instance settings:general
npx cockpit-orchestrator instance settings:general:update --payload-json '{...}'
npx cockpit-orchestrator instance settings:experimental
npx cockpit-orchestrator instance settings:experimental:update --payload-json '{...}'
npx cockpit-orchestrator instance database-backup
```

Experimental features are opt-in and are provided without compatibility guarantees. They may break, change, or be removed at any time. Use them at your own risk.

```sh
npx cockpit-orchestrator sidebar preferences
npx cockpit-orchestrator sidebar preferences:update --payload-json '{...}'
npx cockpit-orchestrator sidebar project-preferences --company-id <company-id>
npx cockpit-orchestrator sidebar project-preferences:update --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator sidebar badges --company-id <company-id>
npx cockpit-orchestrator inbox dismissals --company-id <company-id>
npx cockpit-orchestrator inbox dismiss --company-id <company-id> --payload-json '{"itemKey":"run:<run-id>"}'
npx cockpit-orchestrator board-claim show <token>
npx cockpit-orchestrator board-claim claim <token> [--payload-json '{...}']
npx cockpit-orchestrator openclaw invite-prompt --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator available-skill list
npx cockpit-orchestrator available-skill index
npx cockpit-orchestrator available-skill get <skill-name>
npx cockpit-orchestrator llm agent-configuration
npx cockpit-orchestrator llm agent-configuration:adapter <adapter-type>
npx cockpit-orchestrator llm agent-icons
```

Hermes gateway uses the generic invite/join commands above rather than
`openclaw invite-prompt`. Create an agent invite, read
`invite onboarding:text`, submit a join request with
`adapterType: "hermes_gateway"` and `agentDefaultsPayload.apiBaseUrl` /
`agentDefaultsPayload.apiKey`, then approve and claim the key with the `join`
commands. See [HERMES_GATEWAY_ONBOARDING.md](./HERMES_GATEWAY_ONBOARDING.md).

## Adapter, Asset, And Skill Commands

```sh
npx cockpit-orchestrator adapter list
npx cockpit-orchestrator adapter install --payload-json '{"packageName":"@scope/adapter","version":"1.2.3"}'
npx cockpit-orchestrator adapter get <adapter-type>
npx cockpit-orchestrator adapter update <adapter-type> --payload-json '{"disabled":true}'
npx cockpit-orchestrator adapter override <adapter-type> --payload-json '{"paused":true}'
npx cockpit-orchestrator adapter reload <adapter-type>
npx cockpit-orchestrator adapter reinstall <adapter-type>
npx cockpit-orchestrator adapter delete <adapter-type>
npx cockpit-orchestrator adapter config-schema <adapter-type>
npx cockpit-orchestrator adapter ui-parser <adapter-type>
npx cockpit-orchestrator adapter models <adapter-type> --company-id <company-id> [--refresh] [--environment-id <id>]
npx cockpit-orchestrator adapter detect-model <adapter-type> --company-id <company-id>
npx cockpit-orchestrator adapter test-environment <adapter-type> --company-id <company-id> --payload-json '{...}'
```

```sh
npx cockpit-orchestrator asset image:upload --company-id <company-id> --file ./image.png [--namespace docs] [--alt "..."]
npx cockpit-orchestrator asset logo:upload --company-id <company-id> --file ./logo.svg
npx cockpit-orchestrator asset content <asset-id> --out ./asset.bin
```

```sh
npx cockpit-orchestrator skill list --company-id <company-id>
npx cockpit-orchestrator skill get <skill-id> --company-id <company-id>
npx cockpit-orchestrator skill file <skill-id> --company-id <company-id> [--path SKILL.md]
npx cockpit-orchestrator skill create --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator skill file:update <skill-id> --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator skill import --company-id <company-id> --payload-json '{"source":"github:owner/repo/path"}'
npx cockpit-orchestrator skill scan-projects --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator skill update-status <skill-id> --company-id <company-id>
npx cockpit-orchestrator skill install-update <skill-id> --company-id <company-id>
npx cockpit-orchestrator skill delete <skill-id> --company-id <company-id>
```

## Cost, Finance, And Budget Commands

```sh
npx cockpit-orchestrator cost summary --company-id <company-id>
npx cockpit-orchestrator cost by-agent --company-id <company-id>
npx cockpit-orchestrator cost by-agent-model --company-id <company-id>
npx cockpit-orchestrator cost by-provider --company-id <company-id>
npx cockpit-orchestrator cost by-biller --company-id <company-id>
npx cockpit-orchestrator cost by-project --company-id <company-id>
npx cockpit-orchestrator cost window-spend --company-id <company-id>
npx cockpit-orchestrator cost quota-windows --company-id <company-id>
npx cockpit-orchestrator cost issue <issue-id>
npx cockpit-orchestrator cost event:create --company-id <company-id> --payload-json '{...}'
```

```sh
npx cockpit-orchestrator finance event:create --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator finance events --company-id <company-id>
npx cockpit-orchestrator finance summary --company-id <company-id>
npx cockpit-orchestrator finance by-biller --company-id <company-id>
npx cockpit-orchestrator finance by-kind --company-id <company-id>
npx cockpit-orchestrator budget overview --company-id <company-id>
npx cockpit-orchestrator budget policy:upsert --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator budget company:update --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator budget agent:update <agent-id> --payload-json '{...}'
npx cockpit-orchestrator budget incident:resolve <incident-id> --company-id <company-id> [--payload-json '{...}']
```

## Workspace And Environment Commands

```sh
npx cockpit-orchestrator workspace list --company-id <company-id>
npx cockpit-orchestrator workspace get <execution-workspace-id>
npx cockpit-orchestrator workspace close-readiness <execution-workspace-id>
npx cockpit-orchestrator workspace operations <execution-workspace-id>
npx cockpit-orchestrator workspace update <execution-workspace-id> --payload-json '{...}'
npx cockpit-orchestrator workspace runtime-service <execution-workspace-id> start --payload-json '{...}'
npx cockpit-orchestrator workspace runtime-command <execution-workspace-id> run --payload-json '{...}'
```

```sh
npx cockpit-orchestrator environment list --company-id <company-id>
npx cockpit-orchestrator environment capabilities --company-id <company-id>
npx cockpit-orchestrator environment create --company-id <company-id> --payload-json '{...}'
npx cockpit-orchestrator environment get <environment-id>
npx cockpit-orchestrator environment leases <environment-id>
npx cockpit-orchestrator environment lease <lease-id>
npx cockpit-orchestrator environment update <environment-id> --payload-json '{...}'
npx cockpit-orchestrator environment delete <environment-id>
npx cockpit-orchestrator environment probe <environment-id>
npx cockpit-orchestrator environment probe-config --company-id <company-id> --payload-json '{...}'
```

```sh
npx cockpit-orchestrator project-workspace list <project-id>
npx cockpit-orchestrator project-workspace create <project-id> --payload-json '{...}'
npx cockpit-orchestrator project-workspace update <project-id> <workspace-id> --payload-json '{...}'
npx cockpit-orchestrator project-workspace delete <project-id> <workspace-id>
npx cockpit-orchestrator project-workspace runtime-service <project-id> <workspace-id> restart --payload-json '{...}'
npx cockpit-orchestrator project-workspace runtime-command <project-id> <workspace-id> run --payload-json '{...}'
```

## Plugin Commands

Existing plugin lifecycle commands remain available: `plugin init`, `list`, `install`, `uninstall`, `enable`, `disable`, `inspect`, and `examples`.

```sh
npx cockpit-orchestrator plugin ui-contributions
npx cockpit-orchestrator plugin tools
npx cockpit-orchestrator plugin tool:execute --payload-json '{...}'
npx cockpit-orchestrator plugin health <plugin-id>
npx cockpit-orchestrator plugin logs <plugin-id>
npx cockpit-orchestrator plugin upgrade <plugin-id>
npx cockpit-orchestrator plugin config <plugin-id> --company-id <company-id>
npx cockpit-orchestrator plugin config:set <plugin-id> --company-id <company-id> --payload-json '{"configJson":{...}}'
npx cockpit-orchestrator plugin config:test <plugin-id> --company-id <company-id> --payload-json '{"configJson":{...}}'
npx cockpit-orchestrator plugin jobs <plugin-id>
npx cockpit-orchestrator plugin job:runs <plugin-id> <job-id>
npx cockpit-orchestrator plugin job:trigger <plugin-id> <job-id> [--payload-json '{...}']
npx cockpit-orchestrator plugin webhook <plugin-id> <endpoint-key> [--payload-json '{...}']
npx cockpit-orchestrator plugin dashboard <plugin-id>
npx cockpit-orchestrator plugin bridge:data <plugin-id> --payload-json '{...}'
npx cockpit-orchestrator plugin bridge:action <plugin-id> --payload-json '{...}'
npx cockpit-orchestrator plugin bridge:stream <plugin-id> <channel> [--duration-ms 10000]
npx cockpit-orchestrator plugin data <plugin-id> <key> --payload-json '{...}'
npx cockpit-orchestrator plugin action <plugin-id> <key> --payload-json '{...}'
npx cockpit-orchestrator plugin local-folders <plugin-id> --company-id <company-id>
npx cockpit-orchestrator plugin local-folder:status <plugin-id> <folder-key> --company-id <company-id>
npx cockpit-orchestrator plugin local-folder:validate <plugin-id> <folder-key> --company-id <company-id> [--payload-json '{...}']
npx cockpit-orchestrator plugin local-folder:set <plugin-id> <folder-key> --company-id <company-id> --payload-json '{...}'
```

Feedback traces can be fetched directly by ID when automating export workflows:

```sh
npx cockpit-orchestrator feedback trace <trace-id>
npx cockpit-orchestrator feedback bundle <trace-id>
```

## Heartbeat Command

`heartbeat run` now also supports context/api-key options and uses the shared client stack:

```sh
npx cockpit-orchestrator heartbeat run --agent-id <agent-id> [--api-base http://localhost:3100] [--api-key <token>]
```

## Local Storage Defaults

Local Orchestrator data lives under the selected instance root. `ORCHESTRATOR_HOME` chooses the home directory and `ORCHESTRATOR_INSTANCE_ID` chooses the instance.

```text
~/.orchestrator/                                     # ORCHESTRATOR_HOME
└── instances/
    └── default/                                  # instance root (ORCHESTRATOR_INSTANCE_ID)
        ├── config.json                           # runtime config
        ├── .env                                  # instance env file
        ├── db/                                   # embedded PostgreSQL data
        ├── data/
        │   ├── storage/                          # local_disk uploads
        │   └── backups/                          # automatic DB backups
        ├── logs/
        ├── secrets/
        │   └── master.key                        # local_encrypted master key
        ├── workspaces/                           # default agent workspaces
        ├── projects/                             # project execution workspaces
        ├── companies/                            # per-company adapter homes (e.g. codex-home)
        └── codex-home/                           # per-instance codex home (when not company-scoped)
```

Default paths for the canonical install:

- config: `~/.orchestrator/instances/default/config.json`
- embedded db: `~/.orchestrator/instances/default/db`
- logs: `~/.orchestrator/instances/default/logs`
- storage: `~/.orchestrator/instances/default/data/storage`
- secrets key: `~/.orchestrator/instances/default/secrets/master.key`

Override base home or instance with env vars:

```sh
ORCHESTRATOR_HOME=/custom/home ORCHESTRATOR_INSTANCE_ID=dev cockpit-orchestrator run
```

## Storage Configuration

Configure storage provider and settings:

```sh
pnpm cockpit-orchestrator configure --section storage
```

Supported providers:

- `local_disk` (default; local single-user installs)
- `s3` (S3-compatible object storage)

When a challenge poll receives HTTP 429, the CLI waits for `Retry-After` and
continues the same challenge. A missing or invalid value uses the normal poll
interval. The wait never extends the original challenge deadline and never
creates another challenge or key. This allows concurrent logins on a shared IP
to complete after the process-local limit clears.

Revocation records use the current key owner and trusted original creation or
approved-challenge company context. Removing a company membership does not
remove that audit history. Revocation and its audit records commit together;
an audit failure leaves the key unchanged so the operation can be retried.
Historical creation rows with a NULL responsible user do not provide trusted
revocation context. The original approved challenge or current authorized
company context can still provide that destination. Client-supplied activity
rows cannot establish key ownership or a revocation audit destination.
