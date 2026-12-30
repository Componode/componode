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


describe("mandatory Hub-managed OpenShift target setting (spec 105)", () => {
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

  const patchSettings = (payload: unknown) => app.inject({ method: "PATCH", url: "/api/v1/settings", ...authed(payload) });
  const policy = () => app.inject({ method: "GET", url: "/api/v1/settings/importer-policy", ...authed() });
  const enable = async () => expect((await patchSettings({ requireOpenshiftTarget: true })).statusCode).toBe(200);
  async function insertAgent() {
    const id = uuidv7();
    const now = new Date().toISOString();
    await testDb!.db
      .insertInto("import_agents")
      .values({ id, name: `agent-${id.slice(-6)}`, allowedImporters: JSON.stringify([]), revokedAt: null, createdAt: now, updatedAt: now })
      .execute();
    return id;
  }

  it("defaults off and leaves typed addresses working", async () => {
    const got = await app.inject({ method: "GET", url: "/api/v1/settings", ...authed() });
    expect(got.json().settings.requireOpenshiftTarget).toBe(false);
    expect((await policy()).json()).toEqual({ policy: { requireOpenshiftTarget: false, nonCompliantConfigCount: 0 } });
    const cred = await createCredential();
    expect((await createConfig({ endpoint: EP }, { credentialIds: [cred] })).statusCode).toBe(201);
  });

  it("refuses a typed address on create and accepts a target", async () => {
    await createTarget();
    const cred = await createCredential();
    await enable();
    const typed = await createConfig({ endpoint: EP }, { credentialIds: [cred] });
    expect(typed.statusCode).toBe(400);
    expect(typed.json().code).toBe("TARGET_REQUIRED");
    const viaTarget = await createConfig({ targetId: "prod" }, { credentialIds: [cred] });
    expect(viaTarget.statusCode).toBe(201);
  });

  it("grandfathers an existing config: runs, unrelated edits and same-address saves still work", async () => {
    const cred = await createCredential();
    const cfg = (await createConfig({ endpoint: EP }, { credentialIds: [cred] })).json().config;
    await enable();
    expect((await policy()).json().policy).toEqual({ requireOpenshiftTarget: true, nonCompliantConfigCount: 1 });

    const run = await runOnce(cfg.id);
    expect(run.status).toBe("COMPLETED");

    const rename = await app.inject({ method: "PATCH", url: `/api/v1/importer-configs/${cfg.id}`, ...authed({ label: "renamed", enabled: false }) });
    expect(rename.statusCode).toBe(200);
    const sameScope = await app.inject({ method: "PATCH", url: `/api/v1/importer-configs/${cfg.id}`, ...authed({ scope: { endpoint: EP } }) });
    expect(sameScope.statusCode).toBe(200);
    const changed = await app.inject({ method: "PATCH", url: `/api/v1/importer-configs/${cfg.id}`, ...authed({ scope: { endpoint: "https://other.example.com:6443" } }) });
    expect(changed.statusCode).toBe(400);
    expect(changed.json().code).toBe("TARGET_REQUIRED");
  });

  it("converts a non-compliant config to a target without a duplicate Source", async () => {
    const cred = await createCredential();
    const cfg = (await createConfig({ endpoint: EP }, { credentialIds: [cred] })).json().config;
    expect((await runOnce(cfg.id)).status).toBe("COMPLETED");
    await createTarget();
    await enable();
    const convert = await app.inject({ method: "PATCH", url: `/api/v1/importer-configs/${cfg.id}`, ...authed({ scope: { targetId: "prod" } }) });
    expect(convert.statusCode).toBe(200);
    expect((await runOnce(cfg.id)).status).toBe("COMPLETED");
    const sources = await testDb!.db.selectFrom("importer_sources").select("id").where("importerName", "=", "openshift").execute();
    expect(sources).toHaveLength(1);
    expect((await policy()).json().policy.nonCompliantConfigCount).toBe(0);
    const comps = await testDb!.db.selectFrom("components").select("lifecycle").execute();
    expect(comps.every((c) => c.lifecycle === "ACTIVE")).toBe(true);
  });

  // Spec 106: the Agent exemption of spec 105 is gone — Agent-run configs select
  // an ID from the Agent's registry like Hub-run ones select a Hub target.
  const agentCredential = async (label: string) => {
    const res = await post("/api/v1/credentials", { kind: "AGENT_MANAGED", label, secretRefMap: { token: { env: "OS_TOKEN" } } });
    expect(res.statusCode, JSON.stringify(res.json())).toBe(201);
    return res.json().credential.id as string;
  };

  it("refuses a typed address on an Agent-bound config and accepts an Agent registry ID", async () => {
    const agentId = await insertAgent();
    const credentialIds = [await agentCredential("am-new")];
    await enable();
    const typed = await createConfig({ endpoint: EP }, { agentId, credentialIds });
    expect(typed.statusCode).toBe(400);
    expect(typed.json().code).toBe("TARGET_REQUIRED");
    const viaId = await createConfig({ targetId: "agent-prod" }, { agentId, credentialIds });
    expect(viaId.statusCode, JSON.stringify(viaId.json())).toBe(201);
  });

  it("grandfathers an existing Agent-bound typed config: edits work, a changed address is refused, it is counted", async () => {
    const agentId = await insertAgent();
    const credentialIds = [await agentCredential("am-old")];
    const cfg = (await createConfig({ endpoint: EP }, { agentId, credentialIds })).json().config;
    await enable();
    expect((await policy()).json().policy).toEqual({ requireOpenshiftTarget: true, nonCompliantConfigCount: 1 });
    const rename = await app.inject({ method: "PATCH", url: `/api/v1/importer-configs/${cfg.id}`, ...authed({ label: "renamed", enabled: false }) });
    expect(rename.statusCode, JSON.stringify(rename.json())).toBe(200);
    const same = await app.inject({ method: "PATCH", url: `/api/v1/importer-configs/${cfg.id}`, ...authed({ scope: { endpoint: EP } }) });
    expect(same.statusCode).toBe(200);
    const changed = await app.inject({ method: "PATCH", url: `/api/v1/importer-configs/${cfg.id}`, ...authed({ scope: { endpoint: "https://other.example.com:6443" } }) });
    expect(changed.statusCode).toBe(400);
    expect(changed.json().code).toBe("TARGET_REQUIRED");
    const convert = await app.inject({ method: "PATCH", url: `/api/v1/importer-configs/${cfg.id}`, ...authed({ scope: { targetId: "agent-prod" } }) });
    expect(convert.statusCode, JSON.stringify(convert.json())).toBe(200);
    expect((await policy()).json().policy.nonCompliantConfigCount).toBe(0);
  });

  it("counts Hub-run and Agent-run typed configs together, and audits that count", async () => {
    const agentId = await insertAgent();
    await createConfig({ endpoint: EP }, { credentialIds: [await createCredential()] });
    await createConfig({ endpoint: "https://agent.example.com:6443" }, { agentId, credentialIds: [await agentCredential("am-count")] });
    await enable();
    expect((await policy()).json().policy.nonCompliantConfigCount).toBe(2);
    const rows = await testDb!.db.selectFrom("entity_changes").select("changes").where("entityType", "=", "settings").execute();
    const on = rows.map((r) => r.changes as Record<string, unknown>).find((c) => c.requireOpenshiftTarget === true);
    expect(on).toMatchObject({ nonCompliantOpenshiftConfigs: 2 });
  });

  it("evaluates a Hub to Agent switch that carries a typed address as a new connection", async () => {
    const cred = await createCredential();
    const cfg = (await createConfig({ endpoint: EP }, { credentialIds: [cred] })).json().config;
    const agentId = await insertAgent();
    await enable();
    const toAgent = await app.inject({
      method: "PATCH",
      url: `/api/v1/importer-configs/${cfg.id}`,
      ...authed({ agentId, secretRefs: [], credentialIds: [await agentCredential("am-switch")] }),
    });
    expect(toAgent.statusCode, JSON.stringify(toAgent.json())).toBe(400);
    expect(toAgent.json().code).toBe("TARGET_REQUIRED");
  });

  it("evaluates an Agent to Hub switch that carries a typed address as a new connection", async () => {
    const agentId = await insertAgent();
    const agentCfg = await createConfig({ endpoint: EP }, { agentId, credentialIds: [await agentCredential("am")] });
    expect(agentCfg.statusCode, JSON.stringify(agentCfg.json())).toBe(201);
    await enable();
    const cred = await createCredential();
    const toHub = await app.inject({
      method: "PATCH",
      url: `/api/v1/importer-configs/${agentCfg.json().config.id}`,
      ...authed({ agentId: null, secretRefs: [], credentialIds: [cred] }),
    });
    expect(toHub.statusCode).toBe(400);
    expect(toHub.json().code).toBe("TARGET_REQUIRED");
  });

  it("accepts an Agent to Hub switch that selects a target", async () => {
    const agentId = await insertAgent();
    await createTarget();
    const amCred = await post("/api/v1/credentials", { kind: "AGENT_MANAGED", label: "am2", secretRefMap: { token: { env: "OS_TOKEN" } } });
    const agentCfg = await createConfig({ endpoint: EP }, { agentId, credentialIds: [amCred.json().credential.id] });
    expect(agentCfg.statusCode, JSON.stringify(agentCfg.json())).toBe(201);
    await enable();
    const cred = await createCredential();
    const toHub = await app.inject({
      method: "PATCH",
      url: `/api/v1/importer-configs/${agentCfg.json().config.id}`,
      ...authed({ agentId: null, scope: { targetId: "prod" }, secretRefs: [], credentialIds: [cred] }),
    });
    expect(toHub.statusCode, JSON.stringify(toHub.json())).toBe(200);
  });

  it("keeps an update that omits scope working for a grandfathered config", async () => {
    const cred = await createCredential();
    const cfg = (await createConfig({ endpoint: EP }, { credentialIds: [cred] })).json().config;
    await enable();
    const noScope = await app.inject({ method: "PATCH", url: `/api/v1/importer-configs/${cfg.id}`, ...authed({ schedule: "0 */6 * * *" }) });
    expect(noScope.statusCode, JSON.stringify(noScope.json())).toBe(200);
  });

  it("treats a trailing-slash variant of the stored address as a changed connection", async () => {
    const cred = await createCredential();
    const cfg = (await createConfig({ endpoint: EP }, { credentialIds: [cred] })).json().config;
    await enable();
    const variant = await app.inject({ method: "PATCH", url: `/api/v1/importer-configs/${cfg.id}`, ...authed({ scope: { endpoint: `${EP}/` } }) });
    expect(variant.statusCode).toBe(400);
    expect(variant.json().code).toBe("TARGET_REQUIRED");
  });

  it("evaluates a save against the committed setting under concurrent toggles", async () => {
    const cred = await createCredential();
    await createTarget();
    // Toggle the setting repeatedly while saves race: every save must either
    // succeed (policy off at its commit point) or be refused with TARGET_REQUIRED,
    // never fail with another error, and every audit row must be coherent.
    // Several bursts: the settings-cache invalidation race this exercises
    // (a save's verifySession populating the cache while a committed toggle
    // clears it) only opens under overlap, so a single burst can miss it.
    for (let burst = 0; burst < 4; burst++) {
      const toggles = Array.from({ length: 6 }, (_, i) => patchSettings({ requireOpenshiftTarget: i % 2 === 0 }));
      const saves = Array.from({ length: 6 }, () => createConfig({ endpoint: EP }, { credentialIds: [cred] }));
      const results = await Promise.all([...toggles, ...saves]);
      for (const r of results.slice(6)) {
        const body = r.json();
        expect([201, 400], JSON.stringify(body)).toContain(r.statusCode);
        if (r.statusCode === 400) expect(body.code).toBe("TARGET_REQUIRED");
      }
      for (const r of results.slice(0, 6)) expect(r.statusCode).toBe(200);
    }
    const rows = await testDb!.db.selectFrom("entity_changes").select("changes").where("entityType", "=", "settings").execute();
    for (const row of rows) {
      const c = row.changes as Record<string, unknown>;
      if ("requireOpenshiftTarget" in c) expect(typeof c.requireOpenshiftTargetPrevious).toBe("boolean");
    }
  });

  it("does not affect other importers", async () => {
    await enable();
    const res = await post("/api/v1/importer-configs", { importerName: "docker", label: "d", scope: {} });
    expect(res.json().code).not.toBe("TARGET_REQUIRED");
  });

  it("audits the toggle with the previous value and non-compliant count, and turning off restores typed addresses", async () => {
    const cred = await createCredential();
    await createConfig({ endpoint: EP }, { credentialIds: [cred] });
    await enable();
    await patchSettings({ requireOpenshiftTarget: false });
    const rows = await testDb!.db
      .selectFrom("entity_changes")
      .select(["changes"])
      .where("entityType", "=", "settings")
      .orderBy("createdAt", "asc")
      .execute();
    const changes = rows.map((r) => r.changes as Record<string, unknown>).filter((c) => "requireOpenshiftTarget" in c);
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({ requireOpenshiftTarget: true, requireOpenshiftTargetPrevious: false, nonCompliantOpenshiftConfigs: 1 });
    expect(changes[1]).toMatchObject({ requireOpenshiftTarget: false, requireOpenshiftTargetPrevious: true, nonCompliantOpenshiftConfigs: 1 });
    expect((await createConfig({ endpoint: "https://again.example.com:6443" }, { credentialIds: [cred] })).statusCode).toBe(201);
  });

  it("restricts the policy read and the setting to administrators", async () => {
    const anon = await app.inject({ method: "GET", url: "/api/v1/settings/importer-policy" });
    expect(anon.statusCode).toBe(401);
    const { createPersonInDb, createSessionInDb } = await import("../helpers/api.js");
    const viewerId = await createPersonInDb(testDb!.db, { username: "pol-viewer", role: "VIEWER" });
    const { token } = await createSessionInDb(testDb!.db, viewerId);
    const viewer = { cookies: { [SESSION_COOKIE_NAME]: token, ...csrfCookie }, headers: csrfHeader };
    expect((await app.inject({ method: "GET", url: "/api/v1/settings/importer-policy", ...viewer })).statusCode).toBe(403);
    expect((await app.inject({ method: "PATCH", url: "/api/v1/settings", ...viewer, payload: { requireOpenshiftTarget: true } })).statusCode).toBe(403);
    expect((await app.inject({ method: "PATCH", url: "/api/v1/settings", ...authed({ requireOpenshiftTarget: "yes" }) })).statusCode).toBe(400);
  });
});
