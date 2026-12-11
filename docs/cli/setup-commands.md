---
title: Setup Commands
summary: Onboard, run, doctor, and configure
---

Instance setup and diagnostics commands.

## `cockpit-orchestrator run`

One-command bootstrap and start:

```sh
pnpm cockpit-orchestrator run
```

Does:

1. Auto-onboards if config is missing
2. Runs `cockpit-orchestrator doctor` with repair enabled
3. Starts the server when checks pass

Choose a specific instance:

```sh
npx cockpit-orchestrator run --instance dev
```

## `cockpit-orchestrator onboard`

Interactive first-time setup:

```sh
pnpm cockpit-orchestrator onboard
```

If Orchestrator is already configured, rerunning `onboard` keeps the existing config in place. Use `cockpit-orchestrator configure` to change settings on an existing install.

First prompt:

1. `Quickstart` (recommended): local defaults (embedded database, no LLM provider, local disk storage, default secrets)
2. `Advanced setup`: full interactive configuration

Start immediately after onboarding:

```sh
pnpm cockpit-orchestrator onboard --run
```

Quickstart defaults + immediate start:

```sh
pnpm cockpit-orchestrator onboard --yes
```

When onboarding starts Orchestrator from an interactive terminal, it opens the
onboarding page in your browser once. Non-interactive terminals stay silent.
Suppress browser opening explicitly for headless or automated runs with either
environment variable:

```sh
ORCHESTRATOR_NO_BROWSER=1 pnpm cockpit-orchestrator onboard --yes
ORCHESTRATOR_OPEN_ON_LISTEN=false pnpm cockpit-orchestrator onboard --yes
```

On an existing install, `--yes` now preserves the current config and just starts Orchestrator with that setup.

## `cockpit-orchestrator doctor`

Health checks with optional auto-repair:

```sh
pnpm cockpit-orchestrator doctor
pnpm cockpit-orchestrator doctor --repair
```

Validates:

- Server configuration
- Database connectivity
- Secrets adapter configuration, including AWS Secrets Manager non-secret env
  config when selected
- Storage configuration
- Missing key files

## `cockpit-orchestrator configure`

Update configuration sections:

```sh
pnpm cockpit-orchestrator configure --section server
pnpm cockpit-orchestrator configure --section secrets
pnpm cockpit-orchestrator configure --section storage
```

`--section secrets` updates the deployment-level provider used as the fallback
for secrets that do not target a specific company vault. Per-company provider
vaults (named instances, default vault selection, multiple vaults per provider,
coming-soon GCP/Vault) live in the board UI under
`Company Settings → Secrets → Provider vaults` and the
`/api/companies/{companyId}/secret-provider-configs` API.

## `cockpit-orchestrator env`

Show resolved environment configuration:

```sh
pnpm cockpit-orchestrator env
```

This now includes bind-oriented deployment settings such as `ORCHESTRATOR_BIND` and `ORCHESTRATOR_BIND_HOST` when configured.

## `cockpit-orchestrator allowed-hostname`

Allow a private hostname for authenticated/private mode:

```sh
npx cockpit-orchestrator allowed-hostname my-tailscale-host
```

## Local Storage Paths

| Data | Default Path |
|------|-------------|
| Config | `~/.orchestrator/instances/default/config.json` |
| Database | `~/.orchestrator/instances/default/db` |
| Logs | `~/.orchestrator/instances/default/logs` |
| Storage | `~/.orchestrator/instances/default/data/storage` |
| Secrets key | `~/.orchestrator/instances/default/secrets/master.key` |

Override with:

```sh
ORCHESTRATOR_HOME=/custom/home ORCHESTRATOR_INSTANCE_ID=dev pnpm cockpit-orchestrator run
```

Or pass `--data-dir` directly on any command:

```sh
npx cockpit-orchestrator run --data-dir ./tmp/orchestrator-dev
npx cockpit-orchestrator doctor --data-dir ./tmp/orchestrator-dev
```
