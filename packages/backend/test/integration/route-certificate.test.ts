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

interface Fixture { sourceKey: string; routeKey: string }

/** Route asset + report-only CERTIFICATE asset, as importer-openshift yields them (spec 100). The harness
 *  importer is registered as web-url (its manifest opens the declared-edge gate); the assets are OpenShift-shaped. */
function routeImporter(fx: Fixture, observation: () => CertificateObservation | null) {
  return {
    name: "web-url", version: "2.0.0",
    async *run(_c: Record<string, unknown>, _s: Record<string, string>, context: any) {
      await context.reportSourceIdentity({ externalIdentity: `collection:${fx.sourceKey}` });
      const certId = `${fx.routeKey}:tls`;
      const obs = observation();
      // Mirrors importer-openshift: declared AND unreadable certificates keep the dependency.
      const declares = obs !== null && obs.state !== "NOT_DECLARED";
      const route: DiscoveredAsset = {
        category: "NETWORK", provider: "OPENSHIFT", resourceType: "Route",
        name: "shop/web", externalId: fx.routeKey,
        instances: [{ externalId: `${fx.routeKey}:0`, environment: "PRODUCTION", status: "RUNNING", url: "https://shop.example.com" }],
        ...(obs !== null
          ? { relationships: declares ? [{ type: "DEPENDS_ON" as const, targetExternalId: certId }] : [] }
          : {}),
      };
      yield route;
      if (obs) {
        yield {
          category: "CERTIFICATE", provider: "OPENSHIFT", resourceType: "tls:certificate",
          name: "shop/web certificate", externalId: certId, instances: [], reportOnly: true,
          details: { endpoint: { instanceKey: fx.routeKey, url: "https://shop.example.com" }, observation: obs },
        } as DiscoveredAsset;
      }
    },
  };
}

