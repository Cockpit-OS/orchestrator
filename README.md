# Cockpit Orchestrator

Cockpit Orchestrator supplies the backend, CLI, and native runner bundled with
Cockpit. Cockpit provides the application UI.

Build backend release packages from the checked-out revision using Node.js 24, the
pinned pnpm version, and the Rust toolchain in `packages/orchestrator-runner`:

```sh
corepack enable pnpm
pnpm install --frozen-lockfile
node scripts/build-cockpit-runtime.mjs --output /absolute/path/to/packages
```

Cockpit's release workflow supplies verified runners for all supported macOS
and Linux architectures. See [provenance](PROVENANCE.md) and the [MIT
license](LICENSE) for upstream attribution.
