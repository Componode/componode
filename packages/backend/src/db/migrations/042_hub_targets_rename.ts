import type { Kysely } from "kysely";
import { sql } from "kysely";

/**
 * Migration 042 — rename `docker_targets` to `hub_targets` (spec 107,
 * ADR-139). The table has held every Hub target kind since migration 041, so
 * its Docker-specific name misleads. Metadata-only: columns and data are
 * untouched. Every constraint and index that carries the `docker_targets_`
 * prefix (primary key, FKs, the CHECKs, the unique constraint, the indexes)
 * is renamed with it; `down` reverses all of it. Migrations 024 and 041 are
 * historic and unchanged.
 */
async function renameAll(db: Kysely<unknown>, table: string, from: string, to: string): Promise<void> {
  const pattern = `${from}\\_%`;
  const constraints = await sql<{ name: string }>`
    SELECT conname AS name FROM pg_constraint
    WHERE conrelid = ${table}::regclass AND conname LIKE ${pattern}
    ORDER BY conname`.execute(db);
  for (const { name } of constraints.rows) {
    await sql`ALTER TABLE ${sql.id(table)} RENAME CONSTRAINT ${sql.id(name)} TO ${sql.id(name.replace(from, to))}`.execute(db);
  }
  // Indexes backing the primary key / unique constraint were renamed with their constraint above.
  const indexes = await sql<{ name: string }>`
    SELECT indexname AS name FROM pg_indexes
    WHERE schemaname = current_schema() AND tablename = ${table} AND indexname LIKE ${pattern}
    ORDER BY indexname`.execute(db);
  for (const { name } of indexes.rows) {
    await sql`ALTER INDEX ${sql.id(name)} RENAME TO ${sql.id(name.replace(from, to))}`.execute(db);
  }
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable("docker_targets").renameTo("hub_targets").execute();
  await renameAll(db, "hub_targets", "docker_targets", "hub_targets");
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable("hub_targets").renameTo("docker_targets").execute();
  await renameAll(db, "docker_targets", "hub_targets", "docker_targets");
}
