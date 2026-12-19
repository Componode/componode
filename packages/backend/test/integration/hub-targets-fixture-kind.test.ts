import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { sql } from "kysely";
import { z } from "zod";
import { uuidv7 } from "uuidv7";
import { registerHubTargetKind } from "@componode/core";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { loginAs, SESSION_COOKIE_NAME, csrfCookie, csrfHeader } from "../helpers/api.js";

// Spec 107 / ADR-139 — extensibility proof. A kind that exists ONLY in this
// test (registry entry + importer manifest + CHECK-widening) runs the whole
// lifecycle through the canonical /hub-targets API with no production change.

const FIXTURE_MANIFEST = {
  name: "fixture-hypervisor",
  version: "1.0.0",
  targetRefKey: "targetId",
  targetKind: "TEST_FIXTURE",
  targetProfileSchema: z.object({ host: z.string().min(1), tokenKey: z.string().optional() }).strict(),
  secrets: [{ key: "apiToken", label: "API token", required: true }],
};
const testSecrets = vi.fn(async () => ({ ok: true }));

vi.mock("../../src/services/importer-registry.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/services/importer-registry.js")>();
  return {
    ...actual,
    getManifest: vi.fn(async (name: string) => (name === "fixture-hypervisor" ? FIXTURE_MANIFEST : actual.getManifest(name))),
    getImporter: vi.fn(async (name: string) => (name === "fixture-hypervisor" ? { testSecrets } : actual.getImporter(name))),
  };
});

registerHubTargetKind({
  kind: "TEST_FIXTURE",
  label: "Fixture hypervisor",
  importerName: "fixture-hypervisor",
  entityType: "test_fixture_target",
  testRequiresConfig: false,
  capabilities: { probe: false },
});

describe("fixture target kind lifecycle (spec 107, SC-003)", () => {
  let testDb: TestDb | null = null;
  let app: any;
  let session: string | undefined;
  let savedUrl: string | undefined;

  beforeEach(async () => {
    savedUrl = process.env.DATABASE_URL;
    testDb = await startTestDb();
    // Stand-in for a real kind's migration: widen the CHECK.
    await sql`ALTER TABLE hub_targets DROP CONSTRAINT hub_targets_kind_check`.execute(testDb.db);
    await sql`ALTER TABLE hub_targets ADD CONSTRAINT hub_targets_kind_check CHECK ("kind" IN ('DOCKER','OPENSHIFT','TEST_FIXTURE'))`.execute(testDb.db);
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    process.env.BOOTSTRAP_ADMIN_USERNAME = "admin";
    process.env.BOOTSTRAP_ADMIN_PASSWORD = "admin-password-123";
    vi.resetModules();
    const core = await import("@componode/core");
    core.registerHubTargetKind({
      kind: "TEST_FIXTURE", label: "Fixture hypervisor", importerName: "fixture-hypervisor",
      entityType: "test_fixture_target", testRequiresConfig: false, capabilities: { probe: false },
    });
    const { bootstrapAdmin } = await import("../../src/services/bootstrap-service.js");
    await bootstrapAdmin();
    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();
    session = await loginAs(app, "admin", "admin-password-123");
  });
  afterEach(async () => {
    if (app) await app.close();
    if (testDb) await testDb.cleanup();
    if (savedUrl !== undefined) process.env.DATABASE_URL = savedUrl;
    vi.resetModules();
  });

  const call = (method: string, url: string, payload?: unknown) =>
    app.inject({ method, url: `/api/v1${url}`, cookies: { [SESSION_COOKIE_NAME]: session, ...csrfCookie }, headers: csrfHeader, payload });

  it("runs create → list → read → edit → disable/enable → test → delete with kind-named audit", async () => {
    const kinds = (await call("GET", "/hub-targets/kinds")).json().kinds;
    const fx = kinds.find((k: any) => k.kind === "TEST_FIXTURE");
    expect(fx).toMatchObject({ label: "Fixture hypervisor", importerName: "fixture-hypervisor" });
    expect(fx.profileSchema.properties.host).toBeTruthy();

    const bad = await call("POST", "/hub-targets", { kind: "TEST_FIXTURE", targetId: "hv1", label: "HV", profile: { host: "" } });
    expect(bad.statusCode).toBe(400);
    const created = await call("POST", "/hub-targets", { kind: "TEST_FIXTURE", targetId: "hv1", label: "HV", profile: { host: "pve.example.com" } });
    expect(created.statusCode).toBe(201);
    const t = created.json().target;
    expect(t).toMatchObject({ kind: "TEST_FIXTURE", targetId: "hv1", enabled: true });

    expect((await call("GET", "/hub-targets?kind=TEST_FIXTURE")).json().data).toHaveLength(1);
    expect((await call("GET", "/hub-targets")).json().data.map((x: any) => x.targetId)).toContain("hv1");
    expect((await call("GET", `/hub-targets/${t.id}`)).json()).toMatchObject({ usage: { configCount: 0 } });
    // No per-kind alias exists for a kind added through the registry.
    expect((await call("GET", "/test-fixture-targets")).statusCode).toBe(404);
    // Built-in alias APIs never expose it.
    expect((await call("GET", `/docker-targets/${t.id}`)).statusCode).toBe(404);

    expect((await call("PATCH", `/hub-targets/${t.id}`, { label: "HV2" })).json().target.label).toBe("HV2");
    expect((await call("POST", `/hub-targets/${t.id}/disable`)).json().target.enabled).toBe(false);
    expect((await call("POST", `/hub-targets/${t.id}/enable`)).json().target.enabled).toBe(true);

    const tested = await call("POST", `/hub-targets/${t.id}/test`, {});
    expect(tested.json()).toMatchObject({ ok: true });
    expect(testSecrets).toHaveBeenCalled();
    const probe = await call("POST", "/hub-targets/probe", { kind: "TEST_FIXTURE", profile: { host: "x" } });
    expect(probe.statusCode).toBe(400);

    expect((await call("DELETE", `/hub-targets/${t.id}`)).statusCode).toBe(204);

    const audit = await testDb!.db.selectFrom("entity_changes").select(["entityType", "action"]).where("entityId", "=", t.id).execute();
    expect(audit.every((r) => r.entityType === "test_fixture_target")).toBe(true);
    expect(audit.map((r) => r.action)).toEqual(expect.arrayContaining(["created", "updated", "disabled", "enabled", "tested", "deleted"]));
  });

  it("the generic save-time check selects the fixture target and requires the manifest's secrets", async () => {
    const svc = await import("../../src/services/hub-target-service.js");
    await call("POST", "/hub-targets", { kind: "TEST_FIXTURE", targetId: "hv2", label: "HV", profile: { host: "pve.example.com" } });
    await expect(svc.assertHubTargetConfig("fixture-hypervisor", { targetId: "hv2" }, [])).rejects.toMatchObject({ code: "CREDENTIAL_MISSING_KEY" });
    const cid = uuidv7();
    await testDb!.db.insertInto("credentials").values({
      id: cid, slug: "fx", label: "fx", status: "ACTIVE", kind: "STORED", encryptedPayload: "x", keyVersion: 1,
      keyHints: JSON.stringify({ apiToken: "…" }), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    } as never).execute();
    await expect(svc.assertHubTargetConfig("fixture-hypervisor", { targetId: "hv2" }, [cid])).resolves.toBeUndefined();
    await expect(svc.assertHubTargetConfig("fixture-hypervisor", { targetId: "missing" }, [cid])).rejects.toMatchObject({ code: "TARGET_NOT_FOUND" });
  });
});
