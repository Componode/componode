import { describe, it, expect, afterAll, beforeAll, vi } from "vitest";
import { uuidv7 } from "uuidv7";

// Spec 096 / ADR-137 convergence: the Import-Agent (remote) path must open the
// declared-edge gate exactly like the Hub path — default-on for web-url/api-url
// (`declaredEdgesDefault`), opt-out via `importDeclaredEdges: false`, and
// unchanged (`=== true`) for importers without the default.
const manifests: Record<string, any> = {
  "web-url": {
    name: "web-url", label: "Web URL", description: "t", version: "2.0.0", implPath: "x",
    reportsSourceIdentity: true, declaredEdgesConfigKey: "importDeclaredEdges", declaredEdgesDefault: true,
  },
  github: {
    name: "github", label: "GitHub", description: "t", version: "1.0.0", implPath: "x",
    reportsSourceIdentity: true, declaredEdgesConfigKey: "importDeclaredEdges",
  },
};
vi.mock("../../src/services/importer-registry.js", async () => {
  const actual = await vi.importActual<any>("../../src/services/importer-registry.js");
  return { ...actual, getImporter: vi.fn(), getManifest: vi.fn(async (name: string) => manifests[name]) };
});
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { loginAs, SESSION_COOKIE_NAME, csrfCookie, csrfHeader } from "../helpers/api.js";

describe("remote-run declared-edge gate (spec 096)", () => {
  let testDb: TestDb;
  let app: any;
  let admin: string | undefined;
  let saved: string | undefined;

  beforeAll(async () => {
    saved = process.env.DATABASE_URL;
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
    if (saved !== undefined) process.env.DATABASE_URL = saved;
    vi.resetModules();
  });

  const authed = (payload?: unknown) => ({
    cookies: { [SESSION_COOKIE_NAME]: admin, ...csrfCookie }, headers: csrfHeader, payload,
  });

  async function agentId(): Promise<string> {
    const res = await app.inject({ method: "POST", url: "/api/v1/agents", ...authed({ name: `a-${uuidv7().slice(-8)}` }) });
    expect(res.statusCode).toBe(201);
    return JSON.parse(res.payload).agent.id;
  }

  async function jobFor(importerName: string, scope: Record<string, unknown>) {
    const agent = await agentId();
    const res = await app.inject({
      method: "POST", url: "/api/v1/importer-configs",
      ...authed({ importerName, label: `r-${uuidv7().slice(-8)}`, scope, agentId: agent }),
    });
    expect(res.statusCode, res.payload).toBe(201);
    const config = JSON.parse(res.payload).config;
    const runId = uuidv7();
    await testDb.db.insertInto("import_runs").values({
      id: runId, configId: config.id, sourceId: null, agentId: agent, status: "PENDING",
      triggeredBy: null, startedAt: null, completedAt: null, assetsProcessed: 0, assetsCreated: 0,
      assetsUpdated: 0, instancesOrphaned: 0, componentsRetired: 0, currentPhase: null,
      cancelRequestedAt: null, cancelReason: null, credentialIds: null, errorMessage: null,
      errorStack: null, errorType: null,
    } as any).execute();
    const { createDbRemoteRunStore } = await import("../../src/services/remote-run-service.js");
    const job = await createDbRemoteRunStore().loadJob(runId);
    expect(job).not.toBeNull();
    return job!;
  }

  it("web-url: edges enabled for a stored scope that lacks importDeclaredEdges", async () => {
    expect((await jobFor("web-url", { sourceKey: uuidv7() })).declaredEdgesEnabled).toBe(true);
  });

  it("web-url: importDeclaredEdges:false opts out; true stays on", async () => {
    expect((await jobFor("web-url", { sourceKey: uuidv7(), importDeclaredEdges: false })).declaredEdgesEnabled).toBe(false);
    expect((await jobFor("web-url", { sourceKey: uuidv7(), importDeclaredEdges: true })).declaredEdgesEnabled).toBe(true);
  });

  it("importers without declaredEdgesDefault still require scope[key] === true", async () => {
    expect((await jobFor("github", { org: "o" })).declaredEdgesEnabled).toBe(false);
    expect((await jobFor("github", { org: "o", importDeclaredEdges: true })).declaredEdgesEnabled).toBe(true);
  });
});
