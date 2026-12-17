import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { csrfCookie, csrfHeader, loginAs, SESSION_COOKIE_NAME } from "../helpers/api.js";
import type { DiscoveredAsset, Importer, ImporterContext } from "@componode/core";

const ADMIN_USERNAME = "admin";
const ADMIN_PASSWORD = "AdminPassword123!";
process.env.COMPONODE_TEST_GITHUB_TOKEN ??= "test-github-token";

vi.mock("../../src/services/importer-registry.js", async () => {
  const actual = await vi.importActual("../../src/services/importer-registry.js");
  return { ...actual, getImporter: vi.fn() };
});

import { getImporter } from "../../src/services/importer-registry.js";

function infraAsset(category: "COMPUTE" | "NETWORK" | "STORAGE", externalId: string): DiscoveredAsset {
  return {
    category,
    provider: "DOCKER",
    resourceType: `docker:${category.toLowerCase()}`,
    name: externalId,
    externalId,
    instances: [],
    details: null,
  };
}

function workloadAsset(
  externalId: string,
  observedTopology?: DiscoveredAsset["instances"][number]["observedTopology"],
  instanceExternalId?: string,
): DiscoveredAsset {
  return {
    category: "CONTAINER",
    provider: "DOCKER",
    resourceType: "docker:container",
    name: externalId,
    externalId,
    instances: [
      {
        environment: "PRODUCTION",
        externalId: instanceExternalId ?? `${externalId}-instance`,
        ...(observedTopology === undefined ? {} : { observedTopology }),
      },
    ],
    details: null,
  };
}

function makeImporter(yields: DiscoveredAsset[], opts: { throwAfter?: number; sourceIdentity?: string } = {}): Importer {
  return {
    name: "github",
    version: "1.0.0",
    async *run(_config, _secrets, context: ImporterContext) {
      await context.reportSourceIdentity({ externalIdentity: opts.sourceIdentity ?? "topology-source" });
      let i = 0;
      for (const asset of yields) {
        if (opts.throwAfter !== undefined && i++ >= opts.throwAfter) throw new Error("boom");
        yield asset;
      }
    },
  };
}

