import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { loginAs, SESSION_COOKIE_NAME, csrfCookie, csrfHeader, createPersonInDb, createSessionInDb } from "../helpers/api.js";

const EP = "https://api.prod.example.com:6443";

describe("openshift target management API (spec 104)", () => {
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
  const create = (over: Record<string, unknown> = {}) =>
    app.inject({
      method: "POST",
      url: "/api/v1/openshift-targets",
      ...authed({ targetId: "prod", label: "Prod", profile: { endpoint: EP }, ...over }),
    });

  it("creates an enabled OPENSHIFT target and reads it back with usage", async () => {
    const res = await create();
    expect(res.statusCode).toBe(201);
    const t = res.json().target;
    expect(t).toMatchObject({ kind: "OPENSHIFT", targetId: "prod", label: "Prod", enabled: true, profile: { endpoint: EP } });
    const got = await app.inject({ method: "GET", url: `/api/v1/openshift-targets/${t.id}`, ...authed() });
    expect(got.statusCode).toBe(200);
    expect(got.json().target.id).toBe(t.id);
    expect(got.json().usage).toEqual({ configCount: 0 });
  });

  it.each([
    ["http scheme", { endpoint: "http://api.example.com" }],
    ["userinfo", { endpoint: "https://u:p@api.example.com" }],
    ["query", { endpoint: "https://api.example.com?x=1" }],
    ["malformed", { endpoint: "nope" }],
    ["extra key", { endpoint: EP, tokenKey: "t" }],
  ])("rejects a profile with %s", async (_n, profile) => {
    const res = await create({ profile });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("VALIDATION_FAILED");
    const rows = await testDb!.db.selectFrom("docker_targets").selectAll().execute();
    expect(rows).toHaveLength(0);
  });

  it("rejects a duplicate targetId, including one used by a Docker target", async () => {
    expect((await create()).statusCode).toBe(201);
    const dup = await create({ label: "Other" });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe("CONFLICT");
    const docker = await app.inject({
      method: "POST",
      url: "/api/v1/docker-targets",
      ...authed({ targetId: "shared", label: "d", profile: { transport: "socket", path: "/var/run/docker.sock" } }),
    });
    expect(docker.statusCode).toBe(201);
    expect((await create({ targetId: "shared" })).statusCode).toBe(409);
  });

  it("PATCH edits only label/description; route fields are immutable", async () => {
    const t = (await create()).json().target;
    const ok = await app.inject({ method: "PATCH", url: `/api/v1/openshift-targets/${t.id}`, ...authed({ label: "Renamed", description: "d" }) });
    expect(ok.json().target).toMatchObject({ label: "Renamed", description: "d", profile: { endpoint: EP } });
    for (const body of [{ profile: { endpoint: "https://x.example" } }, { targetId: "x" }, { kind: "DOCKER" }]) {
      const bad = await app.inject({ method: "PATCH", url: `/api/v1/openshift-targets/${t.id}`, ...authed(body) });
      expect(bad.statusCode).toBe(400);
    }
  });

  it("lists with the standard contract and never mixes kinds", async () => {
    await create({ targetId: "alpha", label: "alpha-cluster" });
    await create({ targetId: "beta", label: "beta-cluster", profile: { endpoint: "https://api.beta.example.com" } });
    await app.inject({
      method: "POST",
      url: "/api/v1/docker-targets",
      ...authed({ targetId: "dk", label: "dock", profile: { transport: "socket", path: "/var/run/docker.sock" } }),
    });
    const list = await app.inject({ method: "GET", url: "/api/v1/openshift-targets", ...authed() });
    expect(list.json().data.map((t: any) => t.label)).toEqual(["alpha-cluster", "beta-cluster"]);
    expect(list.json().pagination).toMatchObject({ page: 1, total: 2 });
    const search = await app.inject({ method: "GET", url: "/api/v1/openshift-targets?search=beta", ...authed() });
    expect(search.json().data).toHaveLength(1);
    const sorted = await app.inject({ method: "GET", url: "/api/v1/openshift-targets?sort=targetId&order=desc", ...authed() });
    expect(sorted.json().data.map((t: any) => t.targetId)).toEqual(["beta", "alpha"]);
    expect((await app.inject({ method: "GET", url: "/api/v1/openshift-targets?sort=bogus", ...authed() })).statusCode).toBe(400);

    const dockerList = await app.inject({ method: "GET", url: "/api/v1/docker-targets", ...authed() });
    expect(dockerList.json().data.map((t: any) => t.targetId)).toEqual(["dk"]);
    expect(dockerList.json().data[0].kind).toBe("DOCKER");
  });

  it("treats a target of the other kind as not found", async () => {
    const t = (await create()).json().target;
    const viaDocker = await app.inject({ method: "GET", url: `/api/v1/docker-targets/${t.id}`, ...authed() });
    expect(viaDocker.statusCode).toBe(404);
    expect(viaDocker.json().code).toBe("TARGET_NOT_FOUND");
    const del = await app.inject({ method: "DELETE", url: `/api/v1/docker-targets/${t.id}`, ...authed() });
    expect(del.statusCode).toBe(404);
    const d = (
      await app.inject({
        method: "POST",
        url: "/api/v1/docker-targets",
        ...authed({ targetId: "dk", label: "dock", profile: { transport: "socket", path: "/var/run/docker.sock" } }),
      })
    ).json().target;
    const viaOs = await app.inject({ method: "GET", url: `/api/v1/openshift-targets/${d.id}`, ...authed() });
    expect(viaOs.statusCode).toBe(404);
  });

  it("lists targets of every kind in one combined, filterable list", async () => {
    await create({ targetId: "os-b", label: "B cluster" });
    await create({ targetId: "os-a", label: "A cluster" });
    const dockerRes = await app.inject({
      method: "POST", url: "/api/v1/docker-targets",
      ...authed({ targetId: "dk-1", label: "Local docker", profile: { transport: "socket", path: "/var/run/docker.sock" } }),
    });
    expect(dockerRes.statusCode).toBe(201);
    const list = (q = "") => app.inject({ method: "GET", url: `/api/v1/hub-targets${q}`, ...authed() });

    const all = await list();
    expect(all.statusCode).toBe(200);
    // Sorted by label: A cluster, B cluster, Local docker.
    expect(all.json().data.map((t: any) => [t.kind, t.targetId])).toEqual([["OPENSHIFT", "os-a"], ["OPENSHIFT", "os-b"], ["DOCKER", "dk-1"]]);
    expect(all.json().pagination.total).toBe(3);

    const os = await list("?kind=OPENSHIFT");
    expect(os.json().data.every((t: any) => t.kind === "OPENSHIFT")).toBe(true);
    expect(os.json().pagination.total).toBe(2);
    const dk = await list("?kind=DOCKER");
    expect(dk.json().data.map((t: any) => t.targetId)).toEqual(["dk-1"]);

    const byKind = await list("?sort=kind&order=asc");
    expect(byKind.json().data[0].kind).toBe("DOCKER");
    const search = await list("?search=local");
    expect(search.json().data.map((t: any) => t.targetId)).toEqual(["dk-1"]);

    expect((await list("?kind=NOPE")).statusCode).toBe(400);
    expect((await list("?bogus=1")).statusCode).toBe(400);
  });

  it("refuses non-admins on every verb and anonymous callers", async () => {
    const t = (await create()).json().target;
    const viewerId = await createPersonInDb(testDb!.db, { username: "os-viewer", role: "VIEWER" });
    const { token } = await createSessionInDb(testDb!.db, viewerId);
    const viewer = { cookies: { [SESSION_COOKIE_NAME]: token, ...csrfCookie }, headers: csrfHeader };
    const calls: [string, string, unknown?][] = [
      ["GET", "/api/v1/openshift-targets"],
      ["GET", "/api/v1/hub-targets"],
      ["POST", "/api/v1/openshift-targets", { targetId: "x", label: "x", profile: { endpoint: EP } }],
      ["GET", `/api/v1/openshift-targets/${t.id}`],
      ["PATCH", `/api/v1/openshift-targets/${t.id}`, { label: "x" }],
    ];
    for (const [method, url, payload] of calls) {
      const res = await app.inject({ method, url, ...viewer, payload });
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      const anon = await app.inject({ method, url, cookies: { ...csrfCookie }, headers: csrfHeader, payload });
      expect(anon.statusCode, `anon ${method} ${url}`).toBe(401);
    }
  });
});
