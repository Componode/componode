import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { uuidv7 } from "uuidv7";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { loginAs, SESSION_COOKIE_NAME, csrfCookie, csrfHeader } from "../helpers/api.js";

// Spec 107 / ADR-139 — canonical /hub-targets management API, kinds endpoint,
// alias interop, and the generic save-time config check.

const EP = "https://api.prod.example.com:6443";
const DOCKER_PROFILE = { transport: "socket", path: "/var/run/docker.sock" };

describe("generic hub target API (spec 107)", () => {
  let testDb: TestDb | null = null;
  let app: any;
  let adminSession: string | undefined;
  let savedUrl: string | undefined;

  beforeEach(async () => {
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
    app = await buildApp();
    await app.ready();
    adminSession = await loginAs(app, "admin", "admin-password-123");
  });
  afterEach(async () => {
    if (app) await app.close();
    if (testDb) await testDb.cleanup();
    if (savedUrl !== undefined) process.env.DATABASE_URL = savedUrl;
    vi.resetModules();
  });

  const authed = (payload?: unknown) => ({
    cookies: { [SESSION_COOKIE_NAME]: adminSession, ...csrfCookie },
    headers: csrfHeader,
    payload,
  });
  const call = (method: string, url: string, payload?: unknown) => app.inject({ method, url: `/api/v1${url}`, ...authed(payload) });
  const createDocker = (over: Record<string, unknown> = {}) =>
    call("POST", "/hub-targets", { kind: "DOCKER", targetId: "dk", label: "Dock", profile: DOCKER_PROFILE, ...over });
  const createOs = (over: Record<string, unknown> = {}) =>
    call("POST", "/hub-targets", { kind: "OPENSHIFT", targetId: "os", label: "Prod", profile: { endpoint: EP }, ...over });

  it("alias parity: Docker detail has no usage, OpenShift detail has usage; per-kind lists never mix kinds", async () => {
    const d = (await createDocker()).json().target;
    const o = (await createOs()).json().target;
    expect((await call("GET", `/docker-targets/${d.id}`)).json()).toEqual({ target: expect.objectContaining({ id: d.id }) });
    expect((await call("GET", `/openshift-targets/${o.id}`)).json()).toMatchObject({ usage: { configCount: 0 } });
    expect((await call("GET", "/docker-targets")).json().data.map((t: any) => t.kind)).toEqual(["DOCKER"]);
    expect((await call("GET", "/openshift-targets")).json().data.map((t: any) => t.kind)).toEqual(["OPENSHIFT"]);
    for (const [path, other] of [["docker-targets", o.id], ["openshift-targets", d.id]] as const) {
      expect((await call("GET", `/${path}/${other}`)).statusCode).toBe(404);
      expect((await call("PATCH", `/${path}/${other}`, { label: "x" })).statusCode).toBe(404);
      expect((await call("POST", `/${path}/${other}/disable`)).statusCode).toBe(404);
      expect((await call("DELETE", `/${path}/${other}`)).statusCode).toBe(404);
    }
    // OpenShift alias test body requires configId; the canonical API makes it optional.
    expect((await call("POST", `/openshift-targets/${o.id}/test`, {})).statusCode).toBe(400);
    expect((await call("POST", `/hub-targets/${o.id}/test`, {})).statusCode).toBe(200);
    // Docker alias probe is still served.
    expect((await call("POST", "/docker-targets/probe", { profile: { transport: "bogus" } })).statusCode).toBe(400);
  });

  it("lists registered kinds with capabilities and profile JSON Schema", async () => {
    const res = await call("GET", "/hub-targets/kinds");
    expect(res.statusCode).toBe(200);
    const kinds = res.json().kinds;
    const byKind = Object.fromEntries(kinds.map((k: any) => [k.kind, k]));
    expect(byKind.DOCKER).toMatchObject({ label: "Docker", importerName: "docker", testRequiresConfig: false, capabilities: { probe: true } });
    expect(byKind.OPENSHIFT).toMatchObject({ label: "OpenShift", importerName: "openshift", testRequiresConfig: true, capabilities: { probe: false } });
    expect(byKind.OPENSHIFT.profileSchema.properties.endpoint).toBeTruthy();
    expect(byKind.DOCKER.profileSchema).toBeTruthy();
  });

  it("creates each kind, reads it with usage, and shows it through the matching alias", async () => {
    const d = await createDocker();
    const o = await createOs();
    expect(d.statusCode).toBe(201);
    expect(o.statusCode).toBe(201);
    expect(d.json().target).toMatchObject({ kind: "DOCKER", targetId: "dk", enabled: true });
    expect(o.json().target).toMatchObject({ kind: "OPENSHIFT", targetId: "os", profile: { endpoint: EP } });

    const got = await call("GET", `/hub-targets/${o.json().target.id}`);
    expect(got.json()).toMatchObject({ target: { id: o.json().target.id }, usage: { configCount: 0 } });
    expect((await call("GET", `/docker-targets/${d.json().target.id}`)).statusCode).toBe(200);
    expect((await call("GET", `/openshift-targets/${o.json().target.id}`)).statusCode).toBe(200);
    expect((await call("GET", `/docker-targets/${o.json().target.id}`)).statusCode).toBe(404);

    const all = await call("GET", "/hub-targets");
    expect(all.json().data.map((t: any) => t.targetId).sort()).toEqual(["dk", "os"]);
    const onlyOs = await call("GET", "/hub-targets?kind=OPENSHIFT");
    expect(onlyOs.json().data.map((t: any) => t.targetId)).toEqual(["os"]);
  });

  it("rejects an invalid profile, an unknown kind, a missing kind and a targetId reused across kinds", async () => {
    const badProfile = await createOs({ profile: { endpoint: "http://insecure" } });
    expect(badProfile.statusCode).toBe(400);
    expect(badProfile.json().code).toBe("VALIDATION_FAILED");
    const unknown = await createDocker({ kind: "NOMAD" });
    expect(unknown.statusCode).toBe(400);
    const noKind = await call("POST", "/hub-targets", { targetId: "x", label: "x", profile: {} });
    expect(noKind.statusCode).toBe(400);
    expect((await createDocker({ targetId: "shared" })).statusCode).toBe(201);
    const dup = await createOs({ targetId: "shared" });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe("CONFLICT");
  });

  it("PATCH edits label/description only; enable/disable toggle; delete removes", async () => {
    const t = (await createOs()).json().target;
    const ok = await call("PATCH", `/hub-targets/${t.id}`, { label: "Renamed", description: "d" });
    expect(ok.json().target).toMatchObject({ label: "Renamed", description: "d" });
    for (const body of [{ profile: {} }, { targetId: "x" }, { kind: "DOCKER" }]) {
      expect((await call("PATCH", `/hub-targets/${t.id}`, body)).statusCode).toBe(400);
    }
    expect((await call("POST", `/hub-targets/${t.id}/disable`)).json().target.enabled).toBe(false);
    expect((await call("POST", `/hub-targets/${t.id}/enable`)).json().target.enabled).toBe(true);
    expect((await call("DELETE", `/hub-targets/${t.id}`)).statusCode).toBe(204);
    expect((await call("GET", `/hub-targets/${t.id}`)).statusCode).toBe(404);
    expect((await call("PATCH", `/hub-targets/${uuidv7()}`, { label: "x" })).statusCode).toBe(404);
  });

  it("test: OpenShift without a config reports a resolution failure; Docker socket needs none", async () => {
    const o = (await createOs()).json().target;
    const r = await call("POST", `/hub-targets/${o.id}/test`, {});
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ ok: false, error: "TARGET_RESOLUTION_FAILED" });
    expect((await call("POST", `/hub-targets/${o.id}/test`, { configId: "nope" })).statusCode).toBe(400);
    expect((await call("POST", `/hub-targets/${uuidv7()}/test`, {})).statusCode).toBe(404);
  });

  it("probe is capability-gated and validated", async () => {
    const os = await call("POST", "/hub-targets/probe", { kind: "OPENSHIFT", profile: { endpoint: EP } });
    expect(os.statusCode).toBe(400);
    expect(os.json().code).toBe("VALIDATION_FAILED");
    const unknown = await call("POST", "/hub-targets/probe", { kind: "NOMAD", profile: {} });
    expect(unknown.statusCode).toBe(400);
    const bothSecrets = await call("POST", "/hub-targets/probe", { kind: "DOCKER", profile: DOCKER_PROFILE, secrets: { a: "b" }, credentialId: uuidv7() });
    expect(bothSecrets.statusCode).toBe(400);
    const badProfile = await call("POST", "/hub-targets/probe", { kind: "DOCKER", profile: { transport: "bogus" } });
    expect(badProfile.statusCode).toBe(400);
  });

  it("writes audit entries named for each kind", async () => {
    const d = (await createDocker()).json().target;
    const o = (await createOs()).json().target;
    const rows = await testDb!.db.selectFrom("entity_changes").select(["entityType", "entityId", "action"]).execute();
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ entityType: "docker_target", entityId: d.id, action: "created" }),
      expect.objectContaining({ entityType: "openshift_target", entityId: o.id, action: "created" }),
    ]));
  });

  it("enforces ADMIN-only permissions and authentication on the canonical routes", async () => {
    const anon = await app.inject({ method: "GET", url: "/api/v1/hub-targets/kinds" });
    expect(anon.statusCode).toBe(401);
    const anonCreate = await app.inject({ method: "POST", url: "/api/v1/hub-targets", payload: {} });
    expect([401, 403]).toContain(anonCreate.statusCode);
  });

  it("deleting a target in use is refused (TARGET_IN_USE)", async () => {
    const o = (await createOs()).json().target;
    await testDb!.db.insertInto("importer_configs").values({
      id: uuidv7(), importerName: "openshift", label: "cfg", scope: JSON.stringify({ targetId: "os" }),
      enabled: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    } as never).execute();
    const del = await call("DELETE", `/hub-targets/${o.id}`);
    expect(del.statusCode).toBe(409);
    expect(del.json().code).toBe("TARGET_IN_USE");
  });
});

