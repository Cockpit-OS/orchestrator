import { createHash } from "node:crypto";

import { ORCHESTRATOR_RUNNER_COMPATIBILITY } from "../compatibility.js";
import {
  PRP_PROTOCOL_MIN_VERSION,
  PRP_PROTOCOL_VERSION,
} from "../protocol/replay-contract.js";
import { canonicalCapabilitySemanticCatalog } from "../semantic-tools/catalog.js";

export const ORCHESTRATOR_RUNNER_BUILD_METADATA_SCHEMA =
  "orchestrator-runner/build-metadata/v1" as const;
export const ORCHESTRATOR_RUNNER_NATIVE_EXECUTION_SCHEMA =
  "orchestrator-runner/native-execution/v1" as const;
export const ORCHESTRATOR_RUNNER_EVAL_INTEGRATION_SCHEMA =
  "orchestrator-runner/evals-integration/v1" as const;
export const ORCHESTRATOR_RUNNERD_BUILD_METADATA_SCHEMA =
  "orchestrator-runner/runnerd-build-metadata/v1" as const;

export const ORCHESTRATOR_RUNNER_SEMANTIC_CATALOG_SHA256 =
  `sha256:${createHash("sha256")
    .update(canonicalCapabilitySemanticCatalog())
    .digest("hex")}` as const;

/**
 * App-owned release metadata that Evals pins beside every native attempt.
 * Contract versions are independent from package semver so consumers can give
 * a precise mismatch instead of guessing from a package version.
 */
export const ORCHESTRATOR_RUNNER_BUILD_METADATA = Object.freeze({
  schema: ORCHESTRATOR_RUNNER_BUILD_METADATA_SCHEMA,
  package: Object.freeze({
    name: ORCHESTRATOR_RUNNER_COMPATIBILITY.packageName,
    version: ORCHESTRATOR_RUNNER_COMPATIBILITY.packageVersion,
  }),
  contracts: Object.freeze({
    evalIntegration: ORCHESTRATOR_RUNNER_COMPATIBILITY.components.evalIntegration,
    nativeExecution: ORCHESTRATOR_RUNNER_COMPATIBILITY.components.nativeExecution,
    runnerdArtifact: ORCHESTRATOR_RUNNER_COMPATIBILITY.components.runnerdBinary,
    prp: PRP_PROTOCOL_VERSION,
    semanticCatalog: ORCHESTRATOR_RUNNER_COMPATIBILITY.components.catalog,
    harnessDriver: ORCHESTRATOR_RUNNER_COMPATIBILITY.components.harnessDriver,
    controlPlaneAdapter: ORCHESTRATOR_RUNNER_COMPATIBILITY.components.controlPlaneAdapter,
    testkit: ORCHESTRATOR_RUNNER_COMPATIBILITY.components.testkit,
  }),
  prp: Object.freeze({
    name: "orchestrator.runner",
    minimumVersion: PRP_PROTOCOL_MIN_VERSION,
    maximumVersion: PRP_PROTOCOL_VERSION,
  }),
  semanticCatalog: Object.freeze({
    version: ORCHESTRATOR_RUNNER_COMPATIBILITY.components.catalog,
    sha256: ORCHESTRATOR_RUNNER_SEMANTIC_CATALOG_SHA256,
  }),
  runnerd: Object.freeze({
    binaryName: "orchestrator-runnerd" as const,
    metadataSchema: ORCHESTRATOR_RUNNERD_BUILD_METADATA_SCHEMA,
    digestAlgorithm: "sha256" as const,
  }),
});

export type OrchestratorRunnerBuildMetadata = typeof ORCHESTRATOR_RUNNER_BUILD_METADATA;
