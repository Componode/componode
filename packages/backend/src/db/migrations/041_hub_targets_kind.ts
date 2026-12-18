import type { Kysely } from "kysely";
import { sql } from "kysely";
import { HUB_TARGET_KINDS } from "@componode/core";

/**
 * Migration 041 — add a `kind` discriminator to the Hub-managed target
 * registry (spec 104, ADR-122 Amendment 2). The table keeps its historical
 * name `docker_targets`; existing rows backfill to `DOCKER` through the
 * column default. The CHECK is generated from HUB_TARGET_KINDS (no native
 * enum, ADR-078). `down` refuses while non-Docker rows exist.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable("docker_targets")
    .addColumn("kind", "text", (c) => c.notNull().defaultTo("DOCKER"))
    .execute();
  await db.schema
    .alterTable("docker_targets")
    .addCheckConstraint(
      "docker_targets_kind_check",
      sql`"kind" IN (${sql.join(HUB_TARGET_KINDS.map((k) => sql.lit(k)))})`,
    )
    .execute();
  await db.schema.createIndex("docker_targets_kind_idx").on("docker_targets").column("kind").execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  const { rows } = await sql<{ count: string }>`
    SELECT count(*)::text AS count FROM docker_targets WHERE "kind" = 'OPENSHIFT'
  `.execute(db);
  if (Number(rows[0]?.count ?? 0) > 0) {
    throw new Error("Cannot roll back 041: OPENSHIFT targets still exist");
  }
  await db.schema.dropIndex("docker_targets_kind_idx").execute();
  await db.schema.alterTable("docker_targets").dropConstraint("docker_targets_kind_check").execute();
  await db.schema.alterTable("docker_targets").dropColumn("kind").execute();
}