describe("assertHubTargetConfig (spec 107)", () => {
  let testDb: TestDb | null = null;
  let savedUrl: string | undefined;
  let svc: typeof import("../../src/services/hub-target-service.js");

  beforeEach(async () => {
    savedUrl = process.env.DATABASE_URL;
    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    vi.resetModules();
    svc = await import("../../src/services/hub-target-service.js");
  });
  afterEach(async () => {
    if (testDb) await testDb.cleanup();
    if (savedUrl !== undefined) process.env.DATABASE_URL = savedUrl;
    vi.resetModules();
  });

  const now = () => new Date().toISOString();
  async function target(kind: "DOCKER" | "OPENSHIFT", targetId: string, profile: object, enabled = true) {
    await testDb!.db.insertInto("hub_targets").values({
      id: uuidv7(), kind, targetId, label: targetId, description: null, profile: JSON.stringify(profile),
      enabled, createdAt: now(), updatedAt: now(),
    } as never).execute();
  }
  async function cred(keys: string[]) {
    const id = uuidv7();
    await testDb!.db.insertInto("credentials").values({
      id, slug: `c-${id.slice(-8)}`, label: "c", status: "ACTIVE", kind: "STORED", encryptedPayload: "x",
      keyVersion: 1, keyHints: JSON.stringify(Object.fromEntries(keys.map((k) => [k, "…"]))),
      createdAt: now(), updatedAt: now(),
    } as never).execute();
    return id;
  }

  it("Docker: a target is required and must exist, be enabled and be Docker", async () => {
    await expect(svc.assertHubTargetConfig("docker", {}, [])).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_FAILED" });
    await expect(svc.assertHubTargetConfig("docker", { targetId: "nope" }, [])).rejects.toMatchObject({ code: "TARGET_NOT_FOUND" });
    await target("OPENSHIFT", "os", { endpoint: EP });
    await expect(svc.assertHubTargetConfig("docker", { targetId: "os" }, [])).rejects.toMatchObject({ code: "TARGET_NOT_FOUND" });
    await target("DOCKER", "off", DOCKER_PROFILE, false);
    await expect(svc.assertHubTargetConfig("docker", { targetId: "off" }, [])).rejects.toMatchObject({ code: "TARGET_DISABLED" });
    await target("DOCKER", "sock", DOCKER_PROFILE);
    await expect(svc.assertHubTargetConfig("docker", { targetId: "sock" }, [])).resolves.toBeUndefined();
  });

  it("Docker: linked credentials must cover the profile *Key references", async () => {
    await target("DOCKER", "tls", { transport: "tcp", host: "d.example.com", port: 2376, caCertKey: "caCert", clientCertKey: "clientCert", clientKeyKey: "clientKey" });
    await expect(svc.assertHubTargetConfig("docker", { targetId: "tls" }, [])).rejects.toMatchObject({ code: "CREDENTIAL_MISSING_KEY" });
    const all = await cred(["caCert", "clientCert", "clientKey"]);
    await expect(svc.assertHubTargetConfig("docker", { targetId: "tls" }, [all])).resolves.toBeUndefined();
  });

  it("OpenShift: an absent optional target is skipped; a selected one needs the token credential", async () => {
    await expect(svc.assertHubTargetConfig("openshift", { endpoint: EP }, [])).resolves.toBeUndefined();
    await expect(svc.assertHubTargetConfig("openshift", { targetId: 5 as never }, [])).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await target("OPENSHIFT", "os", { endpoint: EP });
    await expect(svc.assertHubTargetConfig("openshift", { targetId: "os" }, [])).rejects.toMatchObject({ code: "CREDENTIAL_MISSING_KEY" });
    await expect(svc.assertHubTargetConfig("openshift", { targetId: "os" }, [await cred(["token"])])).resolves.toBeUndefined();
  });

  it("importers that declare no target reference are not checked", async () => {
    await expect(svc.assertHubTargetConfig("github", { targetId: "whatever" }, [])).resolves.toBeUndefined();
  });
});
