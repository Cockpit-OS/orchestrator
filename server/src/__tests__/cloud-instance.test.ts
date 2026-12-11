import { describe, expect, it } from "vitest";
import {
  getCloudStackContext,
  isCloudManagedInstance,
  isCloudStagingInstance,
  type CloudInstanceEnv,
} from "../services/cloud-instance.js";

describe("isCloudManagedInstance", () => {
  it("unifies both prior signals without weakening either restrictive floor", () => {
    const cases: CloudInstanceEnv[] = [
      {},
      { ORCHESTRATOR_CLOUD_TENANT_SERVER_TOKEN: "tenant-token" },
      { ORCHESTRATOR_MANAGED_CONFIG: "" },
      {
        ORCHESTRATOR_CLOUD_TENANT_SERVER_TOKEN: "tenant-token",
        ORCHESTRATOR_MANAGED_CONFIG: "managed-document",
      },
    ];

    for (const env of cases) {
      const priorTokenFloor = Boolean(env.ORCHESTRATOR_CLOUD_TENANT_SERVER_TOKEN?.trim());
      const priorManagedConfigFloor = env.ORCHESTRATOR_MANAGED_CONFIG !== undefined;
      const canonicalFloor = isCloudManagedInstance(env);

      expect(canonicalFloor).toBe(priorTokenFloor || priorManagedConfigFloor);
      expect(canonicalFloor || !priorTokenFloor).toBe(true);
      expect(canonicalFloor || !priorManagedConfigFloor).toBe(true);
    }
  });

  it("does not treat a blank tenant token alone as a managed signal", () => {
    expect(isCloudManagedInstance({ ORCHESTRATOR_CLOUD_TENANT_SERVER_TOKEN: "   " })).toBe(false);
  });
});

describe("isCloudStagingInstance", () => {
  it("requires both a managed instance and a provisioner-owned staging hostname", () => {
    expect(isCloudStagingInstance({
      ORCHESTRATOR_CLOUD_TENANT_SERVER_TOKEN: "tenant-token",
      ORCHESTRATOR_PRIMARY_HOST: " team.staging.orchestrator.app ",
    })).toBe(true);
    expect(isCloudStagingInstance({
      ORCHESTRATOR_MANAGED_CONFIG: "managed-document",
      ORCHESTRATOR_PRIMARY_HOST: "team.staging.orchestrator.app",
    })).toBe(true);
    expect(isCloudStagingInstance({ ORCHESTRATOR_PRIMARY_HOST: "team.staging.orchestrator.app" })).toBe(false);
  });

  it.each([undefined, "", "team.orchestrator.app", "localhost", "staging.example.com", "team.staging.orchestrator.app.evil.com"])(
    "keeps production restrictions with primary host %s",
    (primaryHost) => {
      expect(isCloudStagingInstance({
        ORCHESTRATOR_CLOUD_TENANT_SERVER_TOKEN: "tenant-token",
        ORCHESTRATOR_PRIMARY_HOST: primaryHost,
        NODE_ENV: "development",
      })).toBe(false);
    },
  );
});

describe("getCloudStackContext", () => {
  it("returns null outside Orchestrator Cloud even when stray stack metadata exists", () => {
    expect(getCloudStackContext({ ORCHESTRATOR_STACK_SLUG: "stray-stack" })).toBeNull();
  });

  it("returns normalized provisioner metadata for cloud instances", () => {
    expect(getCloudStackContext({
      ORCHESTRATOR_CLOUD_TENANT_SERVER_TOKEN: "tenant-token",
      ORCHESTRATOR_CLOUD_STACK_ID: " stack-1 ",
      ORCHESTRATOR_STACK_SLUG: " acme ",
      ORCHESTRATOR_CLOUD_ACCOUNT_GROUP_ID: " account-group-1 ",
      ORCHESTRATOR_PRIMARY_HOST: " acme.orchestrator.app ",
      ORCHESTRATOR_CLOUD_API_ORIGIN: " https://app.orchestrator.app ",
    })).toEqual({
      stackId: "stack-1",
      stackSlug: "acme",
      accountGroupId: "account-group-1",
      primaryHost: "acme.orchestrator.app",
      cloudOrigin: "https://app.orchestrator.app",
    });
  });

  it("represents missing managed metadata explicitly without failing health checks", () => {
    expect(getCloudStackContext({ ORCHESTRATOR_MANAGED_CONFIG: "managed-document" })).toEqual({
      stackId: null,
      stackSlug: null,
      accountGroupId: null,
      primaryHost: null,
      cloudOrigin: null,
    });
  });
});
