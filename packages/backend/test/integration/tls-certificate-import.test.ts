import { describe, it, expect, afterAll, beforeAll, vi } from "vitest";
import type { CertificateObservation, CertificateSummary, DiscoveredAsset } from "@componode/core";
import { uuidv7 } from "uuidv7";

const webManifest = {
  name: "web-url", label: "Web URL", description: "t", version: "2.0.0",
  implPath: "x", reportsSourceIdentity: true,
  declaredEdgesConfigKey: "importDeclaredEdges", declaredEdgesDefault: true,
};
vi.mock("../../src/services/importer-registry.js", async () => {
  const actual = await vi.importActual<any>("../../src/services/importer-registry.js");
  return { ...actual, getImporter: vi.fn(), getManifest: vi.fn(async () => webManifest) };
});
import { getImporter } from "../../src/services/importer-registry.js";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { loginAs, SESSION_COOKIE_NAME, csrfCookie, csrfHeader } from "../helpers/api.js";

const cert = (over: Partial<CertificateSummary> = {}): CertificateSummary => ({
  fingerprintSha256: "AA", subject: "CN=shop.example.com", issuer: "CN=Good CA",
  sans: ["shop.example.com"], serialNumber: "01",
  notBefore: "2026-01-01T00:00:00.000Z", notAfter: "2026-04-01T00:00:00.000Z",
  keyType: "ec", keyBits: 256, signatureAlgorithm: "ecdsa-with-SHA256",
  trusted: true, authorizationError: null, issuerChain: [], ...over,
});
const observed = (c: CertificateSummary): CertificateObservation => ({ state: "OBSERVED", certificate: c });

interface Fixture { sourceKey: string; componentKey: string; instanceKey: string }

/** Mirrors what web-url yields for one tracked https instance (ADR-137). */
function webUrlImporter(fx: Fixture, observation: () => CertificateObservation | null, track = true) {
  return {
    name: "web-url", version: "2.0.0",
    async *run(_c: Record<string, unknown>, _s: Record<string, string>, context: any) {
      await context.reportSourceIdentity({ externalIdentity: `collection:${fx.sourceKey}` });
      const certId = `${fx.instanceKey}:tls`;
      const profile: DiscoveredAsset = {
        category: "WEB_ENDPOINT", provider: "WEB_URL", resourceType: "web:url",
        name: "Shop", externalId: fx.componentKey,
        instances: [{ externalId: fx.instanceKey, environment: "PRODUCTION", status: "RUNNING", url: "https://shop.example.com" }],
        ...(track ? { relationships: [{ type: "DEPENDS_ON" as const, targetExternalId: certId }] } : {}),
      };
      yield profile;
      const obs = observation();
      if (track && obs) {
        yield {
          category: "CERTIFICATE", provider: "WEB_URL", resourceType: "tls:certificate",
          name: "Shop — PRODUCTION certificate", externalId: certId, instances: [],
          details: { endpoint: { instanceKey: fx.instanceKey, url: "https://shop.example.com" }, observation: obs },
        };
      }
    },
  };
}

