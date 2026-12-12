# Plugin Authoring Smoke Example

An Orchestrator plugin

## Development

```bash
pnpm install
pnpm dev            # watch builds
pnpm dev:ui         # local dev server with hot-reload events
pnpm test
```

## Install Into Orchestrator

```bash
npx cockpit-orchestrator plugin install ./
```

## Build Options

- `pnpm build` uses esbuild presets from `@cockpit-orchestrator/plugin-sdk/bundlers`.
- `pnpm build:rollup` uses rollup presets from the same SDK.
