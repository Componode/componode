import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { sql } from "kysely";
import { uuidv7 } from "uuidv7";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { up, down } from "../../src/db/migrations/042_hub_targets_rename.js";

// Spec 107 / ADR-139 — migration 042 renames docker_targets to hub_targets.

const now = () => new Date().toISOString();

describe("migration 042 — hub_targets rename", () => {
  let testDb: TestDb | null = null;
  beforeEach(async () => {
    testDb = await startTestDb();
  });
  afterEach(async () => {
    await testDb?.cleanup();
    testDb = null;
  });

  const names = async (db: TestDb["db"], table: string) => {
    const c = await sql<{ n: string }>`SELECT conname AS n FROM pg_constraint WHERE conrelid = ${table}::regclass`.execute(db);
    const i = await sql<{ n: string }>`SELECT indexname AS n FROM pg_indexes WHERE tablename = ${table}`.execute(db);
    return { constraints: c.rows.map((r) => r.n).sort(), indexes: i.rows.map((r) => r.n).sort() };
  };

  it("runs as part of the migration set: hub_targets exists, docker_targets does not", async () => {
    const { db } = testDb!;
    const { rows } = await sql<{ t: string }>`SELECT table_name AS t FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('hub_targets','docker_targets')`.execute(db);
    expect(rows.map((r) => r.t)).toEqual(["hub_targets"]);
    const n = await names(db, "hub_targets");
    for (const expected of ["hub_targets_target_id_len", "hub_targets_target_id_unique", "hub_targets_kind_check", "hub_targets_pkey"]) {
      expect(n.constraints).toContain(expected);
    }
    for (const expected of ["hub_targets_enabled_idx", "hub_targets_kind_idx"]) expect(n.indexes).toContain(expected);
    expect([...n.constraints, ...n.indexes].filter((x) => x.startsWith("docker_targets"))).toEqual([]);
  });

  it("preserves rows and keeps the kind CHECK; down restores the old names; up again is clean", async () => {
    const { db } = testDb!;
    const ids = [uuidv7(), uuidv7()];
    for (const [i, kind] of (["DOCKER", "OPENSHIFT"] as const).entries()) {
      await db.insertInto("hub_targets").values({
        id: ids[i], kind, targetId: `t-${i}`, label: `L${i}`, description: null,
        profile: JSON.stringify({ endpoint: "https://x" }), enabled: true, createdAt: now(), updatedAt: now(),
      } as never).execute();
    }
    await expect(db.insertInto("hub_targets").values({
      id: uuidv7(), kind: "NOMAD", targetId: "bad", label: "x", description: null, profile: "{}", enabled: true, createdAt: now(), updatedAt: now(),
    } as never).execute()).rejects.toThrow();

    await down(db as never);
    const old = await names(db, "docker_targets");
    expect(old.constraints).toEqual(expect.arrayContaining(["docker_targets_target_id_unique", "docker_targets_kind_check", "docker_targets_pkey"]));
    expect(old.indexes).toEqual(expect.arrayContaining(["docker_targets_enabled_idx", "docker_targets_kind_idx"]));
    const rows = await sql<{ id: string; kind: string }>`SELECT id, kind FROM docker_targets ORDER BY "targetId"`.execute(db);
    expect(rows.rows.map((r) => r.id)).toEqual(ids);

    await up(db as never);
    const again = await names(db, "hub_targets");
    expect(again.constraints).toContain("hub_targets_kind_check");
    const back = await db.selectFrom("hub_targets").select("id").orderBy("targetId").execute();
    expect(back.map((r) => r.id)).toEqual(ids);
  });
});
