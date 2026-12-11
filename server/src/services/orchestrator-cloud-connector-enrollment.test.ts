import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  completeOrchestratorCloudConnectorEnrollment,
  loadOrchestratorCloudConnectorIdentity,
  orchestratorCloudConnectorEnrollmentStatus,
  orchestratorCloudConnectorIdentityPath,
  startOrchestratorCloudConnectorEnrollment,
} from "./orchestrator-cloud-connector-enrollment.js";
import { orchestratorCloudConnectorConfigFromEnv } from "./orchestrator-cloud-connector.js";
import { reconcileOrchestratorCloudConnectorEnrollmentStatus } from "./orchestrator-cloud-connector-status.js";

describe("Orchestrator Cloud self-host enrollment", () => {
  let root = "";
  let previousHome: string | undefined;
  let previousInstance: string | undefined;

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), "orchestrator-cloud-connector-"));
    previousHome = process.env.ORCHESTRATOR_HOME;
    previousInstance = process.env.ORCHESTRATOR_INSTANCE_ID;
    process.env.ORCHESTRATOR_HOME = root;
    process.env.ORCHESTRATOR_INSTANCE_ID = "connector-test";
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.ORCHESTRATOR_HOME;
    else process.env.ORCHESTRATOR_HOME = previousHome;
    if (previousInstance === undefined) delete process.env.ORCHESTRATOR_INSTANCE_ID;
    else process.env.ORCHESTRATOR_INSTANCE_ID = previousInstance;
    rmSync(root, { recursive: true, force: true });
  });

  it("keeps private keys owner-only and activates only the matching one-time callback", async () => {
    const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const request = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      requests.push({ url, body });
      if (url.endsWith("/v1/connector/enrollments")) {
        return Response.json({
          enrollmentId: "enroll-test",
          verificationUrl: "https://my.example.test/connections/enroll?id=enroll-test",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }, { status: 201 });
      }
      const token = String(body.request);
      const claims = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8")) as Record<string, unknown>;
      expect(claims).toMatchObject({
        iss: loadOrchestratorCloudConnectorIdentity()?.instanceId,
        aud: "https://my.example.test/v1/connector/enrollment-claims",
        env: "development",
        op: "enroll",
      });
      expect(typeof claims.ah).toBe("string");
      return Response.json({
        id: loadOrchestratorCloudConnectorIdentity()?.instanceId,
        environment: "development",
        origins: ["https://private.example.test"],
      });
    });

    const pending = await startOrchestratorCloudConnectorEnrollment({
      origin: "https://private.example.test",
      env: {
        ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my.example.test",
        ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "development",
      },
      request: request as typeof fetch,
    });
    expect(pending.status).toBe("pending");
    expect(pending.verificationUrl).toBe("https://my.example.test/connections/enroll?id=enroll-test");
    expect(statSync(path.dirname(orchestratorCloudConnectorIdentityPath())).mode & 0o777).toBe(0o700);
    expect(statSync(orchestratorCloudConnectorIdentityPath()).mode & 0o777).toBe(0o600);
    expect(readFileSync(orchestratorCloudConnectorIdentityPath(), "utf8")).not.toContain("approval-code");

    await expect(completeOrchestratorCloudConnectorEnrollment({
      enrollmentId: "enroll-test",
      approvalCode: "approval-code",
      state: "wrong-state",
      request: request as typeof fetch,
    })).rejects.toThrow(/Invalid or expired/);

    const state = loadOrchestratorCloudConnectorIdentity()?.pending?.returnState;
    const active = await completeOrchestratorCloudConnectorEnrollment({
      enrollmentId: "enroll-test",
      approvalCode: "approval-code",
      state: state!,
      request: request as typeof fetch,
    });
    expect(active).toMatchObject({ configured: true, status: "active", origins: ["https://private.example.test"] });
    const config = orchestratorCloudConnectorConfigFromEnv({});
    expect(config).toMatchObject({ baseUrl: "https://my.example.test", environment: "development" });
    expect(requests).toHaveLength(2);

    const statusRequest = vi.fn(async (input: string | URL | Request) => {
      expect(String(input)).toBe("https://my.example.test/v1/connector/instance-status");
      return Response.json({ active: false, status: "suspended" });
    });
    await expect(reconcileOrchestratorCloudConnectorEnrollmentStatus({}, statusRequest as typeof fetch)).resolves.toMatchObject({
      configured: false,
      status: "suspended",
      instanceId: active.instanceId,
    });
  });

  it("rejects non-loopback plain HTTP destinations before creating keys", async () => {
    await expect(startOrchestratorCloudConnectorEnrollment({
      origin: "http://private.example.test",
      request: vi.fn() as typeof fetch,
    })).rejects.toThrow(/requires HTTPS/);
    expect(orchestratorCloudConnectorEnrollmentStatus().status).toBe("not_configured");
  });

  it.each([
    "https://my.example.test/connections/enroll?id=another-enrollment",
    "https://my.example.test/connections/enroll",
    "https://my.example.test/connections/enroll?id=enroll-test&next=%2Faccount",
    "https://my.example.test/connections/enroll?id=enroll-test#fragment",
    "https://user@my.example.test/connections/enroll?id=enroll-test",
  ])("rejects an imprecise broker verification destination: %s", async (verificationUrl) => {
    await expect(startOrchestratorCloudConnectorEnrollment({
      origin: "https://private.example.test",
      env: {
        ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my.example.test",
        ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "development",
      },
      request: vi.fn(async () => Response.json({
        enrollmentId: "enroll-test",
        verificationUrl,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }, { status: 201 })) as typeof fetch,
    })).rejects.toThrow(/invalid enrollment destination/);
  });

  it("serializes overlapping starts and reuses one unexpired enrollment", async () => {
    let releaseBroker!: () => void;
    const brokerMayRespond = new Promise<void>((resolve) => {
      releaseBroker = resolve;
    });
    const request = vi.fn(async () => {
      await brokerMayRespond;
      return Response.json({
        enrollmentId: "enroll-shared",
        verificationUrl: "https://my.example.test/connections/enroll?id=enroll-shared",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }, { status: 201 });
    });
    const values = {
      origin: "https://private.example.test",
      companyId: "company-test",
      initiatedBy: "user:admin-test",
      env: {
        ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my.example.test",
        ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "development",
      },
      request: request as typeof fetch,
    };

    const first = startOrchestratorCloudConnectorEnrollment(values);
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce());
    const second = startOrchestratorCloudConnectorEnrollment(values);
    releaseBroker();

    const [firstStatus, secondStatus] = await Promise.all([first, second]);
    expect(request).toHaveBeenCalledOnce();
    expect(firstStatus).toMatchObject({ status: "pending", verificationUrl: expect.stringContaining("enroll-shared") });
    expect(secondStatus).toEqual(firstStatus);
    expect(loadOrchestratorCloudConnectorIdentity()?.pending).toMatchObject({
      enrollmentId: "enroll-shared",
      companyId: "company-test",
      initiatedBy: "user:admin-test",
    });
    await expect(startOrchestratorCloudConnectorEnrollment({
      ...values,
      initiatedBy: "user:another-admin",
    })).rejects.toThrow(/another administrator/);
    await expect(startOrchestratorCloudConnectorEnrollment({
      ...values,
      companyId: "another-company",
    })).rejects.toThrow(/another company/);
    expect(request).toHaveBeenCalledOnce();
  });

  it("defaults an enrollment to the environment of the standard Cloud broker", () => {
    expect(orchestratorCloudConnectorEnrollmentStatus({})).toMatchObject({
      brokerBaseUrl: "https://my.orchestrator.app",
      environment: "production",
    });
    expect(orchestratorCloudConnectorEnrollmentStatus({
      ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my-staging.orchestrator.app",
    })).toMatchObject({ environment: "staging" });
    expect(orchestratorCloudConnectorEnrollmentStatus({
      ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://test.orchestrator.app",
    })).toMatchObject({ environment: "test" });
  });

  it.each(["development", "staging", "production"])("rejects %s identity at the test broker", (environment) => {
    expect(() => orchestratorCloudConnectorEnrollmentStatus({
      ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://test.orchestrator.app",
      ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: environment,
    })).toThrow(/broker and environment do not match/);
  });

  it("persists test enrollment identity and signs requests for the test broker", async () => {
    const origin = "https://tenant.test.orchestrator.app";
    const request = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      if (String(input).endsWith("/enrollments")) {
        expect(body).toMatchObject({ environment: "test", origin });
        return Response.json({ enrollmentId: "enroll-test", verificationUrl: "https://test.orchestrator.app/connections/enroll?id=enroll-test", expiresAt: new Date(Date.now() + 60_000).toISOString() }, { status: 201 });
      }
      const claims = JSON.parse(Buffer.from(body.request.split(".")[1], "base64url").toString("utf8"));
      expect(claims).toMatchObject({ env: "test", aud: "https://test.orchestrator.app/v1/connector/enrollment-claims" });
      return Response.json({ id: loadOrchestratorCloudConnectorIdentity()!.instanceId, environment: "test", origins: [origin] });
    });
    const env = { ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://test.orchestrator.app" };
    await startOrchestratorCloudConnectorEnrollment({ origin, env, request: request as typeof fetch });
    const pending = loadOrchestratorCloudConnectorIdentity()!;
    await completeOrchestratorCloudConnectorEnrollment({ enrollmentId: "enroll-test", approvalCode: "approval-code", state: pending.pending!.returnState, env, request: request as typeof fetch });
    expect(orchestratorCloudConnectorConfigFromEnv(env)).toMatchObject({ environment: "test", baseUrl: "https://test.orchestrator.app", instanceId: pending.instanceId });
  });

  it("rotates a non-active identity instead of mixing enrollment targets", async () => {
    const origin = "https://private.example.test";
    const productionRequest = vi.fn(async () => Response.json({
      enrollmentId: "enroll-production",
      verificationUrl: "https://my.orchestrator.app/connections/enroll?id=enroll-production",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }, { status: 201 }));
    await startOrchestratorCloudConnectorEnrollment({
      origin,
      env: { ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my.orchestrator.app" },
      request: productionRequest as typeof fetch,
    });
    const productionIdentity = loadOrchestratorCloudConnectorIdentity()!;

    expect(orchestratorCloudConnectorEnrollmentStatus({
      ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my-staging.orchestrator.app",
    })).toEqual({
      configured: false,
      status: "unverified",
      brokerBaseUrl: "https://my-staging.orchestrator.app",
      instanceId: null,
      environment: "staging",
      origins: [],
    });

    const stagingRequest = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe("https://my-staging.orchestrator.app/v1/connector/enrollments");
      expect(JSON.parse(String(init?.body))).toMatchObject({ environment: "staging", origin });
      return Response.json({
        enrollmentId: "enroll-staging",
        verificationUrl: "https://my-staging.orchestrator.app/connections/enroll?id=enroll-staging",
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }, { status: 201 });
    });
    const stagingStatus = await startOrchestratorCloudConnectorEnrollment({
      origin,
      env: { ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my-staging.orchestrator.app" },
      request: stagingRequest as typeof fetch,
    });
    const stagingIdentity = loadOrchestratorCloudConnectorIdentity()!;

    expect(stagingStatus).toMatchObject({
      status: "pending",
      brokerBaseUrl: "https://my-staging.orchestrator.app",
      environment: "staging",
      verificationUrl: "https://my-staging.orchestrator.app/connections/enroll?id=enroll-staging",
    });
    expect(stagingIdentity.instanceId).not.toBe(productionIdentity.instanceId);
    expect(stagingIdentity.signPublicKey).not.toBe(productionIdentity.signPublicKey);
    expect(stagingIdentity.sealPublicKey).not.toBe(productionIdentity.sealPublicKey);
    expect(stagingRequest).toHaveBeenCalledOnce();
  });

  it("fails closed when the configured target changes during callback or after activation", async () => {
    const origin = "https://private.example.test";
    const productionEnv = {
      ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my.orchestrator.app",
      ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "production",
    };
    const request = vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith("/v1/connector/enrollments")) {
        return Response.json({
          enrollmentId: "enroll-production",
          verificationUrl: "https://my.orchestrator.app/connections/enroll?id=enroll-production",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }, { status: 201 });
      }
      return Response.json({
        id: loadOrchestratorCloudConnectorIdentity()?.instanceId,
        environment: "production",
        origins: [origin],
      });
    });
    await startOrchestratorCloudConnectorEnrollment({ origin, env: productionEnv, request: request as typeof fetch });
    const pending = loadOrchestratorCloudConnectorIdentity()!;
    const changedTargetRequest = vi.fn();

    await expect(completeOrchestratorCloudConnectorEnrollment({
      enrollmentId: "enroll-production",
      approvalCode: "approval-code",
      state: pending.pending!.returnState,
      env: {
        ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my-staging.orchestrator.app",
        ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "staging",
      },
      request: changedTargetRequest as typeof fetch,
    })).rejects.toThrow(/Invalid or expired/);
    expect(changedTargetRequest).not.toHaveBeenCalled();

    await completeOrchestratorCloudConnectorEnrollment({
      enrollmentId: "enroll-production",
      approvalCode: "approval-code",
      state: pending.pending!.returnState,
      env: productionEnv,
      request: request as typeof fetch,
    });
    const activeIdentity = loadOrchestratorCloudConnectorIdentity()!;
    const activeSwitchRequest = vi.fn();
    const stagingEnv = {
      ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my-staging.orchestrator.app",
      ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "staging",
    };

    await expect(startOrchestratorCloudConnectorEnrollment({
      origin,
      env: stagingEnv,
      request: activeSwitchRequest as typeof fetch,
    })).rejects.toThrow(/another target/);
    expect(activeSwitchRequest).not.toHaveBeenCalled();
    expect(loadOrchestratorCloudConnectorIdentity()).toEqual(activeIdentity);
    expect(orchestratorCloudConnectorConfigFromEnv(stagingEnv)).toBeNull();
  });

  it("treats managed environment identity as an atomic override of local identity", async () => {
    const origin = "https://private.example.test";
    const productionEnv = {
      ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my.orchestrator.app",
      ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "production",
    };
    const request = vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith("/v1/connector/enrollments")) {
        return Response.json({
          enrollmentId: "enroll-production",
          verificationUrl: "https://my.orchestrator.app/connections/enroll?id=enroll-production",
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }, { status: 201 });
      }
      return Response.json({
        id: loadOrchestratorCloudConnectorIdentity()?.instanceId,
        environment: "production",
        origins: [origin],
      });
    });
    await startOrchestratorCloudConnectorEnrollment({ origin, env: productionEnv, request: request as typeof fetch });
    const pending = loadOrchestratorCloudConnectorIdentity()!;
    await completeOrchestratorCloudConnectorEnrollment({
      enrollmentId: "enroll-production",
      approvalCode: "approval-code",
      state: pending.pending!.returnState,
      env: productionEnv,
      request: request as typeof fetch,
    });
    const localIdentity = loadOrchestratorCloudConnectorIdentity()!;

    const managedEnv = {
      ORCHESTRATOR_CLOUD_CONNECTOR_INSTANCE_ID: "managed-staging-instance",
      ORCHESTRATOR_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: "managed-signing-key",
      ORCHESTRATOR_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: "managed-sealing-key",
      ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "staging",
      ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my-staging.orchestrator.app",
      ORCHESTRATOR_PUBLIC_URL: "https://managed-stack.example.test",
    };
    expect(orchestratorCloudConnectorEnrollmentStatus(managedEnv)).toEqual({
      configured: true,
      status: "active",
      brokerBaseUrl: "https://my-staging.orchestrator.app",
      instanceId: "managed-staging-instance",
      environment: "staging",
      origins: ["https://managed-stack.example.test"],
    });
    expect(orchestratorCloudConnectorConfigFromEnv(managedEnv)).toMatchObject({
      baseUrl: "https://my-staging.orchestrator.app",
      instanceId: "managed-staging-instance",
      environment: "staging",
      signPrivateKey: "managed-signing-key",
      sealPrivateKey: "managed-sealing-key",
    });
    expect(loadOrchestratorCloudConnectorIdentity()).toEqual(localIdentity);

    for (const omitted of [
      "ORCHESTRATOR_CLOUD_CONNECTOR_INSTANCE_ID",
      "ORCHESTRATOR_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY",
      "ORCHESTRATOR_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY",
      "ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT",
    ] as const) {
      const partialManagedEnv: NodeJS.ProcessEnv = { ...managedEnv };
      delete partialManagedEnv[omitted];
      expect(orchestratorCloudConnectorEnrollmentStatus(partialManagedEnv)).toMatchObject({
        configured: false,
        status: "unverified",
        instanceId: null,
        environment: "staging",
      });
      expect(() => orchestratorCloudConnectorConfigFromEnv(partialManagedEnv)).toThrow(/incomplete/);
      expect(loadOrchestratorCloudConnectorIdentity()).toEqual(localIdentity);
    }

    expect(orchestratorCloudConnectorConfigFromEnv(productionEnv)).toMatchObject({
      baseUrl: localIdentity.brokerBaseUrl,
      instanceId: localIdentity.instanceId,
      environment: localIdentity.environment,
      signPrivateKey: localIdentity.signPrivateKey,
      sealPrivateKey: localIdentity.sealPrivateKey,
    });
  });

  it("rejects known Cloud broker and environment mismatches", () => {
    const managedIdentity = {
      ORCHESTRATOR_CLOUD_CONNECTOR_INSTANCE_ID: "managed-instance",
      ORCHESTRATOR_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: "managed-signing-key",
      ORCHESTRATOR_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: "managed-sealing-key",
    };
    const mismatches = [
      {
        ...managedIdentity,
        ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my.orchestrator.app",
        ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "staging",
      },
      {
        ...managedIdentity,
        ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my-staging.orchestrator.app",
        ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "production",
      },
    ];
    for (const env of mismatches) {
      expect(() => orchestratorCloudConnectorEnrollmentStatus(env)).toThrow(/do not match/);
      expect(() => orchestratorCloudConnectorConfigFromEnv(env)).toThrow(/do not match/);
    }
    expect(() => orchestratorCloudConnectorEnrollmentStatus({
      ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "staging",
    })).toThrow(/do not match/);
  });

  it("does not create or complete self-host enrollment with managed identity configuration", async () => {
    const origin = "https://private.example.test";
    const localEnv = {
      ORCHESTRATOR_CLOUD_CONNECTOR_BASE_URL: "https://my-staging.orchestrator.app",
      ORCHESTRATOR_CLOUD_CONNECTOR_ENVIRONMENT: "staging",
    };
    const enrollmentRequest = vi.fn(async () => Response.json({
      enrollmentId: "enroll-local",
      verificationUrl: "https://my-staging.orchestrator.app/connections/enroll?id=enroll-local",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }, { status: 201 }));
    await startOrchestratorCloudConnectorEnrollment({
      origin,
      env: localEnv,
      request: enrollmentRequest as typeof fetch,
    });
    const pendingIdentity = loadOrchestratorCloudConnectorIdentity()!;
    const managedEnv = {
      ...localEnv,
      ORCHESTRATOR_CLOUD_CONNECTOR_INSTANCE_ID: "managed-staging-instance",
      ORCHESTRATOR_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: "managed-signing-key",
      ORCHESTRATOR_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: "managed-sealing-key",
    };
    const managedRequest = vi.fn();

    await expect(startOrchestratorCloudConnectorEnrollment({
      origin,
      env: managedEnv,
      request: managedRequest as typeof fetch,
    })).rejects.toThrow(/unavailable with managed identity/);
    await expect(completeOrchestratorCloudConnectorEnrollment({
      enrollmentId: "enroll-local",
      approvalCode: "approval-code",
      state: pendingIdentity.pending!.returnState,
      env: managedEnv,
      request: managedRequest as typeof fetch,
    })).rejects.toThrow(/Invalid or expired/);
    expect(managedRequest).not.toHaveBeenCalled();
    expect(loadOrchestratorCloudConnectorIdentity()).toEqual(pendingIdentity);
  });

  it("does not treat legacy Orchestrator ID keys as a Cloud enrollment", () => {
    expect(orchestratorCloudConnectorEnrollmentStatus({
      ORCHESTRATOR_ID_CONNECTOR_INSTANCE_ID: "legacy-instance",
      ORCHESTRATOR_ID_CONNECTOR_SIGN_PRIVATE_KEY: "legacy-signing-key",
      ORCHESTRATOR_ID_CONNECTOR_SEAL_PRIVATE_KEY: "legacy-sealing-key",
      ORCHESTRATOR_ID_CONNECTOR_ENVIRONMENT: "production",
      ORCHESTRATOR_ID_CONNECTOR_BASE_URL: "https://id.orchestrator.app",
    })).toMatchObject({
      configured: false,
      status: "not_configured",
      brokerBaseUrl: "https://my.orchestrator.app",
      instanceId: null,
    });
  });
});
