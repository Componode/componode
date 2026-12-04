import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { uuidv7 } from "uuidv7";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";

const now = () => new Date().toISOString();

async function seedFixture(db: TestDb["db"], suffix: string) {
  const componentId = uuidv7();
  const targetId = uuidv7();
  const instanceId = uuidv7();
  const sourceId = uuidv7();
  for (const [id, kind] of [
    [componentId, "app"],
    [targetId, "target"],
  ] as const) {
    await db.insertInto("components").values({
      id,
      name: `${kind}-${suffix}`,
      slug: `${kind}-${suffix}`,
      category: "COMPUTE",
      provider: "OTHER",
      resourceType: `test:${kind}`,
      lifecycle: "ACTIVE",
      externalId: `test:${kind}:${suffix}`,
      createdAt: now(),
      updatedAt: now(),
    } as never).execute();
  }
  await db.insertInto("component_instances").values({
    id: instanceId,
    componentId,
    environment: "PRODUCTION",
    environmentOverride: null,
    environmentOverriddenBy: null,
    environmentOverriddenAt: null,
    status: "RUNNING",
    externalId: `instance-${suffix}`,
    slug: `instance-${suffix}`,
    createdAt: now(),
    updatedAt: now(),
  } as never).execute();
  await db.insertInto("importer_sources").values({
    id: sourceId,
    importerName: "github",
    externalIdentity: `org/source-${suffix}`,
    status: "ACTIVE",
    createdAt: now(),
    updatedAt: now(),
  } as never).execute();
  return { componentId, targetId, instanceId, sourceId };
}

function claimValues(
  fixture: { targetId: string; instanceId: string; sourceId: string },
  extra: Record<string, unknown> = {},
) {
  return {
    id: uuidv7(),
    subjectInstanceId: fixture.instanceId,
    targetComponentId: fixture.targetId,
    sourceId: fixture.sourceId,
    importRunId: null,
    createdAt: now(),
    lastObservedAt: now(),
    updatedAt: now(),
    ...extra,
  } as never;
}

describe("migration 039 — observed topology claims", () => {
  let testDb: TestDb | null = null;
  beforeAll(async () => {
    testDb = await startTestDb();
  });
  afterAll(async () => {
    await testDb?.cleanup();
    testDb = null;
  });

  it("enforces per-source claim identity, mount destination, and indexes exist", async () => {
    const db = testDb!.db;
    const fixture = await seedFixture(db, "identity");
    for (const table of ["observed_runs_on_claims", "observed_attached_to_claims"] as const) {
      await db.insertInto(table).values(claimValues(fixture)).execute();
      await expect(db.insertInto(table).values(claimValues(fixture)).execute()).rejects.toThrow();
    }

    await db.insertInto("observed_mounts_claims").values(claimValues(fixture, { destination: "/data" })).execute();
    await expect(
      db.insertInto("observed_mounts_claims").values(claimValues(fixture, { destination: "/data" })).execute(),
    ).rejects.toThrow();
    await db.insertInto("observed_mounts_claims").values(claimValues(fixture, { destination: "/backup" })).execute();
    await expect(
      db.insertInto("observed_mounts_claims").values(claimValues(fixture, { destination: "" })).execute(),
    ).rejects.toThrow();
    await expect(
      db.insertInto("observed_mounts_claims").values(claimValues(fixture, { destination: null })).execute(),
    ).rejects.toThrow();
  });

  it("cascades claims when either the subject instance or target component is deleted", async () => {
    const db = testDb!.db;
    const fixture = await seedFixture(db, "cascade");
    for (const table of [
      "observed_runs_on_claims",
      "observed_attached_to_claims",
      "observed_mounts_claims",
    ] as const) {
      await db.insertInto(table).values(
        claimValues(fixture, table === "observed_mounts_claims" ? { destination: "/data" } : {}),
      ).execute();
    }
    await db.deleteFrom("component_instances").where("id", "=", fixture.instanceId).execute();
    for (const table of [
      "observed_runs_on_claims",
      "observed_attached_to_claims",
      "observed_mounts_claims",
    ] as const) {
      expect(
        await db.selectFrom(table).selectAll().where("sourceId", "=", fixture.sourceId).execute(),
      ).toHaveLength(0);
    }

    const targetFixture = await seedFixture(db, "target-cascade");
    await db.insertInto("observed_runs_on_claims").values(claimValues(targetFixture)).execute();
    await db.deleteFrom("components").where("id", "=", targetFixture.targetId).execute();
    expect(
      await db
        .selectFrom("observed_runs_on_claims")
        .selectAll()
        .where("sourceId", "=", targetFixture.sourceId)
        .execute(),
    ).toHaveLength(0);
  });

  it("keeps rollback order reverse-dependent and droppable", () => {
    const source = readFileSync("src/db/migrations/039_observed_topology_claims.ts", "utf8");
    expect(source).toContain("for (const table of [...TABLES].reverse())");
    expect(source).toContain("dropTable(table)");
    expect(source).toMatch(/TABLES = \[[\s\S]*observed_runs_on_claims[\s\S]*observed_attached_to_claims[\s\S]*observed_mounts_claims/);
  });
});
