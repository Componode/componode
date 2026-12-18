import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { randomBytes } from "crypto";
import { uuidv7 } from "uuidv7";
import type { DiscoveredAsset } from "@componode/core";

vi.mock("../../src/services/importer-registry.js", async () => {
  const actual = await vi.importActual<any>("../../src/services/importer-registry.js");
  return { ...actual, getImporter: vi.fn() };
});
import { getImporter } from "../../src/services/importer-registry.js";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { loginAs, SESSION_COOKIE_NAME, csrfCookie, csrfHeader } from "../helpers/api.js";

const EP = "https://api.prod.example.com:6443";
const TOKEN_VALUE = "sha256~super-secret-token-value";

function clusterAsset(identity: string): DiscoveredAsset {
  return {
    externalId: `${identity}::cluster`,
    name: "prod-abc",
    category: "CONTAINER_ORCHESTRATION",
    provider: "OPENSHIFT",
    resourceType: "Cluster",
    instances: [{ externalId: `${identity}::cluster`, environment: "OTHER", status: "RUNNING" }],
  };
}

/** Fake OpenShift importer: records `resolveTarget` use and reports a fixed identity. */
function fakeImporter(rec: { resolved: unknown[]; testCalls: unknown[] }, opts: { hang?: boolean } = {}) {
  return {
    name: "openshift",
    version: "1.8.0",
    async *run(config: Record<string, unknown>, _s: Record<string, string>, context: any) {
      if (typeof config.targetId === "string") rec.resolved.push(context.resolveTarget(config.targetId));
      await context.reportSourceIdentity({ externalIdentity: "cid-1" });
      if (opts.hang) {
        await new Promise<void>((resolve) => {
          context.signal.addEventListener("abort", () => resolve());
        });
        return;
      }
      yield clusterAsset("cid-1");
    },
    async testSecrets(secrets: unknown, config: unknown, profile: unknown) {
      rec.testCalls.push({ secrets, config, profile });
      return { ok: true };
    },
  };
}

