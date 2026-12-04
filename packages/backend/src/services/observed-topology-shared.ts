import type { ObservedTopologyRelation } from "@componode/core";
import { sql, type SqlBool } from "kysely";
import { db } from "../db/connection.js";

export type ObservedTopologyClaimTable =
  | "observed_runs_on_claims"
  | "observed_attached_to_claims"
  | "observed_mounts_claims";

export const OBSERVED_TOPOLOGY_TABLE_RELATIONS: Array<[
  ObservedTopologyRelation,
  ObservedTopologyClaimTable,
]> = [
  ["RUNS_ON", "observed_runs_on_claims"],
  ["ATTACHED_TO", "observed_attached_to_claims"],
  ["MOUNTS", "observed_mounts_claims"],
];

/** Current visibility boundary shared by detail rows and product-scope
 * aggregate counts: non-retired Source, currently bound config, and the
 * config's current observed-topology opt-in. */
export const OBSERVED_TOPOLOGY_CURRENTLY_VISIBLE = sql<SqlBool>`(importer_sources.status <> 'RETIRED' AND importer_sources."boundConfigId" IS NOT NULL AND (importer_configs.scope ->> 'importObservedTopology') = 'true')`;

/** Retired infrastructure targets are outside every observed-topology read. */
export const OBSERVED_TOPOLOGY_TARGET_NOT_RETIRED = sql<SqlBool>`"targetComponent".lifecycle <> 'RETIRED'`;

/** Gone subjects are excluded unless the caller explicitly opts into them. */
export const OBSERVED_TOPOLOGY_SUBJECT_NOT_GONE = sql<SqlBool>`"subjectInstance".status <> 'GONE'`;

export function observedTopologyClaimJoins(table: ObservedTopologyClaimTable) {
  return db
    .selectFrom(table)
    .innerJoin("component_instances as subjectInstance", (join) =>
      join.onRef(`${table}.subjectInstanceId`, "=", "subjectInstance.id"),
    )
    .innerJoin("components as subjectComponent", (join) =>
      join.onRef("subjectInstance.componentId", "=", "subjectComponent.id"),
    )
    .innerJoin("components as targetComponent", (join) =>
      join.onRef(`${table}.targetComponentId`, "=", "targetComponent.id"),
    )
    .innerJoin("importer_sources", (join) =>
      join.onRef(`${table}.sourceId`, "=", "importer_sources.id"),
    )
    .leftJoin("importer_configs", (join) =>
      join.onRef("importer_sources.boundConfigId", "=", "importer_configs.id"),
    );
}
