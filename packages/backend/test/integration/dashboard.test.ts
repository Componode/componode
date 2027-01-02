import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import {
  loginAs,
  createPersonInDb,
  createSessionInDb,
  SESSION_COOKIE_NAME,
} from "../helpers/api.js";
import { hashPassword } from "../../src/utils/argon2.js";
import { uuidv7 } from "uuidv7";

const ADMIN_USERNAME = "admin";
const ADMIN_PASSWORD = "AdminPassword123!";

function now() {
  return new Date().toISOString();
}

describe("dashboard summary", () => {
  let testDb: TestDb;
  let app: any;
  let adminSession: string;
  let originalDbUrl: string | undefined;
  let originalNodeEnv: string | undefined;
  let originalBootstrapUsername: string | undefined;
  let originalBootstrapPassword: string | undefined;

  beforeAll(async () => {
    originalDbUrl = process.env.DATABASE_URL;
    originalNodeEnv = process.env.NODE_ENV;
    originalBootstrapUsername = process.env.BOOTSTRAP_ADMIN_USERNAME;
    originalBootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;

    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    process.env.BOOTSTRAP_ADMIN_USERNAME = ADMIN_USERNAME;
    process.env.BOOTSTRAP_ADMIN_PASSWORD = ADMIN_PASSWORD;

    const { bootstrapAdmin } = await import("../../src/services/bootstrap-service.js");
    await bootstrapAdmin();

    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();

    adminSession = await loginAs(app, ADMIN_USERNAME, ADMIN_PASSWORD);

    // Seed: 2 products (1 older than the 7-day delta window), 2 components
    // (1 RETIRED), 3 instances (1 ERROR, 1 GONE), 1 importer config with a
    // FAILED run, 1 OFFLINE agent with a bound config + closed session,
    // 4 credentials (expiring, expired, far-future, no-expiry).
    const productId = uuidv7();
    await testDb.db
      .insertInto("digital_products")
      .values({
        id: productId,
        name: "Payments Platform",
        slug: "payments-platform",
        type: "PLATFORM",
        lifecycle: "ACTIVE",
        description: null,
        lobOwnerId: null,
        teamOwnerId: null,
        createdBy: null,
        updatedBy: null,
        createdAt: now(),
        updatedAt: now(),
      } as any)
      .execute();

    // Outside the trailing-7-day delta window — counted in totals, not deltas.
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    await testDb.db
      .insertInto("digital_products")
      .values({
        id: uuidv7(),
        name: "Legacy Billing",
        slug: "legacy-billing",
        type: "BUSINESS_CAPABILITY",
        lifecycle: "ACTIVE",
        description: null,
        lobOwnerId: null,
        teamOwnerId: null,
        createdBy: null,
        updatedBy: null,
        createdAt: tenDaysAgo,
        updatedAt: tenDaysAgo,
      } as any)
      .execute();

    const compActive = uuidv7();
    const compRetired = uuidv7();
    for (const [id, lifecycle] of [[compActive, "ACTIVE"], [compRetired, "RETIRED"]] as const) {
      await testDb.db
        .insertInto("components")
        .values({
          id,
          name: `comp-${id.slice(-8)}`,
          slug: `comp-${id.slice(-8)}`,
          category: "REPOSITORY",
          provider: "GITHUB",
          resourceType: "repo",
          lifecycle,
          details: null,
          externalId: null,
          lastSeenAt: null,
          lastSeenInRunId: null,
          createdBy: null,
          updatedBy: null,
          createdAt: now(),
          updatedAt: now(),
        } as any)
        .execute();
    }

    const mkInstance = (status: string) =>
      testDb.db
        .insertInto("component_instances")
        .values({
          id: uuidv7(),
          componentId: compActive,
          environment: "PRODUCTION",
          externalId: `ext-${status}`,
          slug: `inst-${status.toLowerCase()}-${uuidv7().slice(-6)}`,
          url: null,
          region: null,
          status,
          version: "1.0.0",
          deployedAt: now(),
          rawConfig: null,
          lastSeenAt: now(),
          lastSeenInRunId: null,
          createdBy: null,
          updatedBy: null,
          createdAt: now(),
          updatedAt: now(),
        } as any)
        .execute();
    await mkInstance("RUNNING");
    await mkInstance("ERROR");
    await mkInstance("GONE");

    const configId = uuidv7();
    await testDb.db
      .insertInto("importer_configs")
      .values({
        id: configId,
        importerName: "github",
        label: "org-scan",
        scope: {},
        secretRefs: null,
        schedule: null,
        enabled: true,
        createdBy: null,
        updatedBy: null,
        createdAt: now(),
        updatedAt: now(),
      } as any)
      .execute();
    await testDb.db
      .insertInto("import_runs")
      .values({
        id: uuidv7(),
        configId,
        status: "FAILED",
        triggeredBy: null,
        startedAt: now(),
        completedAt: now(),
        assetsProcessed: 10,
        assetsCreated: 2,
        assetsUpdated: 8,
        instancesOrphaned: 0,
        componentsRetired: 0,
        errorMessage: "boom",
        errorStack: null,
        errorType: "SOURCE_ERROR",
        createdAt: now(),
      } as any)
      .execute();

    // OFFLINE agent that still owns a bound config — an operator action
    // item (spec 027 US5) with a detail line.
    const agentId = uuidv7();
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    await testDb.db
      .insertInto("import_agents")
      .values({
        id: agentId,
        name: "edge-offline",
        status: "OFFLINE",
        lastSeenAt: twoHoursAgo,
      } as any)
      .execute();
    await testDb.db
      .insertInto("importer_configs")
      .values({
        id: uuidv7(),
        importerName: "kubernetes",
        label: "cluster-scan",
        scope: {},
        secretRefs: null,
        schedule: null,
        enabled: true,
        agentId,
        createdBy: null,
        updatedBy: null,
        createdAt: now(),
        updatedAt: now(),
      } as any)
      .execute();
    await testDb.db
      .insertInto("agent_sessions")
      .values({
        id: uuidv7(),
        agentId,
        connectedAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
        disconnectedAt: twoHoursAgo,
        disconnectReason: "heartbeat_timeout",
        remoteAddress: null,
        agentVersion: null,
        protocolVersion: null,
        importerVersions: [],
      } as any)
      .execute();

    const mkCredential = (label: string, slug: string, expiresAt: string | null) =>
      testDb.db
        .insertInto("credentials")
        .values({
          id: uuidv7(),
          slug,
          label,
          status: "ACTIVE",
          kind: "STORED",
          encryptedPayload: { token: "not-real" },
          secretRefMap: null,
          keyVersion: 1,
          keyHints: {},
          expiresAt,
          lastUsedAt: null,
          createdBy: null,
          updatedBy: null,
          createdAt: now(),
          updatedAt: now(),
        } as any)
        .execute();
    const in3Days = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const in60Days = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
    await mkCredential("expiring-token", "expiring-token", in3Days);
    await mkCredential("expired-token", "expired-token", twoDaysAgo);
    await mkCredential("future-token", "future-token", in60Days);
    await mkCredential("no-expiry-token", "no-expiry-token", null);
  });

  afterAll(async () => {
    await app?.close();
    await testDb?.cleanup();
    if (originalDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalDbUrl;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalBootstrapUsername === undefined) delete process.env.BOOTSTRAP_ADMIN_USERNAME;
    else process.env.BOOTSTRAP_ADMIN_USERNAME = originalBootstrapUsername;
    if (originalBootstrapPassword === undefined) delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
    else process.env.BOOTSTRAP_ADMIN_PASSWORD = originalBootstrapPassword;
  });

  it("returns 401 without a session", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/dashboard/summary" });
    expect(res.statusCode).toBe(401);
  });

  it("returns counts excluding RETIRED components and GONE instances from totals", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/dashboard/summary",
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.counts.products.total).toBe(2);
    expect(body.counts.products.byType.PLATFORM).toBe(1);
    expect(body.counts.components.total).toBe(1); // RETIRED excluded
    expect(body.counts.components.byLifecycle.RETIRED).toBe(1);
    expect(body.counts.instances.byStatus.RUNNING).toBe(1);
    expect(body.counts.instances.byStatus.ERROR).toBe(1);
    expect(body.counts.instances.byStatus.GONE).toBe(1);
    expect(body.counts.instances.total).toBe(2); // GONE excluded
  });

  it("lists failed runs and ERROR/GONE instances in attention with deep links", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/dashboard/summary",
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    const body = res.json();
    const kinds = body.attention.map((a: any) => a.kind);
    expect(kinds).toContain("FAILED_RUN");
    expect(kinds).toContain("INSTANCE_ERROR");
    expect(kinds).toContain("INSTANCE_GONE");
    expect(kinds[0]).toBe("FAILED_RUN"); // failed runs first
    const failedRun = body.attention.find((a: any) => a.kind === "FAILED_RUN");
    expect(failedRun.label).toContain("github");
    expect(failedRun.href).toMatch(/^\/importers\/.+\/runs\//);
    // Component links must be slug-keyed — the frontend route resolves slugs,
    // not ids (038 FR-001).
    const instError = body.attention.find((a: any) => a.kind === "INSTANCE_ERROR");
    expect(instError.href).toMatch(/^\/components\/comp-/);
    const instGone = body.attention.find((a: any) => a.kind === "INSTANCE_GONE");
    expect(instGone.href).toMatch(/^\/components\/comp-/);
  });

  it("returns trailing-7-day deltas scoped to each headline population (spec 040)", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/dashboard/summary",
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    // 2 products total but one is 10 days old → delta 1.
    expect(body.deltas.products).toBe(1);
    // RETIRED component excluded — delta mirrors the ACTIVE-only total.
    expect(body.deltas.components).toBe(1);
    // GONE instance excluded — delta mirrors the non-GONE total.
    expect(body.deltas.instances).toBe(2);
  });

  it("attention rows carry detail lines and CREDENTIAL_EXPIRING ranks below OFFLINE_AGENT (spec 040)", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/dashboard/summary",
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    const body = res.json();
    const kinds = body.attention.map((a: any) => a.kind);

    // Every row exposes the field; kinds with context fill it.
    for (const item of body.attention) {
      expect(item).toHaveProperty("detail");
    }
    const failedRun = body.attention.find((a: any) => a.kind === "FAILED_RUN");
    expect(failedRun.detail).toContain("boom");
    const offlineAgent = body.attention.find((a: any) => a.kind === "OFFLINE_AGENT");
    expect(offlineAgent).toBeTruthy();
    expect(offlineAgent.detail).toContain("heartbeat_timeout");

    // Expiring + expired credentials surface; far-future and null do not.
    const expiring = body.attention.filter((a: any) => a.kind === "CREDENTIAL_EXPIRING");
    expect(expiring).toHaveLength(2);
    const labels = expiring.map((a: any) => a.label);
    expect(labels).toContain("expiring-token");
    expect(labels).toContain("expired-token");
    const exp = expiring.find((a: any) => a.label === "expiring-token");
    expect(exp.href).toMatch(/^\/credentials\//);
    expect(exp.detail).toMatch(/expires in 3d/i);
    const gone = expiring.find((a: any) => a.label === "expired-token");
    expect(gone.detail).toMatch(/expired 2d ago/i);
    // Expired (sooner expiresAt) sorts ahead of still-valid expiring.
    expect(expiring[0].label).toBe("expired-token");

    // Actionable but warning-tone: below OFFLINE_AGENT, above sunsets.
    expect(kinds.indexOf("CREDENTIAL_EXPIRING")).toBeGreaterThan(
      kinds.indexOf("OFFLINE_AGENT"),
    );

    // Full-queue importer-issue count: 1 failed run + 1 bound offline agent.
    expect(body.importerIssues).toBe(2);
  });

  async function summaryAs(role: "EDITOR" | "VIEWER") {
    const id = await createPersonInDb(testDb.db, {
      username: `dash-${role.toLowerCase()}-${uuidv7().slice(-8)}`,
      passwordHash: await hashPassword("RolePassword123!"),
      role,
    });
    const token = (await createSessionInDb(testDb.db, id)).token;
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/dashboard/summary",
      cookies: { [SESSION_COOKIE_NAME]: token },
    });
    expect(res.statusCode).toBe(200);
    return res.json();
  }

  it.each(["EDITOR", "VIEWER"] as const)(
    "omits credential and agent items, names and counts for %s (ADR-142 d5)",
    async (role) => {
      const body = await summaryAs(role);
      const kinds = body.attention.map((a: any) => a.kind);
      expect(kinds).not.toContain("CREDENTIAL_EXPIRING");
      expect(kinds).not.toContain("OFFLINE_AGENT");
      expect(kinds).toContain("FAILED_RUN");
      const raw = JSON.stringify(body);
      expect(raw).not.toContain("expiring-token");
      expect(raw).not.toContain("expired-token");
      expect(raw).not.toContain("edge-offline");
      // Only the failed run counts; the offline agent adds nothing.
      expect(body.importerIssues).toBe(1);
    },
  );

  it("removes admin-only items before the 20-item cut for non-admins", async () => {
    // 20 bound offline agents rank above the overdue sunset: for ADMIN they
    // fill the queue; a VIEWER must still see the sunset item.
    const agentIds = Array.from({ length: 20 }, () => uuidv7());
    const configIds = agentIds.map(() => uuidv7());
    await testDb.db
      .insertInto("import_agents")
      .values(
        agentIds.map((id, n) => ({ id, name: `cut-agent-${n}`, status: "OFFLINE" })) as any,
      )
      .execute();
    await testDb.db
      .insertInto("importer_configs")
      .values(
        agentIds.map((agentId, n) => ({
          id: configIds[n],
          importerName: "kubernetes",
          label: `cut-config-${n}`,
          scope: {},
          secretRefs: null,
          schedule: null,
          enabled: false,
          agentId,
          createdBy: null,
          updatedBy: null,
          createdAt: now(),
          updatedAt: now(),
        })) as any,
      )
      .execute();
    const sunsetId = uuidv7();
    await testDb.db
      .insertInto("digital_products")
      .values({
        id: sunsetId,
        name: "Overdue Thing",
        slug: "overdue-thing",
        type: "BUSINESS_CAPABILITY",
        lifecycle: "ACTIVE",
        sunsetAt: new Date(Date.now() - 86_400_000).toISOString(),
        description: null,
        lobOwnerId: null,
        teamOwnerId: null,
        createdBy: null,
        updatedBy: null,
        createdAt: now(),
        updatedAt: now(),
      } as any)
      .execute();
    try {
      const body = await summaryAs("VIEWER");
      expect(body.attention.map((a: any) => a.label)).toContain("Overdue Thing");
    } finally {
      await testDb.db.deleteFrom("digital_products").where("id", "=", sunsetId).execute();
      await testDb.db.deleteFrom("importer_configs").where("id", "in", configIds).execute();
      await testDb.db.deleteFrom("import_agents").where("id", "in", agentIds).execute();
    }
  });

  it("returns lastRuns per importer config with run counters", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/dashboard/summary",
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    const body = res.json();
    expect(body.lastRuns).toHaveLength(2); // org-scan + agent-bound cluster-scan
    const orgScan = body.lastRuns.find((r: any) => r.configLabel === "org-scan");
    expect(orgScan.status).toBe("FAILED");
    expect(orgScan.assetsProcessed).toBe(10);
    expect(body.lastImportAt).not.toBeNull();
  });

  it("clears a FAILED_RUN attention item once the config completes a newer run", async () => {
    const configId = uuidv7();
    await testDb.db
      .insertInto("importer_configs")
      .values({
        id: configId,
        importerName: "github",
        label: "recovered-scan",
        scope: {},
        secretRefs: null,
        schedule: null,
        enabled: true,
        createdBy: null,
        updatedBy: null,
        createdAt: now(),
        updatedAt: now(),
      } as any)
      .execute();
    const mk = (status: string, createdAt: string) => ({
      id: uuidv7(),
      configId,
      status,
      triggeredBy: null,
      startedAt: createdAt,
      completedAt: createdAt,
      assetsProcessed: 1,
      assetsCreated: 0,
      assetsUpdated: 1,
      instancesOrphaned: 0,
      componentsRetired: 0,
      errorMessage: status === "FAILED" ? "boom" : null,
      errorStack: null,
      errorType: status === "FAILED" ? "RUNTIME_ERROR" : null,
      createdAt,
    });
    await testDb.db
      .insertInto("import_runs")
      .values([
        mk("FAILED", new Date(Date.now() - 7200_000).toISOString()) as any,
        mk("COMPLETED", new Date(Date.now() - 3600_000).toISOString()) as any,
      ])
      .execute();

    const res = await app.inject({
      method: "GET",
      url: "/api/v1/dashboard/summary",
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    const body = res.json();
    const failedRuns = body.attention.filter((a: any) => a.kind === "FAILED_RUN");
    expect(failedRuns.every((a: any) => !a.label.includes("recovered-scan"))).toBe(true);
    // And its failed run no longer counts toward the importer-issue badge.
    expect(body.importerIssues).toBe(
      body.attention.filter((a: any) => a.kind === "FAILED_RUN" || a.kind === "OFFLINE_AGENT").length,
    );
  });
});
