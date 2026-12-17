import type { Kysely } from "kysely";
import { sql } from "kysely";
import { COMPONENT_PROVIDERS } from "@componode/core";

/**
 * Migration 040 — add OPENSHIFT to the component provider taxonomy
 * (spec 097, ADR-013 Amendment 1, ADR-138).
 *
 * components_provider_check is rebuilt from the current COMPONENT_PROVIDERS
 * list (same pattern as 015_alibaba_cloud_provider.ts and
 * 036_ecosystem_providers.ts). The down-migration restores the list without
 * OPENSHIFT and fails safely, leaving the CHECK untouched, while OPENSHIFT
 * rows still exist.
 */
async function rebuildProviderCheck(
  db: Kysely<unknown>,
  providers: readonly string[],
): Promise<void> {
  await db.schema
    .alterTable("components")
    .dropConstraint("components_provider_check")
    .execute();

  const providerCheck = sql`provider IN (${sql.join(
    providers.map((p) => sql.lit(p)),
  )})`;

  await db.schema
    .alterTable("components")
    .addCheckConstraint("components_provider_check", providerCheck)
    .execute();
}

export async function up(db: Kysely<unknown>): Promise<void> {
  await rebuildProviderCheck(db, COMPONENT_PROVIDERS);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  const { rows } = await sql<{ count: string }>`
    SELECT count(*)::text AS count FROM components WHERE provider = 'OPENSHIFT'
  `.execute(db);
  if (Number(rows[0]?.count ?? 0) > 0) {
    throw new Error(
      "Cannot roll back 040: components with provider OPENSHIFT still exist",
    );
  }
  await rebuildProviderCheck(
    db,
    COMPONENT_PROVIDERS.filter((p) => p !== "OPENSHIFT"),
  );
}