describe("OpenShift configs selecting a Hub target (spec 104)", () => {
  let testDb: TestDb | null = null;
  let app: any;
  let adminSession: string | undefined;
  let savedUrl: string | undefined;
  let savedKey: string | undefined;
  const rec = { resolved: [] as unknown[], testCalls: [] as unknown[] };

  beforeEach(async () => {
    savedUrl = process.env.DATABASE_URL;
    savedKey = process.env.COMPONODE_SECRETS_KEY;
    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    process.env.BOOTSTRAP_ADMIN_USERNAME = "admin";
    process.env.BOOTSTRAP_ADMIN_PASSWORD = "admin-password-123";
    process.env.COMPONODE_SECRETS_KEY = randomBytes(32).toString("base64");
    vi.resetModules();
    vi.clearAllMocks();
    rec.resolved = [];
    rec.testCalls = [];
    const { resetKeyringCache } = await import("../../src/utils/credential-crypto.js");
    resetKeyringCache();
    const { bootstrapAdmin } = await import("../../src/services/bootstrap-service.js");
    await bootstrapAdmin();
    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();
    adminSession = await loginAs(app, "admin", "admin-password-123");
    vi.mocked(getImporter).mockImplementation(async () => fakeImporter(rec) as any);
  });
  afterEach(async () => {
    if (app) await app.close();
    if (testDb) await testDb.cleanup();
    if (savedUrl !== undefined) process.env.DATABASE_URL = savedUrl;
    if (savedKey !== undefined) process.env.COMPONODE_SECRETS_KEY = savedKey;
    else delete process.env.COMPONODE_SECRETS_KEY;
    vi.resetModules();
  });

  const authed = (payload?: unknown) => ({
    cookies: { [SESSION_COOKIE_NAME]: adminSession, ...csrfCookie },
    headers: csrfHeader,
    payload,
  });
  const post = (url: string, payload?: unknown) => app.inject({ method: "POST", url, ...authed(payload) });
  const createTarget = async (over: Record<string, unknown> = {}) =>
    (await post("/api/v1/openshift-targets", { targetId: "prod", label: "Prod", profile: { endpoint: EP }, ...over })).json().target;
  const createCredential = async (secrets: Record<string, string> = { token: TOKEN_VALUE }) => {
    const res = await post("/api/v1/credentials", { kind: "STORED", label: `c-${uuidv7().slice(-8)}`, secrets });
    expect(res.statusCode).toBe(201);
    return res.json().credential.id as string;
  };
  const createConfig = (scope: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    post("/api/v1/importer-configs", { importerName: "openshift", label: `os-${uuidv7().slice(-6)}`, scope, ...extra });
  async function runOnce(id: string) {
    const res = await post(`/api/v1/importer-configs/${id}/trigger`);
    if (res.statusCode >= 300) return { httpStatus: res.statusCode, body: res.json() };
    const { runId } = res.json();
    for (let i = 0; i < 100; i++) {
      const r = await app.inject({ method: "GET", url: `/api/v1/importer-configs/${id}/runs/${runId}`, cookies: { [SESSION_COOKIE_NAME]: adminSession } });
      const run = r.json().run;
      if (["COMPLETED", "FAILED", "CANCELLED", "INTERRUPTED"].includes(run.status)) return run;
      await new Promise((s) => setTimeout(s, 100));
    }
    throw new Error("run did not terminate");
  }

  describe("save-time validation", () => {
    it("accepts a target + stored token credential", async () => {
      await createTarget();
      const res = await createConfig({ targetId: "prod" }, { credentialIds: [await createCredential()] });
      expect(res.statusCode).toBe(201);
      expect(res.json().config.scope).toEqual({ targetId: "prod" });
    });

    it("rejects a credential that does not cover the token", async () => {
      await createTarget();
      const res = await createConfig({ targetId: "prod" }, { credentialIds: [await createCredential({ caCert: "pem" })] });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe("CREDENTIAL_MISSING_KEY");
    });

    it("rejects unknown, disabled and wrong-kind targets", async () => {
      const cred = await createCredential();
      const unknown = await createConfig({ targetId: "nope" }, { credentialIds: [cred] });
      expect(unknown.statusCode).toBe(404);
      expect(unknown.json().code).toBe("TARGET_NOT_FOUND");

      const t = await createTarget({ targetId: "off" });
      await post(`/api/v1/openshift-targets/${t.id}/disable`);
      const disabled = await createConfig({ targetId: "off" }, { credentialIds: [cred] });
      expect(disabled.statusCode).toBe(409);
      expect(disabled.json().code).toBe("TARGET_DISABLED");

      await post("/api/v1/docker-targets", { targetId: "dk", label: "dock", profile: { transport: "socket", path: "/var/run/docker.sock" } });
      const wrongKind = await createConfig({ targetId: "dk" }, { credentialIds: [cred] });
      expect(wrongKind.statusCode).toBe(404);
      expect(wrongKind.json().code).toBe("TARGET_NOT_FOUND");
    });

    it("rejects both a typed endpoint and a target, and neither", async () => {
      await createTarget();
      const both = await createConfig({ endpoint: EP, targetId: "prod" });
      expect(both.statusCode).toBe(400);
      expect(both.json().code).toBe("VALIDATION_FAILED");
      expect((await createConfig({})).statusCode).toBe(400);
    });

    // Spec 106 / ADR-138 Amendment 11: an Agent-bound config selects an ID from
    // the Agent's own registry; the Hub validates its shape only.
    async function insertAgent() {
      const id = uuidv7();
      const now = new Date().toISOString();
      await testDb!.db
        .insertInto("import_agents")
        .values({ id, name: `agent-${id.slice(-6)}`, allowedImporters: JSON.stringify([]), revokedAt: null, createdAt: now, updatedAt: now })
        .execute();
      return id;
    }
    const agentCredential = async () => {
      const res = await post("/api/v1/credentials", { kind: "AGENT_MANAGED", label: `am-${uuidv7().slice(-6)}`, secretRefMap: { token: { env: "OS_TOKEN" } } });
      expect(res.statusCode, JSON.stringify(res.json())).toBe(201);
      return res.json().credential.id as string;
    };

    it("accepts an Agent-bound config selecting an Agent registry ID, with no Hub target needed", async () => {
      const agentId = await insertAgent();
      const res = await createConfig({ targetId: "agent-only-id" }, { agentId, credentialIds: [await agentCredential()] });
      expect(res.statusCode, JSON.stringify(res.json())).toBe(201);
      expect(res.json().config.scope).toEqual({ targetId: "agent-only-id" });
      expect(res.json().config.agentId).toBe(agentId);
    });

    it("still rejects an Agent-bound config carrying both, neither, or an invalid ID", async () => {
      const agentId = await insertAgent();
      const credentialIds = [await agentCredential()];
      for (const scope of [{ endpoint: EP, targetId: "x" }, {}, { targetId: "" }, { targetId: "a".repeat(201) }]) {
        const res = await createConfig(scope, { agentId, credentialIds });
        expect(res.statusCode, JSON.stringify(scope)).toBe(400);
        expect(res.json().code).toBe("VALIDATION_FAILED");
      }
    });

    it("does not consult the Hub registry for an Agent-bound ID, even when the same ID is a disabled Hub target", async () => {
      const t = await createTarget({ targetId: "shared-id" });
      await post(`/api/v1/openshift-targets/${t.id}/disable`);
      const agentId = await insertAgent();
      const res = await createConfig({ targetId: "shared-id" }, { agentId, credentialIds: [await agentCredential()] });
      expect(res.statusCode, JSON.stringify(res.json())).toBe(201);
    });

    it("keeps the Hub-run target checks when an Agent-bound config switches back to the Hub", async () => {
      const agentId = await insertAgent();
      const created = await createConfig({ targetId: "ghost" }, { agentId, credentialIds: [await agentCredential()] });
      expect(created.statusCode).toBe(201);
      const res = await app.inject({
        method: "PATCH",
        url: `/api/v1/importer-configs/${created.json().config.id}`,
        ...authed({ agentId: null, secretRefs: [], credentialIds: [await createCredential()] }),
      });
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe("TARGET_NOT_FOUND");
    });

    it("keeps accepting address-carrying configs unchanged", async () => {
      expect((await createConfig({ endpoint: EP }, { credentialIds: [await createCredential()] })).statusCode).toBe(201);
    });
  });

  describe("delete versus save race (SC-007)", () => {
    it("never leaves a configuration pointing at a deleted target", async () => {
      for (let i = 0; i < 3; i++) {
        const t = await createTarget({ targetId: `race-${i}` });
        const credentialIds = [await createCredential()];
        const [del, cfg] = await Promise.all([
          app.inject({ method: "DELETE", url: `/api/v1/openshift-targets/${t.id}`, ...authed() }),
          createConfig({ targetId: `race-${i}` }, { credentialIds }),
        ]);
        // Exactly one side wins: a saved config blocks the delete, or the delete makes the save fail.
        expect(del.statusCode === 204 && cfg.statusCode < 300).toBe(false);
        if (cfg.statusCode < 300) expect(del.statusCode).toBe(409);
      }
    });
  });

  describe("regression: kinds stay separate (US5)", () => {
    it("a Docker config cannot select an OpenShift target", async () => {
      await createTarget({ targetId: "os-only" });
      const res = await post("/api/v1/importer-configs", { importerName: "docker", label: "d", scope: { targetId: "os-only" } });
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe("TARGET_NOT_FOUND");
    });

    it("an OpenShift target does not appear in, or block, Docker target management", async () => {
      const t = await createTarget({ targetId: "os-only" });
      const dockerList = await app.inject({ method: "GET", url: "/api/v1/docker-targets", ...authed() });
      expect(dockerList.json().data).toHaveLength(0);
      expect((await post(`/api/v1/docker-targets/${t.id}/disable`)).statusCode).toBe(404);
      expect((await post(`/api/v1/docker-targets/${t.id}/test`, {})).statusCode).toBe(404);
      const still = await app.inject({ method: "GET", url: `/api/v1/openshift-targets/${t.id}`, ...authed() });
      expect(still.json().target.enabled).toBe(true);
    });
  });

  describe("runs", () => {
    it("resolves the registered endpoint and shares the Source with an address-carrying config", async () => {
      await createTarget();
      const cred = await createCredential();
      const viaTarget = (await createConfig({ targetId: "prod" }, { credentialIds: [cred] })).json().config;
      const run1 = await runOnce(viaTarget.id);
      expect(run1.status).toBe("COMPLETED");
      expect(rec.resolved).toEqual([{ endpoint: EP }]);

      const viaAddress = (await createConfig({ endpoint: EP }, { credentialIds: [cred] })).json().config;
      expect((await runOnce(viaAddress.id)).status).toBe("COMPLETED");
      expect(rec.resolved).toHaveLength(1); // address-carrying run never resolves a target

      const sources = await testDb!.db.selectFrom("importer_sources").selectAll().execute();
      expect(sources).toHaveLength(1);
      const comps = await testDb!.db.selectFrom("components").selectAll().where("externalId", "=", "cid-1::cluster").execute();
      expect(comps).toHaveLength(1);
      expect(comps[0]!.lifecycle).toBe("ACTIVE");
    });

    it("fails dispatch with TARGET_DISABLED when the target was disabled after save", async () => {
      const t = await createTarget();
      const cfg = (await createConfig({ targetId: "prod" }, { credentialIds: [await createCredential()] })).json().config;
      await post(`/api/v1/openshift-targets/${t.id}/disable`);
      const res = await runOnce(cfg.id);
      expect(res.httpStatus ?? 409).toBe(409);
      const runs = await testDb!.db.selectFrom("import_runs").selectAll().where("configId", "=", cfg.id).execute();
      expect(runs).toHaveLength(1);
      expect(runs[0]).toMatchObject({ status: "FAILED", errorType: "TARGET_DISABLED" });
      expect(rec.resolved).toHaveLength(0);
    });

    it("disabling a target cancels its active Hub run with TARGET_DISABLED", async () => {
      vi.mocked(getImporter).mockImplementation(async () => fakeImporter(rec, { hang: true }) as any);
      const t = await createTarget();
      const cfg = (await createConfig({ targetId: "prod" }, { credentialIds: [await createCredential()] })).json().config;
      const trig = await post(`/api/v1/importer-configs/${cfg.id}/trigger`);
      const { runId } = trig.json();
      for (let i = 0; i < 50 && rec.resolved.length === 0; i++) await new Promise((s) => setTimeout(s, 100));
      expect((await post(`/api/v1/openshift-targets/${t.id}/disable`)).statusCode).toBe(200);
      let run: any;
      for (let i = 0; i < 100; i++) {
        run = (await app.inject({ method: "GET", url: `/api/v1/importer-configs/${cfg.id}/runs/${runId}`, cookies: { [SESSION_COOKIE_NAME]: adminSession } })).json().run;
        if (run.status === "CANCELLED") break;
        await new Promise((s) => setTimeout(s, 100));
      }
      expect(run.status).toBe("CANCELLED");
      expect(run.cancelReason).toBe("TARGET_DISABLED");
      // Re-enable restores normal runs.
      await post(`/api/v1/openshift-targets/${t.id}/enable`);
      vi.mocked(getImporter).mockImplementation(async () => fakeImporter(rec) as any);
      expect((await runOnce(cfg.id)).status).toBe("COMPLETED");
    });
  });

  describe("test, delete and audit", () => {
    it("tests with the config's stored token and a sanitized result", async () => {
      const t = await createTarget();
      const cfg = (await createConfig({ targetId: "prod" }, { credentialIds: [await createCredential()] })).json().config;
      const res = await post(`/api/v1/openshift-targets/${t.id}/test`, { configId: cfg.id });
      expect(res.json()).toEqual({ ok: true });
      expect(rec.testCalls).toHaveLength(1);
      expect(rec.testCalls[0]).toMatchObject({
        secrets: { token: TOKEN_VALUE },
        config: { targetId: "prod" },
        profile: { endpoint: EP },
      });
    });

    it("reports a test against a foreign config, a missing config and a disabled target", async () => {
      const t = await createTarget();
      const other = (await createConfig({ endpoint: EP }, { credentialIds: [await createCredential()] })).json().config;
      expect((await post(`/api/v1/openshift-targets/${t.id}/test`, { configId: other.id })).json())
        .toMatchObject({ ok: false, error: "TARGET_RESOLUTION_FAILED", message: expect.stringContaining("configuration that selects this OpenShift target") });
      expect((await post(`/api/v1/openshift-targets/${t.id}/test`, {})).statusCode).toBe(400);
      await post(`/api/v1/openshift-targets/${t.id}/disable`);
      const cfgId = other.id;
      expect((await post(`/api/v1/openshift-targets/${t.id}/test`, { configId: cfgId })).json())
        .toMatchObject({ ok: false, error: "TARGET_DISABLED" });
      expect(rec.testCalls).toHaveLength(0);
    });

    it("refuses to delete a referenced target and deletes it once free", async () => {
      const t = await createTarget();
      const cfg = (await createConfig({ targetId: "prod" }, { credentialIds: [await createCredential()] })).json().config;
      const detail = await app.inject({ method: "GET", url: `/api/v1/openshift-targets/${t.id}`, ...authed() });
      expect(detail.json().usage).toEqual({ configCount: 1 });
      const blocked = await app.inject({ method: "DELETE", url: `/api/v1/openshift-targets/${t.id}`, ...authed() });
      expect(blocked.statusCode).toBe(409);
      expect(blocked.json().code).toBe("TARGET_IN_USE");
      await app.inject({ method: "DELETE", url: `/api/v1/importer-configs/${cfg.id}`, ...authed() });
      const ok = await app.inject({ method: "DELETE", url: `/api/v1/openshift-targets/${t.id}`, ...authed() });
      expect(ok.statusCode).toBe(204);
    });

    it("audits every lifecycle action without secret material", async () => {
      const t = await createTarget();
      const cfg = (await createConfig({ targetId: "prod" }, { credentialIds: [await createCredential()] })).json().config;
      await app.inject({ method: "PATCH", url: `/api/v1/openshift-targets/${t.id}`, ...authed({ label: "Renamed" }) });
      await post(`/api/v1/openshift-targets/${t.id}/test`, { configId: cfg.id });
      await post(`/api/v1/openshift-targets/${t.id}/disable`);
      await post(`/api/v1/openshift-targets/${t.id}/enable`);
      await app.inject({ method: "DELETE", url: `/api/v1/importer-configs/${cfg.id}`, ...authed() });
      await app.inject({ method: "DELETE", url: `/api/v1/openshift-targets/${t.id}`, ...authed() });
      const rows = await testDb!.db.selectFrom("entity_changes").selectAll().where("entityType", "=", "openshift_target").where("entityId", "=", t.id).execute();
      expect(rows.map((r: any) => r.action).sort()).toEqual(["created", "deleted", "disabled", "enabled", "tested", "updated"]);
      const created = rows.find((r: any) => r.action === "created") as any;
      expect(created.changes).toMatchObject({ targetId: "prod", profile: { endpoint: EP } });
      expect(JSON.stringify(rows)).not.toContain(TOKEN_VALUE);

      // Activity feed resolves the label for the new entity type.
      const feed = await app.inject({ method: "GET", url: "/api/v1/audit/activity?pageSize=50&entityType=openshift_target", ...authed() });
      expect(feed.statusCode).toBe(200);
    });
  });
});
