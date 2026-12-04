import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { loginAs, SESSION_COOKIE_NAME } from "../helpers/api.js";
import { uuidv7 } from "uuidv7";

const ADMIN_USERNAME = "admin";
const ADMIN_PASSWORD = "AdminPassword123!";

function now() {
  return new Date().toISOString();
}

async function mkProduct(testDb: TestDb, slug: string, type = "CUSTOMER_FACING") {
  const id = uuidv7();
  await testDb.db
    .insertInto("digital_products")
    .values({
      id,
      name: slug,
      slug,
      description: null,
      type,
      lifecycle: "ACTIVE",
      lobOwnerId: null,
      teamOwnerId: null,
      links: [],
      tags: [],
      criticality: null,
      sunsetAt: null,
      createdBy: null,
      updatedBy: null,
      createdAt: now(),
      updatedAt: now(),
    } as never)
    .execute();
  return { id, name: slug, slug };
}

async function mkComponent(
  testDb: TestDb,
  slug: string,
  over: { category?: string; lifecycle?: string; resourceType?: string } = {},
) {
  const id = uuidv7();
  await testDb.db
    .insertInto("components")
    .values({
      id,
      name: slug,
      slug,
      category: over.category ?? "CONTAINER",
      provider: "DOCKER",
      resourceType: over.resourceType ?? "docker:container",
      lifecycle: over.lifecycle ?? "ACTIVE",
      teamOwnerId: null,
      externalId: null,
      details: null,
      links: [],
      tags: [],
      sunsetAt: null,
      lastSeenAt: null,
      lastSeenInRunId: null,
      createdBy: null,
      updatedBy: null,
      createdAt: now(),
      updatedAt: now(),
    } as never)
    .execute();
  return { id, name: slug, slug };
}

async function mkGroup(testDb: TestDb, slug: string) {
  const id = uuidv7();
  await testDb.db
    .insertInto("component_groups")
    .values({
      id,
      name: slug,
      slug,
      description: null,
      lifecycle: "ACTIVE",
      teamOwnerId: null,
      autoSourceId: null,
      autoGroupKey: null,
      createdBy: null,
      updatedBy: null,
      createdAt: now(),
      updatedAt: now(),
    } as never)
    .execute();
  return { id, name: slug, slug };
}

async function mkInstance(testDb: TestDb, componentId: string, slug: string, status = "RUNNING") {
  const id = uuidv7();
  await testDb.db
    .insertInto("component_instances")
    .values({
      id,
      componentId,
      environment: "PRODUCTION",
      environmentOverride: null,
      environmentOverriddenBy: null,
      environmentOverriddenAt: null,
      url: null,
      region: null,
      status,
      version: null,
      deployedAt: null,
      rawConfig: null,
      externalId: `${slug}-external`,
      slug,
      lastSeenAt: null,
      lastSeenInRunId: null,
      createdBy: null,
      updatedBy: null,
      createdAt: now(),
      updatedAt: now(),
    } as never)
    .execute();
  return id;
}

async function mkSource(testDb: TestDb, slug: string, topologyEnabled: boolean) {
  const configId = uuidv7();
  const sourceId = uuidv7();
  await testDb.db
    .insertInto("importer_configs")
    .values({
      id: configId,
      importerName: "docker",
      label: `${slug}-config`,
      scope: { importObservedTopology: topologyEnabled },
      secretRefs: [],
      schedule: null,
      enabled: true,
      agentId: null,
      createdBy: null,
      updatedBy: null,
      createdAt: now(),
      updatedAt: now(),
    } as never)
    .execute();
  await testDb.db
    .insertInto("importer_sources")
    .values({
      id: sourceId,
      importerName: "docker",
      externalIdentity: `${slug}-source`,
      label: `${slug}-source`,
      status: "ACTIVE",
      boundConfigId: configId,
      firstSeenInRunId: null,
      lastSeenInRunId: null,
      createdAt: now(),
      updatedAt: now(),
    } as never)
    .execute();
  return { configId, sourceId };
}

