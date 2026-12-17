import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { csrfCookie, csrfHeader, loginAs, SESSION_COOKIE_NAME } from "../helpers/api.js";
import { OpenshiftImporter } from "@componode/importer-openshift/importer";

// Spec 097 T027 — the REAL OpenShift importer driven through the backend
// against a switchable stub cluster, proving the retirement semantics of
// ADR-138 Amendment 1: a forbidden inventory kind fails the run and leaves
// inventory untouched; a not-served API group is authoritatively empty.

const ADMIN_USERNAME = "admin";
const ADMIN_PASSWORD = "AdminPassword123!";
process.env.COMPONODE_TEST_OCP_TOKEN ??= "sha256~test-token";

vi.mock("../../src/services/importer-registry.js", async () => {
  const actual = await vi.importActual("../../src/services/importer-registry.js");
  return { ...actual, getImporter: vi.fn() };
});

import { getImporter } from "../../src/services/importer-registry.js";

// Mirrors ClusterRequestError (the importer's status check is duck-typed).
const requestError = (status: number) =>
  Object.assign(new Error(`request failed (${status}) for routes`), { name: "ClusterRequestError", status, kind: "routes" });

/** Stub cluster whose Route reply can change between runs. */
function stubCluster(state: { routes: unknown[] | "forbidden" | "notServed" }) {
  const reply = (path: string): unknown => {
    const clean = path.split("?")[0] as string;
    if (clean.endsWith("clusterversions/version")) return { spec: { clusterID: "cid-it" } };
    if (clean.endsWith("infrastructures/cluster")) return { status: { infrastructureName: "it-cluster" } };
    if (clean.endsWith("/projects")) return [{ metadata: { name: "shop" } }];
    if (clean.endsWith("/deployments")) return [{ metadata: { name: "web" }, spec: { replicas: 1 }, status: { readyReplicas: 1 } }];
    if (clean.endsWith("/persistentvolumeclaims")) return [{ metadata: { name: "data" }, spec: {} }];
    if (clean.endsWith("/routes")) {
      if (state.routes === "forbidden") throw requestError(403);
      if (state.routes === "notServed") throw requestError(404);
      return state.routes;
    }
    return [];
  };
  return { get: async (p: string) => reply(p), list: async (p: string) => reply(p) as unknown[] };
}

describe("openshift importer — run through backend", () => {
  let testDb: TestDb | null = null;
  let app: any;
  let adminSession: string | undefined;
  const saved: Record<string, string | undefined> = {};

  beforeEach(async () => {
    for (const k of ["DATABASE_URL", "NODE_ENV", "BOOTSTRAP_ADMIN_USERNAME", "BOOTSTRAP_ADMIN_PASSWORD"]) saved[k] = process.env[k];
    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    process.env.BOOTSTRAP_ADMIN_USERNAME = ADMIN_USERNAME;
    process.env.BOOTSTRAP_ADMIN_PASSWORD = ADMIN_PASSWORD;
    vi.resetModules();
    vi.clearAllMocks();
    const { bootstrapAdmin } = await import("../../src/services/bootstrap-service.js");
    await bootstrapAdmin();
    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();
    adminSession = await loginAs(app, ADMIN_USERNAME, ADMIN_PASSWORD);
  });

  afterEach(async () => {
    if (app) await app.close();
    if (testDb) await testDb.cleanup();
    for (const [k, v] of Object.entries(saved)) {
      if (v !== undefined) process.env[k] = v;
      else delete process.env[k];
    }
    vi.resetModules();
  });

  async function trigger(configId: string): Promise<Record<string, any>> {
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/importer-configs/${configId}/trigger`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession, ...csrfCookie },
      headers: csrfHeader,
    });
    expect(res.statusCode).toBe(202);
    const { runId } = JSON.parse(res.payload);
    for (let i = 0; i < 200; i++) {
      const r = await app.inject({
        method: "GET",
        url: `/api/v1/importer-configs/${configId}/runs/${runId}`,
        cookies: { [SESSION_COOKIE_NAME]: adminSession },
      });
      const run = JSON.parse(r.payload).run;
      if (["COMPLETED", "FAILED", "CANCELLED", "INTERRUPTED"].includes(run.status)) return run;
      await new Promise((r2) => setTimeout(r2, 100));
    }
    throw new Error("run did not finish");
  }

  async function components(): Promise<{ resourceType: string; category: string; lifecycle: string; provider: string }[]> {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/components?provider=OPENSHIFT&pageSize=100",
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    expect(res.statusCode).toBe(200);
    return res.json().data;
  }

  it("creates inventory, keeps it on a forbidden kind, and retires it only on an authoritative empty", async () => {
    const state: { routes: unknown[] | "forbidden" | "notServed" } = {
      routes: [{ metadata: { name: "web" }, spec: { host: "web.apps.example.com", tls: { termination: "edge" } } }],
    };
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValue(new OpenshiftImporter(() => stubCluster(state) as never));

    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/importer-configs",
      cookies: { [SESSION_COOKIE_NAME]: adminSession, ...csrfCookie },
      headers: csrfHeader,
      payload: {
        importerName: "openshift",
        label: "it-cluster",
        scope: { endpoint: "https://api.it.example.com:6443" },
        secretRefs: [{ key: "token", env: "COMPONODE_TEST_OCP_TOKEN" }],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const config = JSON.parse(createRes.payload).config;

    // Run 1 — Project, Deployment, Route, PVC, Cluster.
    const run1 = await trigger(config.id);
    expect(run1.status).toBe("COMPLETED");
    expect(run1.assetsProcessed).toBe(5);
    const first = await components();
    expect(first.map((c) => c.resourceType).sort()).toEqual(["Cluster", "Deployment", "PersistentVolumeClaim", "Project", "Route"]);
    expect(first.every((c) => c.provider === "OPENSHIFT" && c.lifecycle === "ACTIVE")).toBe(true);
    const byType = Object.fromEntries(first.map((c) => [c.resourceType, c.category]));
    expect(byType).toMatchObject({ Cluster: "CONTAINER_ORCHESTRATION", Project: "CONTAINER_ORCHESTRATION", Deployment: "CONTAINER", Route: "NETWORK", PersistentVolumeClaim: "STORAGE" });

    // Run 2 — Routes forbidden: the run FAILS and nothing is retired.
    state.routes = "forbidden";
    const run2 = await trigger(config.id);
    expect(run2.status).toBe("FAILED");
    expect(String(run2.errorMessage ?? run2.error ?? "")).toContain("forbidden: cannot list routes in shop");
    const afterForbidden = await components();
    expect(afterForbidden).toHaveLength(5);
    expect(afterForbidden.every((c) => c.lifecycle === "ACTIVE")).toBe(true);

    // Run 3 — Route API not served: authoritatively empty, Route retires.
    state.routes = "notServed";
    const run3 = await trigger(config.id);
    expect(run3.status).toBe("COMPLETED");
    const afterEmpty = await components();
    expect(afterEmpty.map((c) => c.resourceType).sort()).toEqual(["Cluster", "Deployment", "PersistentVolumeClaim", "Project"]);
    const cluster = afterEmpty.find((c) => c.resourceType === "Cluster") as any;
    expect(cluster).toBeDefined();
  });
});
