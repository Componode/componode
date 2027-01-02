import { describe, it, expect, afterAll, beforeAll, vi } from "vitest";
import { uuidv7 } from "uuidv7";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import {
  loginAs, SESSION_COOKIE_NAME, csrfCookie, csrfHeader,
  createPersonInDb, createSessionInDb,
} from "../helpers/api.js";

const detailsOf = (over: Record<string, unknown> = {}) => ({
  endpoint: { instanceKey: uuidv7(), url: "https://shop.example.com" },
  certificate: {
    fingerprintSha256: "BB", subject: "CN=shop.example.com", issuer: "CN=Good CA",
    sans: ["shop.example.com"], serialNumber: "01",
    notBefore: "2026-01-01T00:00:00.000Z", notAfter: "2026-07-01T00:00:00.000Z",
    keyType: "ec", keyBits: 256, signatureAlgorithm: "ecdsa-with-SHA256",
    trusted: true, authorizationError: null, issuerChain: [],
  },
  tlsAbsent: false,
  observedAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

describe("certificate Needs-attention + acknowledge (spec 096, ADR-137)", () => {
  let testDb: TestDb;
  let app: any;
  let admin: string | undefined;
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
    admin = await loginAs(app, "admin", "admin-password-123");
  }, 120_000);
  afterAll(async () => {
    if (app) await app.close();
    if (testDb) await testDb.cleanup();
    if (savedUrl !== undefined) process.env.DATABASE_URL = savedUrl;
    vi.resetModules();
  });

  async function insertComponent(opts: { category?: string; resourceType?: string; details?: unknown; lifecycle?: string; name?: string } = {}) {
    const id = uuidv7();
    const slug = `c-${id.slice(-12)}`;
    await testDb.db.insertInto("components").values({
      id, name: opts.name ?? "Shop — PRODUCTION certificate", slug,
      category: opts.category ?? "CERTIFICATE", provider: "WEB_URL",
      resourceType: opts.resourceType ?? "tls:certificate",
      lifecycle: opts.lifecycle ?? "ACTIVE", externalId: `${slug}:tls`,
      details: (opts.details ?? null) as any,
    } as any).execute();
    return { id, slug };
  }
  const post = (id: string, session = admin) => app.inject({
    method: "POST", url: `/api/v1/components/${id}/certificate/acknowledge`,
    cookies: { [SESSION_COOKIE_NAME]: session, ...csrfCookie }, headers: csrfHeader,
  });
  const attention = async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/dashboard/attention?pageSize=100", cookies: { [SESSION_COOKIE_NAME]: admin } });
    expect(res.statusCode).toBe(200);
    return (JSON.parse(res.payload).data as any[]).filter((a) => a.kind === "CERTIFICATE_CHANGED");
  };

  it("lists a changed, unacknowledged certificate with label, detail, href and time", async () => {
    const c = await insertComponent({
      details: detailsOf({
        changedAt: "2026-12-10T08:00:00.000Z",
        previous: { fingerprintSha256: "AA", issuer: "CN=Good CA", notAfter: "2026-04-01T00:00:00.000Z", classification: "ISSUER_CHANGED" },
      }),
    });
    const items = (await attention()).filter((i) => i.href === `/components/${c.slug}`);
    expect(items).toHaveLength(1);
    expect(items[0].label).toBe("Shop — PRODUCTION certificate");
    expect(items[0].detail).toMatch(/^Issuer changed/);
    expect(items[0].at).toBe("2026-12-10T08:00:00.000Z");
  });

  it("omits baseline-only, acknowledged, and RETIRED certificates and non-certificate components", async () => {
    const baseline = await insertComponent({ details: detailsOf() });
    const acked = await insertComponent({ details: detailsOf({ changedAt: "2026-12-10T08:00:00.000Z", acknowledgedAt: "2026-12-11T08:00:00.000Z" }) });
    const retired = await insertComponent({ lifecycle: "RETIRED", details: detailsOf({ changedAt: "2026-12-10T08:00:00.000Z" }) });
    const other = await insertComponent({ category: "API", resourceType: "api:url", details: detailsOf({ changedAt: "2026-12-10T08:00:00.000Z" }) });
    const hrefs = (await attention()).map((i) => i.href);
    for (const c of [baseline, acked, retired, other]) expect(hrefs).not.toContain(`/components/${c.slug}`);
  });

  it("re-raises when changedAt moves past acknowledgedAt", async () => {
    const c = await insertComponent({ details: detailsOf({ changedAt: "2026-12-12T08:00:00.000Z", acknowledgedAt: "2026-12-11T08:00:00.000Z" }) });
    expect((await attention()).map((i) => i.href)).toContain(`/components/${c.slug}`);
  });

  describe("POST /components/:id/certificate/acknowledge", () => {
    it("sets acknowledgedAt, writes an audit record, clears the entry, and is idempotent", async () => {
      const c = await insertComponent({ details: detailsOf({ changedAt: "2026-12-10T08:00:00.000Z" }) });
      expect((await attention()).map((i) => i.href)).toContain(`/components/${c.slug}`);
      const res = await post(c.id);
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.payload);
      expect(body.component.id).toBe(c.id);
      expect(body.component.details.acknowledgedAt).toBeTruthy();
      const rows = await testDb.db.selectFrom("entity_changes").selectAll().where("entityId", "=", c.id).where("action", "=", "certificate.acknowledged").execute();
      expect(rows).toHaveLength(1);
      expect((await attention()).map((i) => i.href)).not.toContain(`/components/${c.slug}`);
      const again = await post(c.id);
      expect(again.statusCode).toBe(200);
      const rows2 = await testDb.db.selectFrom("entity_changes").select("id").where("entityId", "=", c.id).where("action", "=", "certificate.acknowledged").execute();
      expect(rows2).toHaveLength(1); // idempotent: no duplicate audit
    });

    it("404s for a component that is not a certificate component", async () => {
      const c = await insertComponent({ category: "API", resourceType: "api:url", details: {} });
      const res = await post(c.id);
      expect(res.statusCode).toBe(404);
      expect(JSON.parse(res.payload).code).toBe("NOT_FOUND");
    });

    it("404s for an unknown id and 400s on a malformed id", async () => {
      expect((await post(uuidv7())).statusCode).toBe(404);
      expect((await post("not-a-uuid")).statusCode).toBe(400);
    });

    it("rejects a viewer (403) and an anonymous caller (401)", async () => {
      const c = await insertComponent({ details: detailsOf({ changedAt: "2026-12-10T08:00:00.000Z" }) });
      const viewerId = await createPersonInDb(testDb.db as any, { username: "viewer-cert", role: "VIEWER" });
      const { token } = await createSessionInDb(testDb.db as any, viewerId);
      const forbidden = await post(c.id, token);
      expect(forbidden.statusCode).toBe(403);
      const anon = await app.inject({ method: "POST", url: `/api/v1/components/${c.id}/certificate/acknowledge`, cookies: csrfCookie, headers: csrfHeader });
      expect(anon.statusCode).toBe(401);
    });

    it("rejects a request body with unknown fields", async () => {
      const c = await insertComponent({ details: detailsOf({ changedAt: "2026-12-10T08:00:00.000Z" }) });
      const res = await app.inject({
        method: "POST", url: `/api/v1/components/${c.id}/certificate/acknowledge`,
        cookies: { [SESSION_COOKIE_NAME]: admin, ...csrfCookie }, headers: csrfHeader, payload: { sneaky: true },
      });
      expect(res.statusCode).toBe(400);
    });
  });
});