async function addClaim(
  testDb: TestDb,
  table: "observed_runs_on_claims" | "observed_attached_to_claims" | "observed_mounts_claims",
  input: { subjectInstanceId: string; targetComponentId: string; sourceId: string; destination?: string },
) {
  await testDb.db
    .insertInto(table)
    .values({
      id: uuidv7(),
      subjectInstanceId: input.subjectInstanceId,
      targetComponentId: input.targetComponentId,
      sourceId: input.sourceId,
      importRunId: null,
      ...(table === "observed_mounts_claims" ? { destination: input.destination ?? "/data" } : {}),
    } as never)
    .execute();
}

async function seedProductScope(testDb: TestDb) {
  const suffix = uuidv7().slice(-8);
  const n = (base: string) => `pw094-${base}-${suffix}`;
  const root = await mkProduct(testDb, n("root"));
  const child = await mkProduct(testDb, n("child"));
  const platform = await mkProduct(testDb, n("platform"), "PLATFORM");

  const direct = await mkComponent(testDb, n("direct"));
  const groupMember = await mkComponent(testDb, n("group-member"));
  const inherited = await mkComponent(testDb, n("inherited"));
  const multi = await mkComponent(testDb, n("multi"));
  const zero = await mkComponent(testDb, n("zero"));
  const gone = await mkComponent(testDb, n("gone"));
  const platformInternal = await mkComponent(testDb, n("platform-internal"));

  const engine = await mkComponent(testDb, n("engine"), { category: "COMPUTE", resourceType: "docker:engine" });
  const network = await mkComponent(testDb, n("network"), { category: "NETWORK", resourceType: "docker:network" });
  const volume = await mkComponent(testDb, n("volume"), { category: "STORAGE", resourceType: "docker:volume" });
  const hiddenTarget = await mkComponent(testDb, n("hidden-target"), { category: "NETWORK" });
  const retiredTarget = await mkComponent(testDb, n("retired-target"), { category: "NETWORK", lifecycle: "RETIRED" });

  const group = await mkGroup(testDb, n("group"));
  await testDb.db.insertInto("component_group_members").values([
    { componentId: groupMember.id, groupId: group.id },
    { componentId: multi.id, groupId: group.id },
  ] as never).execute();

  for (const component of [direct, multi, zero, gone]) {
    await testDb.db
      .insertInto("product_depends_on_component")
      .values({ productId: root.id, componentId: component.id } as never)
      .execute();
  }
  await testDb.db
    .insertInto("product_depends_on_component_group")
    .values({ productId: root.id, componentGroupId: group.id } as never)
    .execute();
  await testDb.db
    .insertInto("product_composes")
    .values({ parentId: root.id, childId: child.id } as never)
    .execute();
  await testDb.db
    .insertInto("product_depends_on_component")
    .values({ productId: child.id, componentId: inherited.id } as never)
    .execute();
  await testDb.db
    .insertInto("product_consumes_from")
    .values({ consumerId: root.id, platformId: platform.id } as never)
    .execute();
  await testDb.db
    .insertInto("product_depends_on_component")
    .values({ productId: platform.id, componentId: platformInternal.id } as never)
    .execute();

  const visible = await mkSource(testDb, n("visible"), true);
  const hidden = await mkSource(testDb, n("hidden"), false);

  const directInstance = await mkInstance(testDb, direct.id, n("direct-inst"));
  const groupInstance = await mkInstance(testDb, groupMember.id, n("group-inst"));
  const inheritedInstance = await mkInstance(testDb, inherited.id, n("inherited-inst"));
  const multiInstance = await mkInstance(testDb, multi.id, n("multi-inst"));
  const goneInstance = await mkInstance(testDb, gone.id, n("gone-inst"), "GONE");
  const platformInstance = await mkInstance(testDb, platformInternal.id, n("platform-inst"));

  // Two relations to the same target still count as one distinct target.
  await addClaim(testDb, "observed_runs_on_claims", { subjectInstanceId: directInstance, targetComponentId: engine.id, sourceId: visible.sourceId });
  await addClaim(testDb, "observed_attached_to_claims", { subjectInstanceId: directInstance, targetComponentId: engine.id, sourceId: visible.sourceId });
  await addClaim(testDb, "observed_mounts_claims", { subjectInstanceId: directInstance, targetComponentId: volume.id, sourceId: visible.sourceId, destination: "/var/lib/payments" });
  await addClaim(testDb, "observed_runs_on_claims", { subjectInstanceId: directInstance, targetComponentId: hiddenTarget.id, sourceId: hidden.sourceId });
  await addClaim(testDb, "observed_runs_on_claims", { subjectInstanceId: directInstance, targetComponentId: retiredTarget.id, sourceId: visible.sourceId });

  await addClaim(testDb, "observed_attached_to_claims", { subjectInstanceId: groupInstance, targetComponentId: network.id, sourceId: visible.sourceId });
  await addClaim(testDb, "observed_mounts_claims", { subjectInstanceId: inheritedInstance, targetComponentId: volume.id, sourceId: visible.sourceId, destination: "/mnt/inherited" });
  await addClaim(testDb, "observed_runs_on_claims", { subjectInstanceId: multiInstance, targetComponentId: engine.id, sourceId: visible.sourceId });
  await addClaim(testDb, "observed_attached_to_claims", { subjectInstanceId: goneInstance, targetComponentId: network.id, sourceId: visible.sourceId });
  await addClaim(testDb, "observed_runs_on_claims", { subjectInstanceId: platformInstance, targetComponentId: engine.id, sourceId: visible.sourceId });

  return { root, child, platform, group, direct, groupMember, inherited, multi, zero, gone, platformInternal, engine, network, volume };
}

