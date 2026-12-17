import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { csrfCookie, csrfHeader, loginAs, SESSION_COOKIE_NAME } from "../helpers/api.js";
import { OpenshiftImporter } from "@componode/importer-openshift/importer";

// Spec 097 T040 — OpenShift auto-groups (ADR-129, ADR-138 item 11): one
// source group per cluster, one app group per included Project, additive
// membership, and the `autoGroup: false` opt-out.

const ADMIN_USERNAME = "admin";
const ADMIN_PASSWORD = "AdminPassword123!";
process.env.COMPONODE_TEST_OCP_TOKEN ??= "sha256~test-token";

vi.mock("../../src/services/importer-registry.js", async () => {
  const actual = await vi.importActual("../../src/services/importer-registry.js");
  return { ...actual, getImporter: vi.fn() };
});
import { getImporter } from "../../src/services/importer-registry.js";

interface World {
  clusterId: string;
  projects: Record<string, { deployments?: string[]; routes?: string[]; pvcs?: string[] }>;
}

function stubCluster(world: World) {
  const reply = (path: string): unknown => {
    const clean = path.split("?")[0] as string;
    if (clean.endsWith("clusterversions/version")) return { spec: { clusterID: world.clusterId } };
    if (clean.endsWith("infrastructures/cluster")) return { status: { infrastructureName: `cluster-${world.clusterId}` } };
    if (clean.endsWith("/projects")) return Object.keys(world.projects).map((name) => ({ metadata: { name } }));
    const m = clean.match(/\/namespaces\/([^/]+)\/(\w+)$/);
    if (!m) return [];
    const project = world.projects[decodeURIComponent(m[1] as string)] ?? {};
    const named = (names: string[] = []) => names.map((name) => ({ metadata: { name }, spec: { replicas: 1 }, status: { readyReplicas: 1 } }));
    switch (m[2]) {
      case "deployments": return named(project.deployments);
      case "routes": return (project.routes ?? []).map((name) => ({ metadata: { name }, spec: { host: `${name}.apps.example.com` } }));
      case "persistentvolumeclaims": return named(project.pvcs);
      default: return [];
    }
  };
  return { get: async (p: string) => reply(p), list: async (p: string) => reply(p) as unknown[] };
}

describe("openshift auto-groups", () => {
  let testDb: TestDb | null = null;
  let app: any;
  let adminSession: string | undefined;
  const saved: Record<string, string | undefined> = {};
  const world: World = {
    clusterId: "cid-groups",
    projects: {
      shop: { deployments: ["web"], routes: ["web"], pvcs: ["data"] },
      billing: { deployments: ["api"] },
    },
  };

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
    (getImporter as ReturnType<typeof vi.fn>).mockImplementation(
      async () => new OpenshiftImporter(() => stubCluster(world) as never),
    );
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

  async function createConfig(scope: Record<string, unknown> = {}): Promise<string> {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/importer-configs",
      cookies: { [SESSION_COOKIE_NAME]: adminSession, ...csrfCookie },
      headers: csrfHeader,
      payload: {
        importerName: "openshift",
        label: "groups-cluster",
        scope: { endpoint: "https://api.groups.example.com:6443", ...scope },
        secretRefs: [{ key: "token", env: "COMPONODE_TEST_OCP_TOKEN" }],
      },
    });
    expect(res.statusCode).toBe(201);
    return JSON.parse(res.payload).config.id;
  }

  async function runOnce(configId: string) {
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
      if (["COMPLETED", "FAILED", "CANCELLED", "INTERRUPTED"].includes(run.status)) {
        if (run.status !== "COMPLETED") throw new Error(`run ${run.status}: ${run.errorMessage}`);
        return run;
      }
      await new Promise((r2) => setTimeout(r2, 100));
    }
    throw new Error("run did not finish");
  }

  const db = async () => (await import("../../src/db/connection.js")).db;

  async function groups() {
    return (await db()).selectFrom("component_groups").selectAll().where("slug", "like", "openshift-%").execute();
  }
  async function memberNames(groupId: string): Promise<string[]> {
    const rows = await (await db())
      .selectFrom("component_group_members")
      .innerJoin("components", "components.id", "component_group_members.componentId")
      .select("components.name")
      .where("component_group_members.groupId", "=", groupId)
      .execute();
    return rows.map((r) => r.name).sort();
  }

  it("creates one source group per cluster and one app group per Project, additively", async () => {
    await runOnce(await createConfig());
    const all = await groups();
    const source = all.filter((g) => g.autoGroupKey === null);
    const apps = all.filter((g) => g.autoGroupKey !== null);

    expect(source).toHaveLength(1);
    expect(source[0]!.slug).toMatch(/^openshift-cluster-[0-9a-f]{12}$/);
    expect(source[0]!.name).toBe("cluster-cid-groups"); // label the importer reported (infrastructure name)
    expect(source[0]!.teamOwnerId).toBeNull();
    expect(source[0]!.lifecycle).toBe("ACTIVE");

    expect(apps.map((g) => g.autoGroupKey).sort()).toEqual(["project:billing", "project:shop"]);
    const shop = apps.find((g) => g.autoGroupKey === "project:shop")!;
    const billing = apps.find((g) => g.autoGroupKey === "project:billing")!;
    expect(shop.slug).toMatch(/^openshift-app-shop-[0-9a-f]{12}$/);
    expect(shop.name).toBe("shop");
    expect(shop.autoSourceId).toBe(source[0]!.autoSourceId);

    // App group = the Project's workloads, Routes, claims and Project component.
    expect(await memberNames(shop.id)).toEqual(["shop", "shop/data", "shop/web", "shop/web"].sort());
    expect(await memberNames(billing.id)).toEqual(["billing", "billing/api"]);
    // Source group holds everything this source solely reports, incl. the Cluster component.
    const sourceMembers = await memberNames(source[0]!.id);
    expect(sourceMembers).toContain("cluster-cid-groups");
    expect(sourceMembers).toHaveLength(7);
    // The Cluster component belongs to the source group only.
    const cluster = await (await db()).selectFrom("components").select("id").where("resourceType", "=", "Cluster").executeTakeFirstOrThrow();
    const clusterGroups = await (await db()).selectFrom("component_group_members").select("groupId").where("componentId", "=", cluster.id).execute();
    expect(clusterGroups.map((r) => r.groupId)).toEqual([source[0]!.id]);
  });

  it("autoGroup:false creates no groups for a new source and freezes existing ones", async () => {
    const optedOut = await createConfig({ autoGroup: false });
    await runOnce(optedOut);
    expect(await groups()).toHaveLength(0);

    // Re-enable, run, then opt out again with an emptier world: groups stay as they were.
    const { db: kdb } = await import("../../src/db/connection.js");
    await kdb.updateTable("importer_configs").set({ scope: { endpoint: "https://api.groups.example.com:6443" } }).where("id", "=", optedOut).execute();
    await runOnce(optedOut);
    const before = await groups();
    expect(before.length).toBe(3);

    await kdb.updateTable("importer_configs").set({ scope: { endpoint: "https://api.groups.example.com:6443", autoGroup: false } }).where("id", "=", optedOut).execute();
    delete world.projects.billing;
    await runOnce(optedOut);
    const after = await groups();
    expect(after.map((g) => g.id).sort()).toEqual(before.map((g) => g.id).sort());
    expect(after.every((g) => g.lifecycle === "ACTIVE")).toBe(true);
    world.projects.billing = { deployments: ["api"] };
  });
});
