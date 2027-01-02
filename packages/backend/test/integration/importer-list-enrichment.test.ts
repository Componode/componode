import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { uuidv7 } from "uuidv7";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { createPersonInDb, createSessionInDb, SESSION_COOKIE_NAME } from "../helpers/api.js";
import { hashPassword } from "../../src/utils/argon2.js";

// Spec 119 US3/US4: freshness on the importer lists, and the list-row joins
// the browser used to make itself.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const now = () => new Date().toISOString();

describe("importer and catalog list enrichments (spec 119)", () => {
  let testDb: TestDb;
  let app: any;
  const sessions = {} as Record<"ADMIN" | "EDITOR" | "VIEWER", string>;
  const ids = {
    stale: uuidv7(),
    fresh: uuidv7(),
    never: uuidv7(),
    retired: uuidv7(),
    latestRun: uuidv7(),
    credential: uuidv7(),
    staleSource: uuidv7(),
    freshSource: uuidv7(),
    retiredSource: uuidv7(),
    unboundSource: uuidv7(),
    component: uuidv7(),
    group: uuidv7(),
    product: uuidv7(),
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
      componentsRetired: 0, ...extra,
    });

  const source = (id: string, status: string, boundConfigId: string | null) =>
    insert("importer_sources", {
      id, importerName: "github", externalIdentity: `github:${id}`, status, boundConfigId,
      createdAt: now(), updatedAt: now(),
    });

  const get = (url: string, role: keyof typeof sessions = "ADMIN") =>
    app.inject({
      method: "GET",
      url: `/api/v1${url}`,
      cookies: { [SESSION_COOKIE_NAME]: sessions[role] },
    });

  const json = async (url: string, role: keyof typeof sessions = "ADMIN") => {
    const res = await get(url, role);
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };

  const row = async (url: string, id: string, role: keyof typeof sessions = "ADMIN") =>
    (await json(url, role)).data.find((r: any) => r.id === id);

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
        username: `enr-${role.toLowerCase()}`, passwordHash, role,
      });
      sessions[role] = (await createSessionInDb(testDb.db, id)).token;
    }

    const hourly = { schedule: "0 * * * *" };
    await config(ids.stale, "stale", hourly);
    await source(ids.staleSource, "ACTIVE", ids.stale);
    await run(ids.stale, "COMPLETED", ago(2 * DAY), { sourceId: ids.staleSource });
    await run(ids.stale, "FAILED", ago(HOUR), {
      id: ids.latestRun, sourceId: ids.staleSource, assetsProcessed: 7,
      errorMessage: "zz-secret failure",
    });

    await config(ids.fresh, "fresh", { schedule: "0 0 1 1 *" });
    await source(ids.freshSource, "ACTIVE", ids.fresh);
    await run(ids.fresh, "COMPLETED", ago(1000), {
      sourceId: ids.freshSource, assetsCreated: 4, assetsUpdated: 2,
    });

    await config(ids.never, "never", hourly);

    await config(ids.retired, "retired", hourly);
    await source(ids.retiredSource, "RETIRED", ids.retired);
    await run(ids.retired, "COMPLETED", ago(3 * DAY), { sourceId: ids.retiredSource });
    await source(ids.unboundSource, "UNMONITORED", null);

    await insert("credentials", {
      id: ids.credential, slug: "zz-credential", label: "zz-credential", status: "ACTIVE",
      kind: "STORED", encryptedPayload: { token: "not-real" }, keyVersion: 1, keyHints: {},
      createdAt: now(), updatedAt: now(),
    });
    await insert("importer_config_credentials", {
      configId: ids.stale, credentialId: ids.credential,
    });

    await insert("import_agents", { id: uuidv7(), name: "a-offline", status: "OFFLINE" });
    await insert("import_agents", { id: uuidv7(), name: "a-never", status: "NEVER_CONNECTED" });
    await insert("import_agents", { id: uuidv7(), name: "a-online", status: "CONNECTED" });

    await insert("components", {
      id: ids.component, name: "svc", slug: "svc", category: "REPOSITORY", provider: "GITHUB",
      resourceType: "repo", lifecycle: "ACTIVE", createdAt: now(), updatedAt: now(),
    });
    for (const [status, lastSeenAt] of [
      ["RUNNING", ago(2 * HOUR)],
      ["GONE", ago(HOUR)],
    ]) {
      const id = uuidv7();
      await insert("component_instances", {
        id, componentId: ids.component, environment: "PRODUCTION", externalId: id,
        slug: `i-${id}`, status, lastSeenAt, createdAt: now(), updatedAt: now(),
      });
    }
    await insert("component_groups", {
      id: ids.group, name: "Edge", slug: "edge", createdAt: now(), updatedAt: now(),
    });
    await insert("component_group_members", {
      groupId: ids.group, componentId: ids.component, createdAt: now(),
    });
    await insert("digital_products", {
      id: ids.product, name: "shop", slug: "shop", type: "BUSINESS_CAPABILITY",
      lifecycle: "ACTIVE", createdAt: now(), updatedAt: now(),
    });
    await insert("product_depends_on_component", {
      productId: ids.product, componentId: ids.component, createdAt: now(),
    });
  });

  afterAll(async () => {
    await app?.close();
    await testDb?.cleanup();
  });

  describe("freshness (US3)", () => {
    it("is on every config row; a retired source leaves none", async () => {
      const states = Object.fromEntries(
        (await json("/importer-configs", "VIEWER")).data.map((c: any) => [
          c.label,
          c.freshness?.state ?? null,
        ]),
      );
      expect(states).toEqual({
        stale: "STALE",
        fresh: "FRESH",
        never: "NEVER_IMPORTED",
        retired: null,
      });
    });

    it("filters configs by a CSV of states with matching totals", async () => {
      const one = await json("/importer-configs?freshness=NEVER_IMPORTED");
      expect(one.data.map((c: any) => c.label)).toEqual(["never"]);
      expect(one.pagination.total).toBe(1);
      const two = await json("/importer-configs?freshness=STALE,FRESH&sort=name&order=asc");
      expect(two.data.map((c: any) => c.label)).toEqual(["fresh", "stale"]);
      const none = await json("/importer-configs?freshness=UNMONITORED");
      expect(none.pagination.total).toBe(0);
      expect((await get("/importer-configs?freshness=OLD")).statusCode).toBe(400);
    });

    it("is on source list and detail, and filterable", async () => {
      expect((await row("/importer-sources", ids.staleSource)).freshness.state).toBe("STALE");
      expect((await row("/importer-sources", ids.retiredSource)).freshness).toBeNull();
      // The detail read derives one Source on its own; it must agree with the list.
      for (const id of [ids.staleSource, ids.retiredSource, ids.unboundSource]) {
        const detail = (await json(`/importer-sources/${id}`)).source.freshness;
        expect(detail).toEqual((await row("/importer-sources", id)).freshness);
      }
      expect((await json(`/importer-sources/${ids.unboundSource}`)).source.freshness.state).toBe(
        "UNMONITORED",
      );
      const stale = await json("/importer-sources?freshness=STALE");
      expect(stale.data.map((s: any) => s.id)).toEqual([ids.staleSource]);
      expect(stale.pagination.total).toBe(1);
      expect((await json("/importer-sources?freshness=NEVER_IMPORTED")).pagination.total).toBe(0);
      expect((await get("/importer-sources?freshness=stale")).statusCode).toBe(400);
    });

    it("counts on the dashboard what the filtered lists return", async () => {
      const { freshness } = await json("/dashboard/gaps");
      for (const [state, count] of Object.entries(freshness.sources)) {
        const list = await json(`/importer-sources?freshness=${state}`);
        expect(list.pagination.total, state).toBe(count);
      }
      const never = await json("/importer-configs?freshness=NEVER_IMPORTED");
      expect(never.pagination.total).toBe(freshness.neverImportedConfigs);
    });

    it("never changes product health", async () => {
      // The only data for this product's component is from a stale source.
      await insert("source_component_memberships", {
        id: uuidv7(), sourceId: ids.staleSource, componentId: ids.component, active: true,
        createdAt: now(), updatedAt: now(),
      });
      const detail = await json("/products/shop");
      expect(detail.health.status).toBe("RUNNING");
    });
  });

  describe("config list rows (US4)", () => {
    it("carry the newest run and a 14-day history without failure text", async () => {
      const stale = await row("/importer-configs", ids.stale, "VIEWER");
      expect(stale.lastRun).toMatchObject({
        id: ids.latestRun, status: "FAILED", assetsProcessed: 7,
      });
      expect(stale.lastRun.completedAt).toBeTruthy();
      expect(JSON.stringify(stale)).not.toContain("zz-secret");
      const fresh = await row("/importer-configs", ids.fresh);
      expect(fresh.runHistory).toHaveLength(14);
      expect(fresh.runHistory.at(-1)).toMatchObject({ created: 4, updated: 2, failed: 0 });
      const never = await row("/importer-configs", ids.never);
      expect(never.lastRun).toBeNull();
    });

    it("name credentials for ADMIN only", async () => {
      expect((await row("/importer-configs", ids.stale)).credentials).toEqual([
        { id: ids.credential, label: "zz-credential" },
      ]);
      expect((await row("/importer-configs", ids.fresh)).credentials).toEqual([]);
      for (const role of ["EDITOR", "VIEWER"] as const) {
        const body = await json("/importer-configs", role);
        expect(body.data.every((c: any) => c.credentials === null)).toBe(true);
        expect(JSON.stringify(body)).not.toContain("zz-credential");
      }
    });
  });

  it("accepts a CSV of agent statuses", async () => {
    const body = await json("/agents?status=OFFLINE,NEVER_CONNECTED&pageSize=1");
    expect(body.pagination.total).toBe(2);
    expect((await get("/agents?status=OFFLINE,NOPE")).statusCode).toBe(400);
  });

  it("enriches product component refs as the components list does", async () => {
    const detail = await json("/products/shop", "VIEWER");
    const listed = (await json("/components")).data.find((c: any) => c.id === ids.component);
    const [ref] = detail.components.declared;
    expect(ref).toMatchObject({
      provider: "GITHUB",
      resourceType: "repo",
      instanceCount: 1,
      componentGroups: [{ name: "Edge" }],
    });
    expect(ref.instanceCount).toBe(listed.instanceCount);
    expect(ref.lastSeenAt).toBe(listed.lastSeenAt);
  });
});
