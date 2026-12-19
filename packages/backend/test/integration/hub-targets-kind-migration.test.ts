import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { sql, type Kysely } from "kysely";
import { uuidv7 } from "uuidv7";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { up, down } from "../../src/db/migrations/041_hub_targets_kind.js";
import { down as down042 } from "../../src/db/migrations/042_hub_targets_rename.js";

// Spec 104 — migration 041 adds docker_targets.kind (ADR-122 Amendment 2).

const now = () => new Date().toISOString();
// The typed DB now names the table `hub_targets`; this suite runs against the pre-042 name.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const legacy = (db: TestDb["db"]) => db as unknown as Kysely<Record<string, any>>;

async function insertTarget(typed: TestDb["db"], values: Record<string, unknown> = {}) {
  const id = uuidv7();
  await legacy(typed)
    .insertInto("docker_targets")
    .values({
      id,
      targetId: `t-${id.slice(-12)}`,
      label: "T",
      description: null,
      profile: JSON.stringify({ transport: "socket", path: "/var/run/docker.sock" }),
      enabled: true,
      createdAt: now(),
      updatedAt: now(),
      ...values,
    })
    .execute();
  return id;
}

describe("migration 041 — docker_targets.kind", () => {
  let testDb: TestDb | null = null;
  beforeEach(async () => {
    testDb = await startTestDb();
    // The helper applies every migration; rewind 042 so this suite exercises 041 against its own table name.
    await down042(testDb.db as never);
  });
  afterEach(async () => {
    await testDb?.cleanup();
    testDb = null;
  });

  it("defaults existing-style rows to DOCKER and accepts OPENSHIFT", async () => {
    const { db } = testDb!;
    const id = await insertTarget(db);
    const row = await legacy(db).selectFrom("docker_targets").select("kind").where("id", "=", id).executeTakeFirstOrThrow();
    expect(row.kind).toBe("DOCKER");
    await expect(insertTarget(db, { kind: "OPENSHIFT" })).resolves.toBeTruthy();
  });

  it("rejects unknown kinds", async () => {
    await expect(insertTarget(testDb!.db, { kind: "NOMAD" })).rejects.toThrow();
  });

  it("creates the kind index", async () => {
    const { rows } = await sql<{ indexname: string }>`
      SELECT indexname FROM pg_indexes WHERE tablename = 'docker_targets'`.execute(testDb!.db);
    expect(rows.map((r) => r.indexname)).toContain("docker_targets_kind_idx");
  });

  it("down drops the column and index, and refuses while OPENSHIFT rows exist", async () => {
    const { db } = testDb!;
    await insertTarget(db, { kind: "OPENSHIFT" });
    await expect(down(db as never)).rejects.toThrow(/OPENSHIFT/);
    await legacy(db).deleteFrom("docker_targets").execute();
    await down(db as never);
    const { rows } = await sql<{ column_name: string }>`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'docker_targets' AND column_name = 'kind'`.execute(db);
    expect(rows).toHaveLength(0);
    await up(db as never);
    await expect(insertTarget(db, { kind: "OPENSHIFT" })).resolves.toBeTruthy();
  });
});
