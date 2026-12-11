# Orchestrator Eval Kernel

`@cockpit-orchestrator/eval-kernel` is the workspace-private, provider-neutral
matrix orchestrator for evals. It contains no Orchestrator scenario
corpus, provider configuration, product fixture, scorer, or report template.

Consumers pass scenario and candidate values plus execution and scoring
callbacks. Candidate `preflight` hooks should call the runner package's
`assertOrchestratorRunnerCompatibility` before any provider work starts. This keeps
catalog, protocol, runner-client, control-plane-adapter, testkit, corpus, and
provider-operation incompatibilities explicit.

Orchestrator may consume this package only as a development dependency for CI
or parity tests. `@cockpit-orchestrator/orchestrator-runner` has no runtime dependency on it.
