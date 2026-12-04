import type { Kysely } from "kysely";
import { sql } from "kysely";

/**
 * Migration 039 — observed topology claims (spec 091, ADR-136).
 *
 * Typed per-relation current-state tables. The subject is always a
 * ComponentInstance, the target is always a logical Component, and Source is
 * part of claim identity so independent providers can corroborate the same
 * fact without destroying each other's provenance.
 */

const TABLES = [
  "observed_runs_on_claims",
  "observed_attached_to_claims",
  "observed_mounts_claims",
] as const;

function addSharedColumns(
  builder: ReturnType<Kysely<unknown>["schema"]["createTable"]>,
) {
  return builder
    .addColumn("id", "uuid", (col) => col.primaryKey())
    .addColumn("subjectInstanceId", "uuid", (col) =>
      col.notNull().references("component_instances.id").onDelete("cascade"),
    )
    .addColumn("targetComponentId", "uuid", (col) =>
      col.notNull().references("components.id").onDelete("cascade"),
    )
    .addColumn("sourceId", "uuid", (col) =>
      col.notNull().references("importer_sources.id").onDelete("cascade"),
    )
    .addColumn("importRunId", "uuid", (col) =>
      col.references("import_runs.id").onDelete("set null"),
    )
    .addColumn("createdAt", "timestamptz", (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn("lastObservedAt", "timestamptz", (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn("updatedAt", "timestamptz", (col) =>
      col.notNull().defaultTo(sql`now()`),
    );
}

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const table of TABLES) {
    let builder = addSharedColumns(db.schema.createTable(table));
    if (table === "observed_mounts_claims") {
      builder = builder.addColumn("destination", "text", (col) => col.notNull());
    }

    const uniqueColumns =
      table === "observed_mounts_claims"
        ? ["subjectInstanceId", "targetComponentId", "sourceId", "destination"]
        : ["subjectInstanceId", "targetComponentId", "sourceId"];

    builder = builder.addUniqueConstraint(
      `${table}_claim_identity_unique`,
      uniqueColumns as never,
    );
    if (table === "observed_mounts_claims") {
      builder = builder.addCheckConstraint(
        `${table}_destination_check`,
        sql`length(destination) > 0`,
      );
    }
    await builder.execute();

    for (const column of ["subjectInstanceId", "targetComponentId", "sourceId"] as const) {
      await db.schema
        .createIndex(`${table}_${column}_idx`)
        .on(table)
        .column(column)
        .execute();
    }
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of [...TABLES].reverse()) {
    await db.schema.dropTable(table).execute();
  }
}
