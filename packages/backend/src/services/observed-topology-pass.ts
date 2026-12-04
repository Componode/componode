import { uuidv7 } from "uuidv7";
import type { DiscoveredObservedTopology } from "@componode/core";
import type { Kysely } from "kysely";
import {
  normalizeObservedTopologyEntries,
  TABLE_BY_RELATION,
} from "./observed-topology-normalization.js";
import { db } from "../db/connection.js";
import type { DB } from "../db/types.js";

export interface ObservedTopologyDeclaration {
  subjectInstanceId: string;
  entries: DiscoveredObservedTopology[];
}

export interface ObservedTopologyPassInput {
  declarations: ObservedTopologyDeclaration[];
  externalIdToComponentId: Map<string, string>;
  sourceId: string | null;
  runId: string;
  writesEnabled: boolean;
}

export interface ObservedTopologyPassReport {
  inserted: number;
  refreshed: number;
  retired: number;
  disappearedSubjectsDeleted: number;
  incompleteSubjects: number;
  skippedWritesDisabled: boolean;
}

interface ExistingClaimRow {
  id: string;
  targetComponentId: string;
  destination?: string | null;
}

function claimKey(targetComponentId: string, destination: string | null): string {
  return `${targetComponentId}|${destination ?? ""}`;
}

function isClaimRow(row: unknown): row is ExistingClaimRow {
  return typeof row === "object" && row !== null && "id" in row && "targetComponentId" in row;
}

async function deleteDisappearedSubjectClaims(
  trx: Kysely<DB>,
  sourceId: string,
  runId: string,
): Promise<number> {
  const currentSubjects = new Set(
    (
      await trx
        .selectFrom("source_instance_memberships")
        .select("componentInstanceId")
        .where("sourceId", "=", sourceId)
        .where("active", "=", true)
        .where("lastSeenInRunId", "=", runId)
        .execute()
    ).map((r) => r.componentInstanceId),
  );

  let deleted = 0;
  for (const table of Object.values(TABLE_BY_RELATION)) {
    const rows = await trx
      .selectFrom(table)
      .select(["id", "subjectInstanceId"])
      .where("sourceId", "=", sourceId)
      .execute();
    const staleIds = rows
      .filter((row) => !currentSubjects.has(row.subjectInstanceId))
      .map((row) => row.id);
    if (staleIds.length === 0) continue;
    const result = await trx
      .deleteFrom(table)
      .where("id", "in", staleIds)
      .executeTakeFirst();
    deleted += Number(result.numDeletedRows ?? 0);
  }
  return deleted;
}

async function applySubjectSet(
  trx: Kysely<DB>,
  input: {
    sourceId: string;
    runId: string;
    subjectInstanceId: string;
    entries: DiscoveredObservedTopology[];
    externalIdToComponentId: Map<string, string>;
    now: string;
  },
): Promise<{ inserted: number; refreshed: number; retired: number; incomplete: boolean }> {
  const subject = await trx
    .selectFrom("component_instances")
    .select("componentId")
    .where("id", "=", input.subjectInstanceId)
    .executeTakeFirst();
  if (!subject) return { inserted: 0, refreshed: 0, retired: 0, incomplete: true };

  const { claims, incomplete } = normalizeObservedTopologyEntries(
    input.entries,
    subject.componentId,
    input.externalIdToComponentId,
  );

  if (incomplete) {
    return { inserted: 0, refreshed: 0, retired: 0, incomplete: true };
  }

  let inserted = 0;
  let refreshed = 0;
  let retired = 0;
  for (const table of Object.values(TABLE_BY_RELATION)) {
    const desired = claims.filter((claim) => claim.table === table);
    const desiredKeys = new Set(desired.map((claim) => claimKey(claim.targetComponentId, claim.destination)));
    const rowsUnknown = await trx
      .selectFrom(table)
      .selectAll()
      .where("subjectInstanceId", "=", input.subjectInstanceId)
      .where("sourceId", "=", input.sourceId)
      .execute();
    const rows = rowsUnknown.filter(isClaimRow);

    const existingKeys = new Map<string, ExistingClaimRow>();
    const deleteIds: string[] = [];
    for (const row of rows) {
      const key = claimKey(row.targetComponentId, row.destination ?? null);
      existingKeys.set(key, row);
      if (!desiredKeys.has(key)) deleteIds.push(row.id);
    }
    if (deleteIds.length > 0) {
      const result = await trx.deleteFrom(table).where("id", "in", deleteIds).executeTakeFirst();
      retired += Number(result.numDeletedRows ?? 0);
    }

    for (const claim of desired) {
      const key = claimKey(claim.targetComponentId, claim.destination);
      const existed = existingKeys.has(key);
      if (existed) refreshed++;
      else inserted++;

      const baseValues = {
        subjectInstanceId: input.subjectInstanceId,
        targetComponentId: claim.targetComponentId,
        sourceId: input.sourceId,
        importRunId: input.runId,
        lastObservedAt: input.now,
        updatedAt: input.now,
      };

      if (table === "observed_mounts_claims") {
        await trx
          .insertInto(table)
          .values({
            id: uuidv7(),
            ...baseValues,
            destination: claim.destination ?? "",
            createdAt: input.now,
          })
          .onConflict((oc) =>
            oc
              .columns(["subjectInstanceId", "targetComponentId", "sourceId", "destination"])
              .doUpdateSet({
                importRunId: input.runId,
                lastObservedAt: input.now,
                updatedAt: input.now,
              }),
          )
          .execute();
      } else {
        await trx
          .insertInto(table)
          .values({ id: uuidv7(), ...baseValues, createdAt: input.now })
          .onConflict((oc) =>
            oc
              .columns(["subjectInstanceId", "targetComponentId", "sourceId"])
              .doUpdateSet({
                importRunId: input.runId,
                lastObservedAt: input.now,
                updatedAt: input.now,
              }),
          )
          .execute();
      }
    }
  }

  return { inserted, refreshed, retired, incomplete: false };
}

/** Apply the observed-topology completion pass for one source-attributed,
 * completed run. Disappearance deletion always applies; insert/refresh/
 * replacement writes are disabled when the run config did not opt in. */
export async function runObservedTopologyPass(
  input: ObservedTopologyPassInput,
): Promise<ObservedTopologyPassReport | null> {
  if (!input.sourceId) return null;
  const sourceId = input.sourceId;
  const now = new Date().toISOString();

  return db.transaction().execute(async (trx) => {
    const disappearedSubjectsDeleted = await deleteDisappearedSubjectClaims(
      trx,
      sourceId,
      input.runId,
    );

    const report: ObservedTopologyPassReport = {
      inserted: 0,
      refreshed: 0,
      retired: 0,
      disappearedSubjectsDeleted,
      incompleteSubjects: 0,
      skippedWritesDisabled: !input.writesEnabled,
    };
    if (!input.writesEnabled) return report;

    for (const declaration of input.declarations) {
      const result = await applySubjectSet(trx, {
        sourceId,
        runId: input.runId,
        subjectInstanceId: declaration.subjectInstanceId,
        entries: declaration.entries,
        externalIdToComponentId: input.externalIdToComponentId,
        now,
      });
      report.inserted += result.inserted;
      report.refreshed += result.refreshed;
      report.retired += result.retired;
      if (result.incomplete) report.incompleteSubjects++;
    }
    return report;
  });
}