describe("TLS certificate tracking through the import run (spec 096, ADR-137)", () => {
  let testDb: TestDb;
  let app: any;
  let adminSession: string | undefined;
  let drainImportRunQueue: () => Promise<void>;
  let savedUrl: string | undefined;

  beforeAll(async () => {
    savedUrl = process.env.DATABASE_URL;
    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    process.env.BOOTSTRAP_ADMIN_USERNAME = "admin";
    process.env.BOOTSTRAP_ADMIN_PASSWORD = "admin-password-123";
    vi.resetModules();
    const { bootstrapAdmin } = await import("../../src/services/bootstrap-service.js");
    await bootstrapAdmin();
    const { buildApp } = await import("../../src/app.js");
    app = await buildApp(); await app.ready();
    ({ drainImportRunQueue } = await import("../../src/services/import-run-service.js"));
    adminSession = await loginAs(app, "admin", "admin-password-123");
  }, 120_000);
  afterAll(async () => {
    if (app) await app.close();
    if (testDb) await testDb.cleanup();
    if (savedUrl !== undefined) process.env.DATABASE_URL = savedUrl;
    vi.resetModules();
  });

  const authed = (payload?: unknown) => ({
    cookies: { [SESSION_COOKIE_NAME]: adminSession, ...csrfCookie }, headers: csrfHeader, payload,
  });

  function newFixture(): Fixture {
    return { sourceKey: uuidv7(), componentKey: uuidv7(), instanceKey: uuidv7() };
  }
  async function createConfig(fx: Fixture, scopeExtra: Record<string, unknown> = {}) {
    const res = await app.inject({
      method: "POST", url: "/api/v1/importer-configs",
      ...authed({ importerName: "web-url", label: `w-${fx.sourceKey.slice(0, 8)}`, scope: { sourceKey: fx.sourceKey, ...scopeExtra } }),
    });
    expect(res.statusCode).toBe(201);
    return JSON.parse(res.payload).config;
  }
  async function runOnce(configId: string) {
    const res = await app.inject({ method: "POST", url: `/api/v1/importer-configs/${configId}/trigger`, ...authed() });
    const { runId } = JSON.parse(res.payload);
    for (let i = 0; i < 100; i++) {
      const r = await app.inject({ method: "GET", url: `/api/v1/importer-configs/${configId}/runs/${runId}`, cookies: { [SESSION_COOKIE_NAME]: adminSession } });
      const run = JSON.parse(r.payload).run;
      if (["COMPLETED", "FAILED", "CANCELLED", "INTERRUPTED"].includes(run.status)) {
        // The edge pass runs after the terminal write; wait for the worker too.
        await drainImportRunQueue();
        return run;
      }
      await new Promise((s) => setTimeout(s, 100));
    }
    throw new Error("run did not terminate");
  }
  const run = (fx: Fixture, cfgId: string, obs: CertificateObservation | null, track = true) => {
    (getImporter as any).mockResolvedValueOnce(webUrlImporter(fx, () => obs, track));
    return runOnce(cfgId);
  };
  const certComponent = (fx: Fixture) =>
    testDb.db.selectFrom("components").selectAll().where("externalId", "=", `${fx.instanceKey}:tls`).executeTakeFirst();
  const changeRows = (componentId: string, action: string) =>
    testDb.db.selectFrom("entity_changes").selectAll().where("entityId", "=", componentId).where("action", "=", action).execute();

  it("US1: creates one CERTIFICATE Component with details, and the endpoint depends on it", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    expect((await run(fx, cfg.id, observed(cert()))).status).toBe("COMPLETED");

    const c = await certComponent(fx);
    expect(c).toBeDefined();
    expect(c!.category).toBe("CERTIFICATE");
    expect(c!.resourceType).toBe("tls:certificate");
    expect(c!.lifecycle).toBe("ACTIVE");
    const d = c!.details as any;
    expect(d.certificate.fingerprintSha256).toBe("AA");
    expect(d.certificate.subject).toBe("CN=shop.example.com");
    expect(d.changedAt).toBeUndefined();
    expect(await changeRows(c!.id, "certificate.changed")).toHaveLength(0);

    const profile = await testDb.db.selectFrom("components").select("id").where("externalId", "=", fx.componentKey).executeTakeFirstOrThrow();
    const edges = await testDb.db.selectFrom("component_depends_on_component").selectAll()
      .where("parentId", "=", profile.id).where("childId", "=", c!.id).execute();
    expect(edges).toHaveLength(1);
    expect(edges[0]!.provenance).toBe("IMPORTER");
    // Certificate Components own no ComponentInstance rows.
    const insts = await testDb.db.selectFrom("component_instances").select("id").where("componentId", "=", c!.id).execute();
    expect(insts).toHaveLength(0);

    // FR-016 / SC-005: health-neutral — the endpoint's own instance keeps its
    // operational status, and no Product dependency is created for the
    // certificate, so product health (derived from product→component deps and
    // instance status) cannot change because of it.
    const endpointInstances = await testDb.db.selectFrom("component_instances").select("status").where("componentId", "=", profile.id).execute();
    expect(endpointInstances.length).toBeGreaterThan(0);
    expect(endpointInstances.every((i) => i.status !== "ERROR" && i.status !== "GONE")).toBe(true);
    const productDeps = await testDb.db.selectFrom("product_depends_on_component").selectAll().where("componentId", "=", c!.id).execute();
    expect(productDeps).toHaveLength(0);
  });

  it("US1: an untracked run retires the Certificate Component via normal reconciliation", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    await run(fx, cfg.id, observed(cert()));
    expect((await certComponent(fx))!.lifecycle).toBe("ACTIVE");
    expect((await run(fx, cfg.id, null, false)).status).toBe("COMPLETED");
    expect((await certComponent(fx))!.lifecycle).toBe("RETIRED");
  });

  it("US2: ten unchanged runs leave the Component row and history byte-identical", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    await run(fx, cfg.id, observed(cert()));
    const before = await certComponent(fx);
    const auditBefore = await testDb.db.selectFrom("entity_changes").select("id").where("entityId", "=", before!.id).execute();
    for (let i = 0; i < 10; i++) {
      expect((await run(fx, cfg.id, observed(cert({ notBefore: "2026-01-02T00:00:00.000Z" })))).status).toBe("COMPLETED");
    }
    const after = await certComponent(fx);
    expect(after).toEqual(before);
    const auditAfter = await testDb.db.selectFrom("entity_changes").select("id").where("entityId", "=", before!.id).execute();
    expect(auditAfter).toHaveLength(auditBefore.length);
    expect(after!.lifecycle).toBe("ACTIVE");
  }, 120_000);

  it("US2: a transient failure leaves the record untouched and the Component active", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    await run(fx, cfg.id, observed(cert()));
    const before = await certComponent(fx);
    expect((await run(fx, cfg.id, { state: "UNAVAILABLE", reason: "TIMEOUT" })).status).toBe("COMPLETED");
    expect(await certComponent(fx)).toEqual(before);
  });

  it("US3: a new fingerprint updates the record and writes one classified change", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    await run(fx, cfg.id, observed(cert()));
    await run(fx, cfg.id, observed(cert({ fingerprintSha256: "BB", notAfter: "2026-07-01T00:00:00.000Z" })));
    const c = (await certComponent(fx))!;
    const d = c.details as any;
    expect(d.certificate.fingerprintSha256).toBe("BB");
    expect(d.changedAt).toBeTruthy();
    expect(d.previous).toMatchObject({ fingerprintSha256: "AA", classification: "RENEWED" });
    const rows = await changeRows(c.id, "certificate.changed");
    expect(rows).toHaveLength(1);
    expect((rows[0]!.changes as any).classification).toBe("RENEWED");
    expect((rows[0]!.changes as any).before.fingerprintSha256).toBe("AA");
    expect((rows[0]!.changes as any).after.fingerprintSha256).toBe("BB");
  });

  it.each([
    ["ISSUER_CHANGED", { issuer: "CN=Other CA" }],
    ["IDENTITY_CHANGED", { subject: "CN=evil.example.com", sans: ["evil.example.com"] }],
  ] as const)("US3: classifies %s", async (expected, over) => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    await run(fx, cfg.id, observed(cert()));
    await run(fx, cfg.id, observed(cert({ fingerprintSha256: "CC", ...over })));
    const rows = await changeRows((await certComponent(fx))!.id, "certificate.changed");
    expect((rows[0]!.changes as any).classification).toBe(expected);
  });

  it("US3: TLS going away raises TLS_REMOVED once and keeps the Component", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    await run(fx, cfg.id, observed(cert()));
    await run(fx, cfg.id, { state: "TLS_ABSENT" });
    await run(fx, cfg.id, { state: "TLS_ABSENT" });
    const c = (await certComponent(fx))!;
    expect(c.lifecycle).toBe("ACTIVE");
    expect((c.details as any).tlsAbsent).toBe(true);
    const rows = await changeRows(c.id, "certificate.changed");
    expect(rows).toHaveLength(1);
    expect((rows[0]!.changes as any).classification).toBe("TLS_REMOVED");
  });

  it("US4: a stored scope with no tracking keys still gets the dependency edge by default; importDeclaredEdges:false opts out", async () => {
    const legacy = newFixture();
    const legacyCfg = await createConfig(legacy); // scope has neither trackTlsCertificate nor importDeclaredEdges
    await run(legacy, legacyCfg.id, observed(cert()));
    const profile = await testDb.db.selectFrom("components").select("id").where("externalId", "=", legacy.componentKey).executeTakeFirstOrThrow();
    const certC = (await certComponent(legacy))!;
    expect(await testDb.db.selectFrom("component_depends_on_component").selectAll().where("parentId", "=", profile.id).where("childId", "=", certC.id).execute()).toHaveLength(1);

    const optOut = newFixture();
    const optOutCfg = await createConfig(optOut, { importDeclaredEdges: false });
    await run(optOut, optOutCfg.id, observed(cert()));
    const p2 = await testDb.db.selectFrom("components").select("id").where("externalId", "=", optOut.componentKey).executeTakeFirstOrThrow();
    const c2 = (await certComponent(optOut))!;
    expect(c2).toBeDefined();
    expect(await testDb.db.selectFrom("component_depends_on_component").selectAll().where("parentId", "=", p2.id).where("childId", "=", c2.id).execute()).toHaveLength(0);
  });
});