describe("OpenShift Route certificate tracking through the import run (spec 100, ADR-137 Amendment)", () => {
  let testDb: TestDb;
  let app: any;
  let adminSession: string | undefined;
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
  const newFixture = (): Fixture => ({ sourceKey: uuidv7(), routeKey: uuidv7() });

  async function createConfig(fx: Fixture) {
    const res = await app.inject({
      method: "POST", url: "/api/v1/importer-configs",
      ...authed({ importerName: "web-url", label: `r-${fx.sourceKey.slice(0, 8)}`, scope: { sourceKey: fx.sourceKey } }),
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
      if (["COMPLETED", "FAILED", "CANCELLED", "INTERRUPTED"].includes(run.status)) return run;
      await new Promise((s) => setTimeout(s, 100));
    }
    throw new Error("run did not terminate");
  }
  const run = (fx: Fixture, cfgId: string, obs: CertificateObservation | null) => {
    (getImporter as any).mockResolvedValueOnce(routeImporter(fx, () => obs));
    return runOnce(cfgId);
  };
  const certComponent = (fx: Fixture) =>
    testDb.db.selectFrom("components").selectAll().where("externalId", "=", `${fx.routeKey}:tls`).executeTakeFirst();
  const changeRows = (componentId: string, action: string) =>
    testDb.db.selectFrom("entity_changes").selectAll().where("entityId", "=", componentId).where("action", "=", action).execute();
  const notAssessed = (over: Partial<CertificateSummary> = {}) =>
    cert({ trusted: null, authorizationError: "NOT_ASSESSED", ...over });
  const attention = async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/dashboard/attention?pageSize=100", cookies: { [SESSION_COOKIE_NAME]: adminSession } });
    return (JSON.parse(res.payload).data as any[]).filter((a) => a.kind === "CERTIFICATE_CHANGED");
  };

  it("a Route that never declared a certificate creates no Component and is not an error", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    const r = await run(fx, cfg.id, { state: "NOT_DECLARED" });
    expect(r.status).toBe("COMPLETED");
    expect(await certComponent(fx)).toBeUndefined();
    expect(r.assetsCreated).toBe(1); // the Route only
    const route = await testDb.db.selectFrom("components").select("id").where("externalId", "=", fx.routeKey).executeTakeFirstOrThrow();
    expect(route.id).toBeTruthy();
  });

  it("baselines a declared certificate silently with trust not assessed, and the Route depends on it", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    expect((await run(fx, cfg.id, observed(notAssessed()))).status).toBe("COMPLETED");
    const c = (await certComponent(fx))!;
    expect(c.provider).toBe("OPENSHIFT");
    const d = c.details as any;
    expect(d.certificate.trusted).toBeNull();
    expect(d.certificate.authorizationError).toBe("NOT_ASSESSED");
    expect(d.changedAt).toBeUndefined();
    expect(await changeRows(c.id, "certificate.changed")).toHaveLength(0);

    const route = await testDb.db.selectFrom("components").select("id").where("externalId", "=", fx.routeKey).executeTakeFirstOrThrow();
    const readEdges = () => testDb.db.selectFrom("component_depends_on_component").selectAll()
      .where("parentId", "=", route.id).where("childId", "=", c.id).execute();
    let edges = await readEdges();
    for (let i = 0; i < 50 && edges.length === 0; i++) { await new Promise((r) => setTimeout(r, 100)); edges = await readEdges(); }
    expect(edges).toHaveLength(1);
    expect(edges[0]!.provenance).toBe("IMPORTER");
  });

  it("ten unchanged runs leave the row and history byte-identical", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    await run(fx, cfg.id, observed(notAssessed()));
    const before = await certComponent(fx);
    const auditBefore = await testDb.db.selectFrom("entity_changes").select("id").where("entityId", "=", before!.id).execute();
    for (let i = 0; i < 10; i++) expect((await run(fx, cfg.id, observed(notAssessed()))).status).toBe("COMPLETED");
    expect(await certComponent(fx)).toEqual(before);
    const auditAfter = await testDb.db.selectFrom("entity_changes").select("id").where("entityId", "=", before!.id).execute();
    expect(auditAfter).toHaveLength(auditBefore.length);
  }, 120_000);

  it("an unreadable certificate leaves the stored record untouched", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    await run(fx, cfg.id, observed(notAssessed()));
    const before = await certComponent(fx);
    expect((await run(fx, cfg.id, { state: "UNAVAILABLE", reason: "CERT_UNREADABLE" })).status).toBe("COMPLETED");
    expect(await certComponent(fx)).toEqual(before);
  });

  it("an unreadable certificate keeps the existing Route dependency (run-wide edge pass must not retire it)", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    await run(fx, cfg.id, observed(notAssessed()));
    const route = await testDb.db.selectFrom("components").select("id").where("externalId", "=", fx.routeKey).executeTakeFirstOrThrow();
    const c = (await certComponent(fx))!;
    const edges = () => testDb.db.selectFrom("component_depends_on_component").selectAll()
      .where("parentId", "=", route.id).where("childId", "=", c.id).execute();
    for (let i = 0; i < 50 && (await edges()).length === 0; i++) await new Promise((r) => setTimeout(r, 100));
    expect(await edges()).toHaveLength(1);
    expect((await run(fx, cfg.id, { state: "UNAVAILABLE", reason: "CERT_UNREADABLE" })).status).toBe("COMPLETED");
    await new Promise((r) => setTimeout(r, 500));
    expect(await edges()).toHaveLength(1);
  });

  it("a replaced certificate is classified, audited and surfaced until acknowledged", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    await run(fx, cfg.id, observed(notAssessed()));
    await run(fx, cfg.id, observed(notAssessed({ fingerprintSha256: "BB", notAfter: "2026-07-01T00:00:00.000Z" })));
    const c = (await certComponent(fx))!;
    const rows = await changeRows(c.id, "certificate.changed");
    expect(rows).toHaveLength(1);
    expect((rows[0]!.changes as any).classification).toBe("RENEWED");
    const items = (await attention()).filter((i) => i.href === `/components/${c.slug}`);
    expect(items).toHaveLength(1);
    expect(items[0].detail).toMatch(/^Renewed/);

    const ack = await app.inject({ method: "POST", url: `/api/v1/components/${c.id}/certificate/acknowledge`, ...authed() });
    expect(ack.statusCode).toBeLessThan(300);
    expect((await attention()).filter((i) => i.href === `/components/${c.slug}`)).toHaveLength(0);
  });

  it("a certificate that is no longer declared is classified CERTIFICATE_NOT_DECLARED, kept, raised once, and re-declaring is a normal change", async () => {
    const fx = newFixture();
    const cfg = await createConfig(fx);
    await run(fx, cfg.id, observed(notAssessed()));
    await run(fx, cfg.id, { state: "NOT_DECLARED" });
    await run(fx, cfg.id, { state: "NOT_DECLARED" });
    const c = (await certComponent(fx))!;
    expect(c.lifecycle).toBe("ACTIVE");
    expect((c.details as any).tlsAbsent).toBe(true);
    const rows = await changeRows(c.id, "certificate.changed");
    expect(rows).toHaveLength(1);
    expect((rows[0]!.changes as any).classification).toBe("CERTIFICATE_NOT_DECLARED");
    const items = (await attention()).filter((i) => i.href === `/components/${c.slug}`);
    expect(items).toHaveLength(1);
    expect(items[0].detail).toMatch(/^Certificate no longer declared/);

    await run(fx, cfg.id, observed(notAssessed({ fingerprintSha256: "CC" })));
    const after = await changeRows(c.id, "certificate.changed");
    expect(after).toHaveLength(2);
    expect((await certComponent(fx))!.lifecycle).toBe("ACTIVE");
    expect(((await certComponent(fx))!.details as any).tlsAbsent).toBe(false);
  });
});
