import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { uuidv7 } from "uuidv7";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { createPersonInDb, createSessionInDb, SESSION_COOKIE_NAME } from "../helpers/api.js";
import { hashPassword } from "../../src/utils/argon2.js";

// Spec 119: GET /dashboard/attention — one row per affected item, totals over
// all matches, role filtering before paging, and derived freshness.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const now = () => new Date().toISOString();

const QUOTING = 'Agent "zz-agent" could not use credential "zz-credential"';

describe("dashboard attention (spec 119)", () => {
  let testDb: TestDb;
  let app: any;
  const sessions = {} as Record<"ADMIN" | "EDITOR" | "VIEWER", string>;
  const ids = {
    failing: uuidv7(),
    latestRun: uuidv7(),
    recovered: uuidv7(),
    stale: uuidv7(),
    staleAndFailing: uuidv7(),
    retiredSourceConfig: uuidv7(),
    staleSource: uuidv7(),
    retiredSource: uuidv7(),
    unboundSource: uuidv7(),
    agent: uuidv7(),
    component: uuidv7(),
    retiredComponent: uuidv7(),
    team: uuidv7(),
    lob: uuidv7(),
    group: uuidv7(),
  };

  const insert = (table: string, values: Record<string, unknown>) =>
    testDb.db.insertInto(table as any).values(values as any).execute();

  const config = (id: string, label: string, extra: Record<string, unknown> = {}) =>
    insert("importer_configs", {
      id, importerName: "github", label, scope: {}, enabled: true,
      createdAt: now(), updatedAt: now(), ...extra,
    });

  const run = (
    configId: string,
    status: "FAILED" | "COMPLETED",
    at: string,
    extra: Record<string, unknown> = {},
  ) =>
    insert("import_runs", {
      id: uuidv7(), configId, status, startedAt: at, completedAt: at, createdAt: at,
      assetsProcessed: 0, assetsCreated: 0, assetsUpdated: 0, instancesOrphaned: 0,
      componentsRetired: 0,
      errorType: status === "FAILED" ? "CREDENTIAL_REVOKED" : null,
      errorMessage: status === "FAILED" ? QUOTING : null,
      ...extra,
    });

  const source = (id: string, status: string, boundConfigId: string | null) =>
    insert("importer_sources", {
      id, importerName: "github", externalIdentity: `github:${id}`, status, boundConfigId,
      createdAt: now(), updatedAt: now(),
    });

  const component = (id: string, slug: string, extra: Record<string, unknown> = {}) =>
    insert("components", {
      id, name: slug, slug, category: "REPOSITORY", provider: "GITHUB", resourceType: "repo",
      lifecycle: "ACTIVE", createdAt: now(), updatedAt: now(), ...extra,
    });

  const instance = (componentId: string, status: string, lastSeenAt: string) => {
    const id = uuidv7();
    return insert("component_instances", {
      id, componentId, environment: "PRODUCTION", externalId: id, slug: `i-${id}`,
      status, lastSeenAt, createdAt: now(), updatedAt: now(),
    });
  };

  const product = async (slug: string, extra: Record<string, unknown> = {}) => {
    const id = uuidv7();
    await insert("digital_products", {
      id, name: slug, slug, type: "BUSINESS_CAPABILITY", lifecycle: "ACTIVE",
      createdAt: now(), updatedAt: now(), ...extra,
    });
    return id;
  };

  const read = (query = "", role: keyof typeof sessions = "ADMIN") =>
    app.inject({
      method: "GET",
      url: `/api/v1/dashboard/attention${query}`,
      cookies: { [SESSION_COOKIE_NAME]: sessions[role] },
    });

  const list = async (query = "?pageSize=100", role: keyof typeof sessions = "ADMIN") => {
    const res = await read(query, role);
    expect(res.statusCode).toBe(200);
    return res.json();
  };

  const byKey = async (key: string, role: keyof typeof sessions = "ADMIN") =>
    (await list("?pageSize=100", role)).data.filter((i: any) => i.key === key);

  beforeAll(async () => {
    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();

    const passwordHash = await hashPassword("RolePassword123!");
    for (const role of ["ADMIN", "EDITOR", "VIEWER"] as const) {
      const id = await createPersonInDb(testDb.db, {
        username: `att-${role.toLowerCase()}`, passwordHash, role,
      });
      sessions[role] = (await createSessionInDb(testDb.db, id)).token;
    }

    await config(ids.failing, "failing");
    await run(ids.failing, "FAILED", ago(5 * DAY));
    await run(ids.failing, "COMPLETED", ago(4 * DAY));
    await run(ids.failing, "FAILED", ago(3 * HOUR));
    await run(ids.failing, "FAILED", ago(2 * HOUR));
    await run(ids.failing, "FAILED", ago(HOUR), { id: ids.latestRun });

    await config(ids.recovered, "recovered");
    await run(ids.recovered, "FAILED", ago(2 * HOUR));
    await run(ids.recovered, "COMPLETED", ago(HOUR));

    await config(ids.stale, "stale", { schedule: "0 * * * *" });
    await source(ids.staleSource, "ACTIVE", ids.stale);
    await run(ids.stale, "COMPLETED", ago(2 * DAY), { sourceId: ids.staleSource });

    await config(ids.staleAndFailing, "stale-and-failing", { schedule: "0 * * * *" });
    await run(ids.staleAndFailing, "COMPLETED", ago(2 * DAY));
    await run(ids.staleAndFailing, "FAILED", ago(DAY));

    await config(ids.retiredSourceConfig, "retired-source", { schedule: "0 * * * *" });
    await run(ids.retiredSourceConfig, "COMPLETED", ago(2 * DAY));
    await source(ids.retiredSource, "RETIRED", ids.retiredSourceConfig);
    await source(ids.unboundSource, "UNMONITORED", null);

    await insert("import_agents", {
      id: ids.agent, name: "zz-agent", status: "OFFLINE", lastSeenAt: ago(2 * HOUR),
    });
    await config(uuidv7(), "agent-bound", { agentId: ids.agent, enabled: false });

    await insert("credentials", {
      id: uuidv7(), slug: "zz-credential", label: "zz-credential", status: "ACTIVE",
      kind: "STORED", encryptedPayload: { token: "not-real" }, keyVersion: 1, keyHints: {},
      expiresAt: new Date(Date.now() + 3 * DAY).toISOString(),
      createdAt: now(), updatedAt: now(),
    });

    await insert("line_of_businesses", {
      id: ids.lob, name: "Retail", slug: "retail", createdAt: now(), updatedAt: now(),
    });
    await insert("teams", {
      id: ids.team, name: "Core Team", slug: "core-team", createdAt: now(), updatedAt: now(),
    });

    // One component with every operational problem at once.
    await component(ids.component, "broken", { teamOwnerId: ids.team, sunsetAt: ago(DAY) });
    await instance(ids.component, "ERROR", ago(2 * HOUR));
    await instance(ids.component, "ERROR", ago(HOUR));
    await instance(ids.component, "GONE", ago(3 * DAY));
    await instance(ids.component, "RUNNING", ago(HOUR));

    // Retired components raise nothing.
    await component(ids.retiredComponent, "retired-broken", {
      lifecycle: "RETIRED", sunsetAt: ago(DAY),
    });
    await instance(ids.retiredComponent, "ERROR", ago(HOUR));

    // Dependents of "broken": two direct, one through a group, one retired.
    const alpha = await product("alpha", { teamOwnerId: ids.team, lobOwnerId: ids.lob });
    const bravo = await product("bravo", { lobOwnerId: ids.lob });
    const charlie = await product("charlie");
    const delta = await product("delta");
    const gone = await product("retired-dependent", { lifecycle: "RETIRED" });
    for (const productId of [alpha, bravo, gone]) {
      await insert("product_depends_on_component", {
        productId, componentId: ids.component, createdAt: now(),
      });
    }
    await insert("component_groups", {
      id: ids.group, name: "g", slug: "g", createdAt: now(), updatedAt: now(),
    });
    await insert("component_group_members", {
      groupId: ids.group, componentId: ids.component, createdAt: now(),
    });
    for (const productId of [charlie, delta, alpha]) {
      await insert("product_depends_on_component_group", {
        productId, componentGroupId: ids.group, createdAt: now(),
      });
    }
  });

  afterAll(async () => {
    await app?.close();
    await testDb?.cleanup();
  });

  it("requires a session", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/dashboard/attention" });
    expect(res.statusCode).toBe(401);
  });

  it.each(["?extra=1", "?kind=NOPE", "?sort=kind", "?pageSize=101", "?page=0"])(
    "rejects %s",
    async (query) => {
      expect((await read(query)).statusCode).toBe(400);
    },
  );

  it("gives one row per failing importer with count and latest failure", async () => {
    const rows = await byKey(`config:${ids.failing}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "FAILED_RUN",
      kinds: ["FAILED_RUN"],
      label: "github / failing",
      href: `/importers/${ids.failing}/runs/${ids.latestRun}`,
      failureCount: 3,
      owner: null,
      affectedProducts: null,
      detail: `CREDENTIAL_REVOKED: ${QUOTING}`,
    });
    expect(Date.now() - new Date(rows[0].at).getTime()).toBeLessThan(HOUR + 60_000);
    expect(await byKey(`config:${ids.recovered}`)).toHaveLength(0);
  });

  it("raises STALE_SOURCE only without a failed row or a retired source", async () => {
    const [stale] = await byKey(`config:${ids.stale}`);
    expect(stale).toMatchObject({
      kind: "STALE_SOURCE",
      href: `/importers/${ids.stale}`,
      failureCount: null,
    });
    const [failing] = await byKey(`config:${ids.staleAndFailing}`);
    expect(failing.kinds).toEqual(["FAILED_RUN"]);
    expect(await byKey(`config:${ids.retiredSourceConfig}`)).toHaveLength(0);
  });

  it("derives freshness per config and per source in sets", async () => {
    const { freshnessByConfig, freshnessBySource } = await import(
      "../../src/services/freshness-service.js"
    );
    const configs = await freshnessByConfig();
    expect(configs.get(ids.stale)?.state).toBe("STALE");
    expect(configs.get(ids.failing)?.state).toBe("UNSCHEDULED");
    const sources = await freshnessBySource();
    expect(sources.get(ids.staleSource)?.state).toBe("STALE");
    expect(sources.get(ids.retiredSource)).toBeNull();
    expect(sources.get(ids.unboundSource)?.state).toBe("UNMONITORED");
  });

  it("merges a component's problems into one row ranked by the worst", async () => {
    const rows = await byKey(`component:${ids.component}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "INSTANCE_ERROR",
      kinds: ["INSTANCE_ERROR", "INSTANCE_GONE", "SUNSET_OVERDUE_COMPONENT"],
      label: "broken",
      href: "/components/broken",
      failureCount: 2,
      owner: { type: "TEAM", name: "Core Team" },
      affectedProducts: {
        total: 4,
        items: [
          { name: "alpha", slug: "alpha" },
          { name: "bravo", slug: "bravo" },
          { name: "charlie", slug: "charlie" },
        ],
      },
    });
    expect(await byKey(`component:${ids.retiredComponent}`)).toHaveLength(0);
  });

  it("reports unhealthy products with source counts and team-first owner", async () => {
    const products = (await list("?pageSize=100&kind=PRODUCT_ERROR")).data;
    expect(products.map((p: any) => p.label).sort()).toEqual(["alpha", "bravo", "charlie", "delta"]);
    const owner = Object.fromEntries(products.map((p: any) => [p.label, p.owner]));
    expect(owner).toMatchObject({
      alpha: { type: "TEAM", name: "Core Team" },
      bravo: { type: "LOB", name: "Retail" },
      charlie: null,
    });
    expect(products[0]).toMatchObject({ failureCount: 1, affectedProducts: null });
    expect(products[0].at).toBeTruthy();
  });

  it("filters by any of an item's kinds, keeping totals and importerIssues", async () => {
    const gone = await list("?kind=INSTANCE_GONE");
    expect(gone.pagination.total).toBe(1);
    expect(gone.data[0]).toMatchObject({ key: `component:${ids.component}`, kind: "INSTANCE_ERROR" });
    // failing, stale-and-failing, stale, offline agent — whatever the filter.
    expect(gone.importerIssues).toBe(4);
    const importer = await list("?kind=FAILED_RUN,STALE_SOURCE,OFFLINE_AGENT");
    expect(importer.pagination.total).toBe(4);
  });

  it("searches labels and sorts by severity, latest and name", async () => {
    expect((await list("?search=BROK")).pagination.total).toBe(1);
    const { data } = await list();
    const { ATTENTION_KINDS } = await import("@componode/core");
    const ranks = data.map((i: any) => ATTENTION_KINDS.indexOf(i.kind));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(data[0].kind).toBe("FAILED_RUN");
    expect(data[0].key).toBe(`config:${ids.failing}`);
    const latest = (await list("?sort=latest&order=desc&pageSize=100")).data
      .map((i: any) => i.at)
      .filter(Boolean);
    expect(latest).toEqual([...latest].sort().reverse());
    const names = (await list("?sort=name&pageSize=100")).data.map((i: any) => i.label);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });

  it("states the total over all matches while paging through them", async () => {
    for (let i = 0; i < 35; i++) {
      await product(`overdue-${String(i).padStart(2, "0")}`, { sunsetAt: ago((i + 2) * DAY) });
    }
    const query = "?kind=SUNSET_OVERDUE_PRODUCT&pageSize=10";
    const first = await list(query);
    expect(first.data).toHaveLength(10);
    expect(first.pagination).toMatchObject({ total: 35, pageCount: 4, hasNext: true });
    // Sunsets are ordered oldest first.
    expect(first.data[0].label).toBe("overdue-34");
    const keys = new Set<string>();
    for (const page of [1, 2, 3, 4]) {
      for (const item of (await list(`${query}&page=${page}`)).data) keys.add(item.key);
    }
    expect(keys.size).toBe(35);
    expect((await list(`${query}&page=9`)).data).toEqual([]);
  });

  it("shows credential and agent items to ADMIN", async () => {
    const admin = await list("?kind=CREDENTIAL_EXPIRING,OFFLINE_AGENT");
    expect(admin.data.map((i: any) => i.label).sort()).toEqual(["zz-agent", "zz-credential"]);
    expect(admin.data.find((i: any) => i.key === `agent:${ids.agent}`).href).toBe(
      `/agents/${ids.agent}`,
    );
  });

  it.each(["EDITOR", "VIEWER"] as const)(
    "omits admin-only items, names, counts and failure text for %s",
    async (role) => {
      const admin = await list();
      const body = await list("?pageSize=100", role);
      expect(body.pagination.total).toBe(admin.pagination.total - 2);
      expect(body.importerIssues).toBe(3);
      const raw = JSON.stringify(body);
      expect(raw).not.toContain("zz-agent");
      expect(raw).not.toContain("zz-credential");
      expect(raw).not.toContain("CREDENTIAL_EXPIRING");
      expect(raw).not.toContain("OFFLINE_AGENT");
      const [failing] = await byKey(`config:${ids.failing}`, role);
      expect(failing.detail).toBe("Credential problem");
      expect((await list("?kind=OFFLINE_AGENT", role)).pagination.total).toBe(0);
    },
  );

  // The two cases below add rows, so they run after the counting tests.
  it("dates a merged row by the newest of its reasons", async () => {
    const id = uuidv7();
    const sunsetAt = ago(HOUR);
    await component(id, "late-sunset", { sunsetAt });
    await instance(id, "ERROR", ago(3 * DAY));
    const [row] = await byKey(`component:${id}`);
    expect(row).toMatchObject({ kind: "INSTANCE_ERROR", failureCount: 1, at: sunsetAt });
  });

  it.each(["asc", "desc"])("keeps rows without a time last when sort=latest is %s", async (order) => {
    const id = uuidv7();
    await insert("import_agents", {
      id, name: `never-seen-${order}`, status: "OFFLINE", lastSeenAt: null,
    });
    await config(uuidv7(), `bound-${order}`, { agentId: id, enabled: false });
    const { data } = await list(`?sort=latest&order=${order}&pageSize=100`);
    const timeless = data.map((i: any) => i.at === null);
    expect(timeless).toContain(true);
    expect(timeless).toEqual([...timeless].sort((a, b) => Number(a) - Number(b)));
  });

  it("keeps rows without a time last within their kind when severity is reversed", async () => {
    const { data } = await list("?sort=severity&order=desc&kind=OFFLINE_AGENT&pageSize=100");
    const timeless = data.map((i: any) => i.at === null);
    expect(timeless).toContain(true);
    expect(timeless).toContain(false);
    expect(timeless).toEqual([...timeless].sort((a, b) => Number(a) - Number(b)));
  });
});
