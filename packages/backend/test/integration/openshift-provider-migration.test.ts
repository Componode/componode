import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { uuidv7 } from "uuidv7";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { up, down } from "../../src/db/migrations/040_openshift_provider.js";

// Spec 097 T006 — migration 040 rebuilds components_provider_check from
// COMPONENT_PROVIDERS so OPENSHIFT is a valid provider (ADR-013 pattern,
// ADR-138). `down` restores the previous list and refuses while OPENSHIFT
// rows exist.

const now = () => new Date().toISOString();

async function insertComponent(db: TestDb["db"], provider: string) {
  const id = uuidv7();
  await db
    .insertInto("components")
    .values({
      id,
      name: `c-${id.slice(-12)}`,
      slug: `c-${id.slice(-12)}`,
      category: "CONTAINER_ORCHESTRATION",
      provider,
      resourceType: "Cluster",
      lifecycle: "ACTIVE",
      teamOwnerId: null,
      externalId: `ocp::${id}`,
      details: null,
      sunsetAt: null,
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

describe("migration 040 — OPENSHIFT provider", () => {
  let testDb: TestDb | null = null;
  beforeEach(async () => {
    testDb = await startTestDb();
  });
  afterEach(async () => {
    await testDb?.cleanup();
    testDb = null;
  });

  it("accepts OPENSHIFT and still rejects unknown providers", async () => {
    const { db } = testDb!;
    await expect(insertComponent(db, "OPENSHIFT")).resolves.toBeTruthy();
    await expect(insertComponent(db, "NOT_A_PROVIDER")).rejects.toThrow();
  });

  it("down removes OPENSHIFT from the CHECK and up restores it", async () => {
    const { db } = testDb!;
    await down(db as never);
    await expect(insertComponent(db, "OPENSHIFT")).rejects.toThrow();
    await expect(insertComponent(db, "KUBERNETES")).resolves.toBeTruthy();
    await up(db as never);
    await expect(insertComponent(db, "OPENSHIFT")).resolves.toBeTruthy();
  });

  it("up is idempotent over the current provider list", async () => {
    const { db } = testDb!;
    await up(db as never);
    await expect(insertComponent(db, "DOCKER")).resolves.toBeTruthy();
  });

  it("down fails safely while OPENSHIFT components exist", async () => {
    const { db } = testDb!;
    await insertComponent(db, "OPENSHIFT");
    await expect(down(db as never)).rejects.toThrow(/OPENSHIFT/);
    // CHECK untouched: OPENSHIFT inserts still work.
    await expect(insertComponent(db, "OPENSHIFT")).resolves.toBeTruthy();
  });
});