describe("observed topology core", () => {
  let testDb: TestDb | null = null;
  let app: any;
  let adminSession: string | undefined;
  const env: Record<string, string | undefined> = {};

  beforeEach(async () => {
    for (const k of ["DATABASE_URL", "NODE_ENV", "BOOTSTRAP_ADMIN_USERNAME", "BOOTSTRAP_ADMIN_PASSWORD"]) {
      env[k] = process.env[k];
    }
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
    for (const [k, v] of Object.entries(env)) {
      if (v !== undefined) process.env[k] = v;
      else delete process.env[k];
    }
    vi.resetModules();
  });

  async function createConfig(enableTopology: boolean): Promise<{ id: string; scope: Record<string, unknown> }> {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/importer-configs",
      cookies: { [SESSION_COOKIE_NAME]: adminSession, ...csrfCookie },
      headers: csrfHeader,
      payload: {
        importerName: "github",
        label: "Topology fixture",
        scope: { org: "testorg" },
        secretRefs: [{ key: "token", env: "COMPONODE_TEST_GITHUB_TOKEN" }],
      },
    });
    expect(res.statusCode).toBe(201);
    const config = JSON.parse(res.payload).config;
    if (enableTopology) {
      await testDb!.db
        .updateTable("importer_configs")
        .set({ scope: { ...config.scope, importObservedTopology: true } })
        .where("id", "=", config.id)
        .execute();
    }
    return config;
  }

  async function waitForRun(configId: string, runId: string): Promise<Record<string, any>> {
    for (let i = 0; i < 100; i++) {
      const res = await app.inject({
        method: "GET",
        url: `/api/v1/importer-configs/${configId}/runs/${runId}`,
        cookies: { [SESSION_COOKIE_NAME]: adminSession },
      });
      const body = JSON.parse(res.payload);
      if (["COMPLETED", "FAILED", "CANCELLED", "INTERRUPTED"].includes(body.run.status)) return body.run;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("Run did not reach terminal state");
  }

  async function trigger(configId: string) {
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/importer-configs/${configId}/trigger`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession, ...csrfCookie },
      headers: csrfHeader,
    });
    expect(res.statusCode).toBe(202);
    return waitForRun(configId, JSON.parse(res.payload).runId);
  }

  async function claimCounts() {
    const rows = await Promise.all([
      testDb!.db.selectFrom("observed_runs_on_claims").selectAll().execute(),
      testDb!.db.selectFrom("observed_attached_to_claims").selectAll().execute(),
      testDb!.db.selectFrom("observed_mounts_claims").selectAll().execute(),
    ]);
    return { runsOn: rows[0], attachedTo: rows[1], mounts: rows[2], total: rows.flat().length };
  }

  async function waitForClaimTotal(expected: number) {
    let counts = await claimCounts();
    for (let i = 0; i < 50 && counts.total !== expected; i++) {
      await new Promise((r) => setTimeout(r, 100));
      counts = await claimCounts();
    }
    return counts;
  }

  function standardYields(): DiscoveredAsset[] {
    return [
      infraAsset("COMPUTE", "engine-1"),
      infraAsset("NETWORK", "network-1"),
      infraAsset("STORAGE", "volume-1"),
      workloadAsset("app-1", [
        { type: "RUNS_ON", targetExternalId: "engine-1" },
        { type: "ATTACHED_TO", targetExternalId: "network-1" },
        { type: "MOUNTS", targetExternalId: "volume-1", destination: "/data" },
      ]),
    ];
  }

  it("writes placement, attachment, and mount claims on an opted-in completed run", async () => {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(makeImporter(standardYields()));
    const config = await createConfig(true);
    const run = await trigger(config.id);
    expect(run.status).toBe("COMPLETED");

    const counts = await waitForClaimTotal(3);
    expect(counts.runsOn).toHaveLength(1);
    expect(counts.attachedTo).toHaveLength(1);
    expect(counts.mounts).toHaveLength(1);
    expect(counts.mounts[0].destination).toBe("/data");
    expect(counts.runsOn[0].importRunId).toBe(run.id);
  });

  // Spec 099 - an OpenShift-shaped declaration: a workload instance attached
  // to a Route (a NETWORK component with its own instance). The core is
  // provider-agnostic, so this proves the shipped claim pipeline accepts it.
  function openshiftRoute(name: string): DiscoveredAsset {
    return {
      category: "NETWORK",
      provider: "OPENSHIFT",
      resourceType: "Route",
      name: `shop/${name}`,
      externalId: `cid-1::shop:Route/${name}`,
      instances: [{ environment: "PRODUCTION", externalId: `shop:Route/${name}:0`, status: "RUNNING" }],
      details: null,
    };
  }
  function openshiftWorkload(routes?: string[]): DiscoveredAsset {
    return {
      category: "CONTAINER",
      provider: "OPENSHIFT",
      resourceType: "Deployment",
      name: "shop/web",
      externalId: "cid-1::shop:Deployment/web",
      instances: [
        {
          environment: "PRODUCTION",
          externalId: "shop:Deployment/web:0",
          status: "RUNNING",
          ...(routes === undefined
            ? {}
            : {
                observedTopology: routes.map((r) => ({
                  type: "ATTACHED_TO" as const,
                  targetExternalId: `cid-1::shop:Route/${r}`,
                })),
              }),
        },
      ],
      details: null,
    };
  }

  it("writes, refreshes, replaces, clears and preserves workload-to-Route ATTACHED_TO claims (OpenShift-shaped)", async () => {
    const mock = getImporter as ReturnType<typeof vi.fn>;
    const config = await createConfig(true);

    mock.mockResolvedValueOnce(makeImporter([openshiftRoute("web"), openshiftRoute("alt"), openshiftWorkload(["web"])], { sourceIdentity: "cid-1" }));
    expect((await trigger(config.id)).status).toBe("COMPLETED");
    let counts = await waitForClaimTotal(1);
    expect(counts.attachedTo).toHaveLength(1);
    expect(counts.runsOn).toHaveLength(0);
    expect(counts.mounts).toHaveLength(0);

    // Re-reported unchanged: refreshed, never duplicated.
    mock.mockResolvedValueOnce(makeImporter([openshiftRoute("web"), openshiftRoute("alt"), openshiftWorkload(["web"])], { sourceIdentity: "cid-1" }));
    await trigger(config.id);
    expect((await waitForClaimTotal(1)).total).toBe(1);

    // Replaced by the complete new set.
    mock.mockResolvedValueOnce(makeImporter([openshiftRoute("web"), openshiftRoute("alt"), openshiftWorkload(["web", "alt"])], { sourceIdentity: "cid-1" }));
    await trigger(config.id);
    expect((await waitForClaimTotal(2)).attachedTo).toHaveLength(2);

    // Field absent (chain unreadable): prior claims preserved.
    mock.mockResolvedValueOnce(makeImporter([openshiftRoute("web"), openshiftRoute("alt"), openshiftWorkload()], { sourceIdentity: "cid-1" }));
    await trigger(config.id);
    expect((await claimCounts()).total).toBe(2);

    // Authoritative empty set (scaled to zero / nothing reaches it): cleared.
    mock.mockResolvedValueOnce(makeImporter([openshiftRoute("web"), openshiftRoute("alt"), openshiftWorkload([])], { sourceIdentity: "cid-1" }));
    await trigger(config.id);
    expect((await waitForClaimTotal(0)).total).toBe(0);
  });

  it("does not write claims when the config did not opt in", async () => {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(makeImporter(standardYields()));
    const config = await createConfig(false);
    const run = await trigger(config.id);
    expect(run.status).toBe("COMPLETED");
    expect((await claimCounts()).total).toBe(0);
  });

  it("replaces with authoritative empty topology and preserves claims when the field is absent", async () => {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(makeImporter(standardYields()));
    const config = await createConfig(true);
    await trigger(config.id);
    expect((await waitForClaimTotal(3)).total).toBe(3);

    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeImporter([
        infraAsset("COMPUTE", "engine-1"),
        infraAsset("NETWORK", "network-1"),
        infraAsset("STORAGE", "volume-1"),
        workloadAsset("app-1", []),
      ]),
    );
    await trigger(config.id);
    expect((await waitForClaimTotal(0)).total).toBe(0);

    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(makeImporter(standardYields()));
    await trigger(config.id);
    expect((await waitForClaimTotal(3)).total).toBe(3);

    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeImporter([
        infraAsset("COMPUTE", "engine-1"),
        infraAsset("NETWORK", "network-1"),
        infraAsset("STORAGE", "volume-1"),
        workloadAsset("app-1"),
      ]),
    );
    await trigger(config.id);
    expect((await claimCounts()).total).toBe(3);
  });

  it("preserves all prior claims for an unresolved target and writes nothing on a failed run", async () => {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(makeImporter(standardYields()));
    const config = await createConfig(true);
    await trigger(config.id);
    expect((await waitForClaimTotal(3)).total).toBe(3);

    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeImporter([
        workloadAsset("app-1", [
          { type: "RUNS_ON", targetExternalId: "missing-engine" },
        ]),
      ]),
    );
    await trigger(config.id);
    expect((await claimCounts()).total).toBe(3);

    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeImporter([
        workloadAsset("app-1", [
          { type: "RUNS_ON", targetExternalId: "engine-1" },
        ]),
      ], { sourceIdentity: "topology-source-cross-check" }),
    );
    const crossSourceConfig = await createConfig(true);
    await trigger(crossSourceConfig.id);
    expect((await claimCounts()).total).toBe(3);

    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeImporter(standardYields(), { throwAfter: 3 }),
    );
    const failed = await trigger(config.id);
    expect(failed.status).toBe("FAILED");
    expect((await claimCounts()).total).toBe(3);
  });

  it("serves forward and reverse reads only while currently enabled", async () => {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(makeImporter(standardYields()));
    const config = await createConfig(true);
    await trigger(config.id);
    await waitForClaimTotal(3);

    const target = await testDb!.db
      .selectFrom("components")
      .select("id")
      .where("externalId", "=", "network-1")
      .executeTakeFirstOrThrow();
    const reverse = await app.inject({
      method: "GET",
      url: `/api/v1/components/${target.id}/observed-topology?direction=reverse`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    expect(reverse.statusCode).toBe(200);
    const body = JSON.parse(reverse.payload);
    expect(body.pagination.total).toBe(1);
    expect(body.data[0].relation).toBe("ATTACHED_TO");
    expect(body.data[0].subjectInstance.externalId).toBe("app-1-instance");
    const subjectComponent = await testDb!.db
      .selectFrom("components")
      .select(["id", "name", "slug", "category", "provider", "resourceType", "lifecycle"])
      .where("externalId", "=", "app-1")
      .executeTakeFirstOrThrow();
    expect(body.data[0].subjectComponent).toEqual(subjectComponent);
    expect(body.visibility.hiddenClaimCount).toBe(0);

    const forward = await app.inject({
      method: "GET",
      url: `/api/v1/components/${subjectComponent.id}/observed-topology?direction=forward`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    const forwardBody = JSON.parse(forward.payload);
    expect(forward.statusCode).toBe(200);
    expect(forwardBody.data).toHaveLength(3);
    expect(forwardBody.data.every((row: { subjectComponent?: { id: string } }) => row.subjectComponent?.id === subjectComponent.id)).toBe(true);

    await testDb!.db
      .updateTable("importer_configs")
      .set({ scope: { org: "testorg", importObservedTopology: false } })
      .where("id", "=", config.id)
      .execute();
    const hidden = await app.inject({
      method: "GET",
      url: `/api/v1/components/${target.id}/observed-topology?direction=reverse`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    const hiddenBody = JSON.parse(hidden.payload);
    expect(hiddenBody.pagination.total).toBe(0);
    expect(hiddenBody.visibility.hiddenClaimCount).toBe(1);
    expect((await claimCounts()).total).toBe(3);

    await testDb!.db
      .updateTable("importer_configs")
      .set({ scope: { org: "testorg", importObservedTopology: true } })
      .where("id", "=", config.id)
      .execute();
    const visibleAgain = await app.inject({
      method: "GET",
      url: `/api/v1/components/${target.id}/observed-topology?direction=reverse`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    expect(JSON.parse(visibleAgain.payload).pagination.total).toBe(1);

    await testDb!.db
      .updateTable("importer_sources")
      .set({ boundConfigId: null })
      .where("boundConfigId", "=", config.id)
      .execute();
    const unbound = await app.inject({
      method: "GET",
      url: `/api/v1/components/${target.id}/observed-topology?direction=reverse`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    expect(JSON.parse(unbound.payload).visibility.hiddenClaimCount).toBe(1);

    await testDb!.db
      .updateTable("importer_sources")
      .set({ boundConfigId: config.id, status: "RETIRED" })
      .where("status", "!=", "RETIRED")
      .execute();
    const retired = await app.inject({
      method: "GET",
      url: `/api/v1/components/${target.id}/observed-topology?direction=reverse`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    expect(JSON.parse(retired.payload).pagination.total).toBe(0);
    expect((await claimCounts()).total).toBe(3);
  });

  it("deletes disappeared subject claims even when topology writes are disabled", async () => {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(makeImporter(standardYields()));
    const config = await createConfig(true);
    await trigger(config.id);
    expect((await waitForClaimTotal(3)).total).toBe(3);

    await testDb!.db
      .updateTable("importer_configs")
      .set({ scope: { org: "testorg", importObservedTopology: false } })
      .where("id", "=", config.id)
      .execute();
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeImporter([infraAsset("COMPUTE", "engine-1")]),
    );
    await trigger(config.id);
    expect((await waitForClaimTotal(0)).total).toBe(0);
  });
  it("deduplicates duplicates, drops self-references, refreshes unchanged claims, deletes disappeared subjects, and stays out of the activity feed", async () => {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeImporter([
        infraAsset("COMPUTE", "engine-1"),
        workloadAsset("app-1", [
          { type: "RUNS_ON", targetExternalId: "engine-1" },
          { type: "RUNS_ON", targetExternalId: "engine-1" },
          { type: "RUNS_ON", targetExternalId: "app-1" },
        ]),
      ]),
    );
    const config = await createConfig(true);
    await trigger(config.id);
    let counts = await waitForClaimTotal(1);
    expect(counts.runsOn).toHaveLength(1);
    const first = counts.runsOn[0];

    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeImporter([
        infraAsset("COMPUTE", "engine-1"),
        workloadAsset("app-1", [{ type: "RUNS_ON", targetExternalId: "engine-1" }]),
      ]),
    );
    const secondRun = await trigger(config.id);
    counts = await waitForClaimTotal(1);
    expect(counts.runsOn[0].id).toBe(first.id);
    expect(new Date(counts.runsOn[0].createdAt).toISOString()).toBe(new Date(first.createdAt).toISOString());
    expect(counts.runsOn[0].importRunId).toBe(secondRun.id);

    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeImporter([infraAsset("COMPUTE", "engine-1")]),
    );
    await trigger(config.id);
    expect((await waitForClaimTotal(0)).total).toBe(0);

    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeImporter([
        infraAsset("COMPUTE", "engine-1"),
        workloadAsset("app-1", [{ type: "RUNS_ON", targetExternalId: "engine-1" }], "app-1-instance-v2"),
      ]),
    );
    await trigger(config.id);
    counts = await waitForClaimTotal(1);
    expect(counts.runsOn[0].id).not.toBe(first.id);
    expect(counts.runsOn[0].subjectInstanceId).not.toBe(first.subjectInstanceId);

    const topologyActivity = await testDb!.db
      .selectFrom("entity_changes")
      .selectAll()
      .where("entityType", "like", "%topology%")
      .execute();
    expect(topologyActivity).toHaveLength(0);
  });

  it("groups exact multi-source corroboration and paginates reverse fan-out", async () => {
    const fanout = [
      infraAsset("COMPUTE", "engine-fanout"),
      ...Array.from({ length: 30 }, (_, i) =>
        workloadAsset(`fanout-app-${i}`, [
          { type: "RUNS_ON", targetExternalId: "engine-fanout" },
        ]),
      ),
    ];
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(makeImporter(fanout));
    const config = await createConfig(true);
    await trigger(config.id);
    await waitForClaimTotal(30);

    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      makeImporter(fanout, { sourceIdentity: "topology-source-two" }),
    );
    const config2 = await createConfig(true);
    await trigger(config2.id);
    await waitForClaimTotal(60);

    const target = await testDb!.db
      .selectFrom("components")
      .select("id")
      .where("externalId", "=", "engine-fanout")
      .executeTakeFirstOrThrow();
    const page1 = await app.inject({
      method: "GET",
      url: `/api/v1/components/${target.id}/observed-topology?direction=reverse&page=1&pageSize=25`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    expect(page1.statusCode).toBe(200);
    const body1 = JSON.parse(page1.payload);
    expect(body1.pagination).toMatchObject({ page: 1, pageSize: 25, total: 30, pageCount: 2, hasNext: true });
    expect(body1.data).toHaveLength(25);
    expect(body1.data[0].provenance).toHaveLength(2);

    const page2 = await app.inject({
      method: "GET",
      url: `/api/v1/components/${target.id}/observed-topology?direction=reverse&page=2&pageSize=25`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    const body2 = JSON.parse(page2.payload);
    expect(body2.data).toHaveLength(5);
    expect(body2.pagination.hasNext).toBe(false);
  });

  it("enforces read validation, lifecycle filters, authentication, and relationships compatibility", async () => {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValueOnce(makeImporter(standardYields()));
    const config = await createConfig(true);
    await trigger(config.id);
    await waitForClaimTotal(3);
    const target = await testDb!.db
      .selectFrom("components")
      .select("id")
      .where("externalId", "=", "network-1")
      .executeTakeFirstOrThrow();

    for (const suffix of ["direction=bad", "pageSize=101", "unknown=true"]) {
      const bad = await app.inject({
        method: "GET",
        url: `/api/v1/components/${target.id}/observed-topology?${suffix}`,
        cookies: { [SESSION_COOKIE_NAME]: adminSession },
      });
      expect(bad.statusCode, suffix).toBe(400);
    }
    const unauthenticated = await app.inject({
      method: "GET",
      url: `/api/v1/components/${target.id}/observed-topology`,
    });
    expect(unauthenticated.statusCode).toBe(401);
    const missing = await app.inject({
      method: "GET",
      url: `/api/v1/components/00000000-0000-7000-8000-000000000000/observed-topology`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    expect(missing.statusCode).toBe(404);

    await testDb!.db
      .updateTable("component_instances")
      .set({ status: "GONE" })
      .where("externalId", "=", "app-1-instance")
      .execute();
    const defaultRead = await app.inject({
      method: "GET",
      url: `/api/v1/components/${target.id}/observed-topology?direction=reverse`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    expect(JSON.parse(defaultRead.payload).pagination.total).toBe(0);
    const includeGone = await app.inject({
      method: "GET",
      url: `/api/v1/components/${target.id}/observed-topology?direction=reverse&includeGone=true`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    const goneBody = JSON.parse(includeGone.payload);
    expect(goneBody.pagination.total).toBe(1);
    expect(goneBody.data[0].subjectInstance.status).toBe("GONE");

    const appComponent = await testDb!.db
      .selectFrom("components")
      .select("id")
      .where("externalId", "=", "app-1")
      .executeTakeFirstOrThrow();
    await testDb!.db
      .updateTable("components")
      .set({ lifecycle: "RETIRED" })
      .where("id", "=", target.id)
      .execute();
    const retiredTarget = await app.inject({
      method: "GET",
      url: `/api/v1/components/${appComponent.id}/observed-topology?direction=forward&includeGone=true`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    const retiredBody = JSON.parse(retiredTarget.payload);
    expect(retiredBody.pagination.total).toBe(2);
    expect(retiredBody.data.some((row: { targetComponent: { id: string } }) => row.targetComponent.id === target.id)).toBe(false);

    const relationships = await app.inject({
      method: "GET",
      url: `/api/v1/components/${target.id}/relationships`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession },
    });
    expect(relationships.statusCode).toBe(200);
    expect(JSON.stringify(JSON.parse(relationships.payload))).not.toContain("observedTopology");
  });

});
