import assert from "node:assert/strict";
import test from "node:test";

import {
  buildReleasePackagePlan,
  checkConfiguration,
  findUnpublishableWorkspaceEdges,
  getReleasePackages,
} from "./release-package-map.mjs";

function pkg(name, { publishFromCi, ...deps } = {}) {
  return { name, dir: name, publishFromCi, pkg: { name, ...deps } };
}

test("release package manifest covers all public packages with explicit CI enrollment", () => {
  const packages = buildReleasePackagePlan();
  assert.ok(packages.length > 0);
  assert.ok(packages.every((pkg) => pkg.dir !== "ui"));
  assert.ok(packages.every((pkg) => typeof pkg.publishFromCi === "boolean"));
});

test("release package list only contains CI-enrolled packages", () => {
  const enabledPackages = getReleasePackages();
  assert.ok(enabledPackages.length > 0);
  assert.ok(enabledPackages.every((pkg) => pkg.publishFromCi === true));
});

test("release package list publishes the installable channel entrypoint last", () => {
  const enabledPackages = getReleasePackages();

  assert.equal(enabledPackages.at(-1)?.name, "cockpit-orchestrator");
  assert.ok(enabledPackages.slice(0, -1).some((pkg) => pkg.name === "@cockpit-orchestrator/server"));
});

test("release package list keeps runtime workspace dependencies ahead of consumers", () => {
  const enabledPackages = getReleasePackages();
  const publishIndexByName = new Map(enabledPackages.map((pkg, index) => [pkg.name, index]));

  for (const pkg of enabledPackages) {
    for (const section of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      for (const [dependencyName, spec] of Object.entries(pkg.pkg[section] ?? {})) {
        if (typeof spec !== "string" || !spec.startsWith("workspace:")) continue;
        const dependencyIndex = publishIndexByName.get(dependencyName);
        if (dependencyIndex === undefined) continue;

        assert.ok(
          dependencyIndex < publishIndexByName.get(pkg.name),
          `${dependencyName} must publish before ${pkg.name}`,
        );
      }
    }
  }
});

test("Hermes release surface publishes the unified built-in package and keeps gateway as a shim", () => {
  const packages = buildReleasePackagePlan();
  const hermes = packages.find((pkg) => pkg.name === "@cockpit-orchestrator/hermes-orchestrator-adapter");
  const gatewayShim = packages.find((pkg) => pkg.name === "@cockpit-orchestrator/adapter-hermes-gateway");

  assert.equal(hermes?.dir, "packages/adapters/hermes");
  assert.equal(hermes?.publishFromCi, true);
  assert.equal(gatewayShim?.dir, "packages/adapters/hermes-gateway");
  assert.equal(gatewayShim?.publishFromCi, false);
});

test("release package configuration validates successfully", () => {
  assert.doesNotThrow(() => checkConfiguration());
});

test("guard flags a publishFromCi:true package depending on a publishFromCi:false package", () => {
  const problems = findUnpublishableWorkspaceEdges([
    pkg("@cockpit-orchestrator/server", {
      publishFromCi: true,
      dependencies: { "@cockpit-orchestrator/skills-catalog": "workspace:*" },
    }),
    pkg("@cockpit-orchestrator/skills-catalog", { publishFromCi: false }),
  ]);

  assert.equal(problems.length, 1);
  assert.match(problems[0], /@cockpit-orchestrator\/server/);
  assert.match(problems[0], /@cockpit-orchestrator\/skills-catalog/);
});

test("guard inspects optional and peer dependency sections too", () => {
  const problems = findUnpublishableWorkspaceEdges([
    pkg("@cockpit-orchestrator/server", {
      publishFromCi: true,
      optionalDependencies: { "@cockpit-orchestrator/opt": "workspace:^" },
      peerDependencies: { "@cockpit-orchestrator/peer": "workspace:*" },
    }),
    pkg("@cockpit-orchestrator/opt", { publishFromCi: false }),
    pkg("@cockpit-orchestrator/peer", { publishFromCi: false }),
  ]);

  assert.equal(problems.length, 2);
});

test("guard treats a workspace dep on an unknown @cockpit-orchestrator package as unpublishable", () => {
  const problems = findUnpublishableWorkspaceEdges([
    pkg("@cockpit-orchestrator/server", {
      publishFromCi: true,
      dependencies: { "@cockpit-orchestrator/private-internal": "workspace:*" },
    }),
  ]);

  assert.equal(problems.length, 1);
});

test("guard allows true->true workspace edges", () => {
  const problems = findUnpublishableWorkspaceEdges([
    pkg("@cockpit-orchestrator/server", {
      publishFromCi: true,
      dependencies: { "@cockpit-orchestrator/shared": "workspace:*" },
    }),
    pkg("@cockpit-orchestrator/shared", { publishFromCi: true }),
  ]);

  assert.deepEqual(problems, []);
});

test("guard ignores non-workspace specs, non-internal deps, and edges from off-train packages", () => {
  const problems = findUnpublishableWorkspaceEdges([
    pkg("@cockpit-orchestrator/server", {
      publishFromCi: true,
      dependencies: {
        "@cockpit-orchestrator/pinned": "0.3.1",
        zod: "^3.0.0",
      },
    }),
    pkg("@cockpit-orchestrator/pinned", { publishFromCi: false }),
    pkg("@cockpit-orchestrator/offtrain", {
      publishFromCi: false,
      dependencies: { "@cockpit-orchestrator/also-off": "workspace:*" },
    }),
    pkg("@cockpit-orchestrator/also-off", { publishFromCi: false }),
  ]);

  assert.deepEqual(problems, []);
});

test("the live release manifest has no unpublishable workspace edges", () => {
  assert.deepEqual(findUnpublishableWorkspaceEdges(buildReleasePackagePlan()), []);
});