describe("product supporting-infrastructure summary", () => {
  let testDb: TestDb;
  let app: any;
  let adminSession: string;
  const saved: Record<string, string | undefined> = {};

  beforeAll(async () => {
    for (const k of ["DATABASE_URL", "NODE_ENV", "BOOTSTRAP_ADMIN_USERNAME", "BOOTSTRAP_ADMIN_PASSWORD"]) {
      saved[k] = process.env[k];
    }
    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    process.env.BOOTSTRAP_ADMIN_USERNAME = ADMIN_USERNAME;
    process.env.BOOTSTRAP_ADMIN_PASSWORD = ADMIN_PASSWORD;

    const { bootstrapAdmin } = await import("../../src/services/bootstrap-service.js");
    await bootstrapAdmin();
    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();
    adminSession = (await loginAs(app, ADMIN_USERNAME, ADMIN_PASSWORD))!;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await testDb?.cleanup();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const authed = () => ({ cookies: { [SESSION_COOKIE_NAME]: adminSession } });

  it("requires authentication, rejects unknown or malformed query params, and returns 404 for an unknown product", async () => {
    const seeded = await seedProductScope(testDb);
    const path = `/api/v1/products/${seeded.root.slug}/supporting-infrastructure/summary`;

    const unauthenticated = await app.inject({ method: "GET", url: path });
    expect(unauthenticated.statusCode).toBe(401);

    for (const suffix of ["unknown=true", "includeGone=banana"]) {
      const bad = await app.inject({ method: "GET", url: `${path}?${suffix}`, ...authed() });
      expect(bad.statusCode, suffix).toBe(400);
      expect(bad.json().code).toBe("VALIDATION_FAILED");
    }

    const missing = await app.inject({
      method: "GET",
      url: "/api/v1/products/no-such-product/supporting-infrastructure/summary",
      ...authed(),
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe("NOT_FOUND");
  });

  it("aggregates direct, group, inherited, deduplicated, gone, hidden, retired-target, and consumed-platform scope honestly", async () => {
    const seeded = await seedProductScope(testDb);
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/products/${seeded.root.slug}/supporting-infrastructure/summary`,
      ...authed(),
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.product).toEqual({ id: seeded.root.id, name: seeded.root.name, slug: seeded.root.slug });
    expect(body.includeGone).toBe(false);
    expect(body.scope).toEqual({
      reachableComponentCount: 6,
      componentsWithVisibleSupport: 4,
      componentsWithoutVisibleSupport: 2,
      hiddenClaimCount: 1,
    });
    expect(body.components).toHaveLength(6);
    const byId = new Map(body.components.map((entry: any) => [entry.component.id, entry]));

    const direct = byId.get(seeded.direct.id);
    expect(direct.visibleTargetCount).toBe(2);
    expect(direct.hiddenClaimCount).toBe(1);
    expect(direct.depSources).toEqual([{ kind: "DIRECT" }]);
    expect(direct.component).toMatchObject({
      id: seeded.direct.id,
      name: seeded.direct.name,
      slug: seeded.direct.slug,
      category: "CONTAINER",
      provider: "DOCKER",
      resourceType: "docker:container",
      lifecycle: "ACTIVE",
    });

    expect(byId.get(seeded.groupMember.id).visibleTargetCount).toBe(1);
    expect(byId.get(seeded.groupMember.id).depSources).toEqual([
      { kind: "GROUP", group: { id: seeded.group.id, name: seeded.group.name, slug: seeded.group.slug } },
    ]);
    expect(byId.get(seeded.inherited.id).visibleTargetCount).toBe(1);
    expect(byId.get(seeded.inherited.id).depSources).toEqual([
      { kind: "INHERITED", product: { id: seeded.child.id, name: seeded.child.name, slug: seeded.child.slug } },
    ]);
    expect(byId.get(seeded.multi.id).depSources).toEqual([
      { kind: "DIRECT" },
      { kind: "GROUP", group: { id: seeded.group.id, name: seeded.group.name, slug: seeded.group.slug } },
    ]);
    expect(byId.get(seeded.zero.id).visibleTargetCount).toBe(0);
    expect(byId.get(seeded.gone.id).visibleTargetCount).toBe(0);
    expect(byId.has(seeded.platformInternal.id)).toBe(false);

    const includeGone = await app.inject({
      method: "GET",
      url: `/api/v1/products/${seeded.root.slug}/supporting-infrastructure/summary?includeGone=true`,
      ...authed(),
    });
    expect(includeGone.statusCode).toBe(200);
    const goneBody = includeGone.json();
    expect(goneBody.includeGone).toBe(true);
    expect(goneBody.scope).toMatchObject({
      reachableComponentCount: 6,
      componentsWithVisibleSupport: 5,
      componentsWithoutVisibleSupport: 1,
    });
    const goneById = new Map(goneBody.components.map((entry: any) => [entry.component.id, entry]));
    expect(goneById.get(seeded.gone.id).visibleTargetCount).toBe(1);

    const before = await testDb.db
      .selectFrom("observed_runs_on_claims")
      .select((eb) => eb.fn.countAll().as("count"))
      .executeTakeFirstOrThrow();
    const reread = await app.inject({
      method: "GET",
      url: `/api/v1/products/${seeded.root.slug}/supporting-infrastructure/summary`,
      ...authed(),
    });
    expect(reread.statusCode).toBe(200);
    const after = await testDb.db
      .selectFrom("observed_runs_on_claims")
      .select((eb) => eb.fn.countAll().as("count"))
      .executeTakeFirstOrThrow();
    expect(Number(after.count)).toBe(Number(before.count));
  });

  it("returns an honest zero-component scope for a product with no reachable components", async () => {
    const product = await mkProduct(testDb, `pw094-empty-${uuidv7().slice(-8)}`);
    const res = await app.inject({
      method: "GET",
      url: `/api/v1/products/${product.slug}/supporting-infrastructure/summary`,
      ...authed(),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      includeGone: false,
      scope: {
        reachableComponentCount: 0,
        componentsWithVisibleSupport: 0,
        componentsWithoutVisibleSupport: 0,
        hiddenClaimCount: 0,
      },
      components: [],
    });
  });
});
