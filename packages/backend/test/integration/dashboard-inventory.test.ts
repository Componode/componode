import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { uuidv7 } from "uuidv7";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { createPersonInDb, createSessionInDb, SESSION_COOKIE_NAME } from "../helpers/api.js";
import { hashPassword } from "../../src/utils/argon2.js";

// Spec 119 FR-003/FR-004/FR-005: dashboard inventory and gaps. Every linked
// count is compared with the list it links to.

const DAY = 24 * 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const now = () => new Date().toISOString();

describe("dashboard inventory and gaps (spec 119)", () => {
  let testDb: TestDb;
  let app: any;
  let session: string;

  const insert = (table: string, values: Record<string, unknown>) =>
    testDb.db.insertInto(table as any).values(values as any).execute();

  const product = (slug: string, extra: Record<string, unknown> = {}) =>
    insert("digital_products", {
      id: uuidv7(), name: slug, slug, type: "BUSINESS_CAPABILITY", lifecycle: "ACTIVE",
      createdAt: now(), updatedAt: now(), ...extra,
    });

  const component = async (slug: string, extra: Record<string, unknown> = {}) => {
    const id = uuidv7();
    await insert("components", {
      id, name: slug, slug, category: "REPOSITORY", provider: "GITHUB", resourceType: "repo",
      lifecycle: "ACTIVE", createdAt: now(), updatedAt: now(), ...extra,
    });
    return id;
  };

  const instance = (componentId: string, status: string) => {
    const id = uuidv7();
    return insert("component_instances", {
      id, componentId, environment: "PRODUCTION", externalId: id, slug: `i-${id}`,
      status, lastSeenAt: now(), createdAt: now(), updatedAt: now(),
    });
  };

  const config = async (label: string, extra: Record<string, unknown> = {}) => {
    const id = uuidv7();
    await insert("importer_configs", {
      id, importerName: "github", label, scope: {}, enabled: true,
      createdAt: now(), updatedAt: now(), ...extra,
    });
    return id;
  };

  const get = async (url: string) => {
    const res = await app.inject({
      method: "GET",
      url: `/api/v1${url}`,
      cookies: { [SESSION_COOKIE_NAME]: session },
    });
    expect(res.statusCode).toBe(200);
    return res.json();
  };

  const listTotal = async (url: string) => (await get(url)).pagination.total as number;

  beforeAll(async () => {
    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();

    const viewer = await createPersonInDb(testDb.db, {
      username: "inv-viewer",
      passwordHash: await hashPassword("RolePassword123!"),
      role: "VIEWER",
    });
    session = (await createSessionInDb(testDb.db, viewer)).token;

    await product("recent");
    await product("old", { type: "PLATFORM", createdAt: ago(10 * DAY) });
    await product("retired", { lifecycle: "RETIRED" });

    const running = await component("running");
    await instance(running, "RUNNING");
    await instance(running, "ERROR");
    await instance(running, "GONE");
    await component("manual-old", { createdAt: ago(10 * DAY) });
    const goneOnly = await component("gone-only");
    await instance(goneOnly, "GONE");
    const retired = await component("retired", { lifecycle: "RETIRED" });
    await instance(retired, "RUNNING");

    const library = await component("lib", { category: "LIBRARY" });
    await instance(library, "RUNNING");
    await component("lib-retired", { category: "LIBRARY", lifecycle: "RETIRED" });
    const libraryGone = await component("lib-gone", { category: "LIBRARY" });
    await instance(libraryGone, "GONE");

    const completed = await config("completed");
    await insert("import_runs", {
      id: uuidv7(), configId: completed, status: "COMPLETED", startedAt: now(),
      completedAt: now(), createdAt: now(), assetsProcessed: 4, assetsCreated: 0,
      assetsUpdated: 0, instancesOrphaned: 0, componentsRetired: 0,
    });
    await config("never");
    const paused = await config("paused-never", { enabled: false });
    for (const [status, boundConfigId] of [
      ["ACTIVE", paused],
      ["UNMONITORED", null],
      ["RETIRED", null],
    ] as const) {
      const id = uuidv7();
      await insert("importer_sources", {
        id, importerName: "github", externalIdentity: `github:${id}`, status, boundConfigId,
        createdAt: now(), updatedAt: now(),
      });
    }
  });

  afterAll(async () => {
    await app?.close();
    await testDb?.cleanup();
  });

  it("counts non-retired products, matching the default product list", async () => {
    const { products, components, instances, deltas } = await get("/dashboard/summary");
    expect(products.total).toBe(2);
    expect(products.byType).toMatchObject({ BUSINESS_CAPABILITY: 1, PLATFORM: 1 });
    expect(deltas.products).toBe(1);
    expect(await listTotal("/products?lifecycle=ACTIVE&includeRetired=true")).toBe(2);
  });

  it("counts components without libraries, retired or gone-only ones", async () => {
    const { products, components, instances, deltas } = await get("/dashboard/summary");
    expect(components).toEqual({ total: 2, libraries: 1 });
    expect(deltas.components).toBe(1);
    expect(await listTotal("/components?lifecycle=ACTIVE&includeRetired=true")).toBe(2);
    expect(
      await listTotal("/components?category=LIBRARY&lifecycle=ACTIVE&includeRetired=true"),
    ).toBe(1);
  });

  it("counts instances on active non-library components, GONE apart", async () => {
    const { products, components, instances, deltas } = await get("/dashboard/summary");
    expect(instances).toEqual({
      total: 2,
      byStatus: { RUNNING: 1, STOPPED: 0, ERROR: 1 },
      gone: 2,
    });
    expect(deltas.instances).toBe(2);
  });

  it("counts enabled importers, matching the filtered importer list", async () => {
    const { activeImporters, lastImportAt } = await get("/dashboard/summary");
    expect(activeImporters).toBe(2);
    expect(await listTotal("/importer-configs?enabled=true")).toBe(2);
    expect(lastImportAt).not.toBeNull();
  });

  it("carries no gap figures on the summary", async () => {
    expect(await get("/dashboard/summary")).not.toHaveProperty("coverage");
  });

  it("requires a session for the gaps read", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/dashboard/gaps" });
    expect(res.statusCode).toBe(401);
  });

  it("returns coverage and freshness counts, leaving retired Sources out", async () => {
    const { coverage, freshness } = await get("/dashboard/gaps");
    expect(coverage.components.active).toBe(2);
    expect(coverage.products.total).toBe(2);
    expect(freshness.sources).toEqual({
      FRESH: 0,
      STALE: 0,
      UNSCHEDULED: 0,
      NEVER_IMPORTED: 1,
      UNMONITORED: 1,
    });
    expect(freshness.neverImportedConfigs).toBe(2);
  });
});
