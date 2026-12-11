#!/bin/bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PC_INSTALL_DRIVER="${PC_INSTALL_DRIVER:-source}"

PC_TEST_ROOT="$(mktemp -d "${TMPDIR:-/tmp}/orchestrator-clean-install.XXXXXX")"
PC_HOME="$PC_TEST_ROOT/home"
PC_CACHE="$PC_TEST_ROOT/npm-cache"
mkdir -p "$PC_HOME" "$PC_CACHE"
trap 'rm -rf "$PC_TEST_ROOT"' EXIT

export HOME="$PC_HOME"
export ORCHESTRATOR_HOME="$PC_HOME/.orchestrator"
export npm_config_cache="$PC_CACHE"
export npm_config_userconfig="$PC_HOME/.npmrc"
export PATH="$PC_HOME/.local/bin:$PATH"

if [ "$PC_INSTALL_DRIVER" = "published" ]; then
  (cd "$PC_TEST_ROOT" && npx --yes --registry https://registry.npmjs.org cockpit-orchestrator install)
else
  (cd "$REPO_ROOT" && pnpm cockpit-orchestrator install --yes)
fi

test -x "$PC_HOME/.local/bin/cockpit-orchestrator"
test -L "$ORCHESTRATOR_HOME/cli/current"
test -f "$ORCHESTRATOR_HOME/cli/install.json"
cockpit-orchestrator --version

mkdir -p "$ORCHESTRATOR_HOME/instances/default"
touch "$ORCHESTRATOR_HOME/instances/default/user-data-marker"
(cd "$REPO_ROOT" && pnpm cockpit-orchestrator uninstall)

test ! -e "$ORCHESTRATOR_HOME/cli"
test ! -e "$PC_HOME/.local/bin/cockpit-orchestrator"
test -f "$ORCHESTRATOR_HOME/instances/default/user-data-marker"
