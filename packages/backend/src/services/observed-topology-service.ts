import type {
  ObservedTopologyClaimItem,
  ObservedTopologyReadResult,
  ObservedTopologyRelation,
} from "@componode/core";
import { sql, type SqlBool } from "kysely";
import { db } from "../db/connection.js";

interface QueryOptions {
  direction: "forward" | "reverse";
  includeGone: boolean;
  page: number;
  pageSize: number;
}

type ClaimTable =
  | "observed_runs_on_claims"
  | "observed_attached_to_claims"
  | "observed_mounts_claims";

const TABLE_RELATIONS: Array<[ObservedTopologyRelation, ClaimTable]> = [
  ["RUNS_ON", "observed_runs_on_claims"],
  ["ATTACHED_TO", "observed_attached_to_claims"],
  ["MOUNTS", "observed_mounts_claims"],
];

const RELATION_ORDER: Record<ObservedTopologyRelation, number> = {
  RUNS_ON: 0,
  ATTACHED_TO: 1,
  MOUNTS: 2,
};

const CURRENTLY_VISIBLE = sql<SqlBool>`(importer_sources.status <> 'RETIRED' AND importer_sources."boundConfigId" IS NOT NULL AND (importer_configs.scope ->> 'importObservedTopology') = 'true')`;

interface GroupKey {
  relation: ObservedTopologyRelation;
  subjectInstanceId: string;
  targetId: string;
  destination: string | null;
  targetName: string;
}

interface ClaimReadRow {
  relation: ObservedTopologyRelation;
  claimId: string;
  subjectInstanceId: string;
  subjectComponentId: string;
  subjectComponentName: string;
  subjectComponentSlug: string;
  subjectComponentCategory: string;
  subjectComponentProvider: string;
  subjectComponentResourceType: string;
  subjectComponentLifecycle: string;
  subjectSlug: string;
  subjectExternalId: string;
  subjectEnvironment: string;
  subjectEnvironmentOverride: string | null;
  subjectStatus: string;
  targetId: string;
  targetName: string;
  targetSlug: string;
  targetCategory: string;
  targetProvider: string;
  targetResourceType: string;
  targetLifecycle: string;
  destination: string | null;
  sourceId: string;
  importerName: string;
  externalIdentity: string;
  sourceLabel: string | null;
  sourceStatus: string;
  boundConfigId: string | null;
  importRunId: string | null;
  createdAt: string;
  lastObservedAt: string;
}

function keyOf(row: {
  relation: ObservedTopologyRelation;
  subjectInstanceId: string;
  targetId: string;
  destination: string | null;
}): string {
  return [row.relation, row.subjectInstanceId, row.targetId, row.destination ?? ""].join("|");
}

function pagination(total: number, page: number, pageSize: number) {
  const pageCount = total === 0 ? 0 : Math.ceil(total / pageSize);
  return { page, pageSize, total, pageCount, hasNext: page < pageCount };
}

function claimJoins(table: ClaimTable) {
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

function keyQuery(
  table: ClaimTable,
  relation: ObservedTopologyRelation,
  componentId: string,
  options: QueryOptions,
) {
  let query = claimJoins(table)
    .select((eb) => [
      eb.val(relation).as("relation"),
      eb.ref(`${table}.subjectInstanceId`).as("subjectInstanceId"),
      eb.ref(`${table}.targetComponentId`).as("targetId"),
      table === "observed_mounts_claims"
        ? eb.ref(`${table}.destination`).as("destination")
        : eb.val(null).as("destination"),
      eb.ref("targetComponent.name").as("targetName"),
    ])
    .distinct()
    .where(CURRENTLY_VISIBLE)
    .where("targetComponent.lifecycle", "!=", "RETIRED");

  if (options.direction === "forward") {
    query = query.where("subjectInstance.componentId", "=", componentId);
  } else {
    query = query.where("targetComponent.id", "=", componentId);
  }
  if (!options.includeGone) {
    query = query.where("subjectInstance.status", "!=", "GONE");
  }
  return query
    .orderBy("targetName")
    .orderBy("targetId")
    .orderBy("subjectInstanceId")
    .orderBy("destination");
}

async function countGroupKeys(
  table: ClaimTable,
  relation: ObservedTopologyRelation,
  componentId: string,
  options: QueryOptions,
): Promise<number> {
  const keys = keyQuery(table, relation, componentId, options).as("topology_keys");
  const row = await db
    .selectFrom(keys)
    .select((eb) => eb.fn.countAll().as("total"))
    .executeTakeFirst();
  return Number((row as { total?: string | number | bigint } | undefined)?.total ?? 0);
}

async function countClaimRows(
  table: ClaimTable,
  componentId: string,
  options: QueryOptions,
  visibleOnly: boolean,
): Promise<number> {
  let query = claimJoins(table)
    .select((eb) => eb.fn.countAll().as("total"))
    .where("targetComponent.lifecycle", "!=", "RETIRED");
  if (visibleOnly) query = query.where(CURRENTLY_VISIBLE);
  if (options.direction === "forward") {
    query = query.where("subjectInstance.componentId", "=", componentId);
  } else {
    query = query.where("targetComponent.id", "=", componentId);
  }
  if (!options.includeGone) {
    query = query.where("subjectInstance.status", "!=", "GONE");
  }
  const row = await query.executeTakeFirst();
  return Number((row as { total?: string | number | bigint } | undefined)?.total ?? 0);
}

async function readPageKeys(
  table: ClaimTable,
  relation: ObservedTopologyRelation,
  componentId: string,
  options: QueryOptions,
  offset: number,
  limit: number,
): Promise<GroupKey[]> {
  if (limit <= 0) return [];
  return keyQuery(table, relation, componentId, options)
    .limit(limit)
    .offset(offset)
    .execute() as Promise<GroupKey[]>;
}

async function readRowsForKeys(
  table: ClaimTable,
  relation: ObservedTopologyRelation,
  componentId: string,
  options: QueryOptions,
  keys: GroupKey[],
): Promise<ClaimReadRow[]> {
  if (keys.length === 0) return [];
  let query = claimJoins(table)
    .select((eb) => [
      eb.val(relation).as("relation"),
      eb.ref(`${table}.id`).as("claimId"),
      eb.ref(`${table}.subjectInstanceId`).as("subjectInstanceId"),
      eb.ref("subjectInstance.componentId").as("subjectComponentId"),
      eb.ref("subjectComponent.name").as("subjectComponentName"),
      eb.ref("subjectComponent.slug").as("subjectComponentSlug"),
      eb.ref("subjectComponent.category").as("subjectComponentCategory"),
      eb.ref("subjectComponent.provider").as("subjectComponentProvider"),
      eb.ref("subjectComponent.resourceType").as("subjectComponentResourceType"),
      eb.ref("subjectComponent.lifecycle").as("subjectComponentLifecycle"),
      eb.ref("subjectInstance.slug").as("subjectSlug"),
      eb.ref("subjectInstance.externalId").as("subjectExternalId"),
      eb.ref("subjectInstance.environment").as("subjectEnvironment"),
      eb.ref("subjectInstance.environmentOverride").as("subjectEnvironmentOverride"),
      eb.ref("subjectInstance.status").as("subjectStatus"),
      eb.ref("targetComponent.id").as("targetId"),
      eb.ref("targetComponent.name").as("targetName"),
      eb.ref("targetComponent.slug").as("targetSlug"),
      eb.ref("targetComponent.category").as("targetCategory"),
      eb.ref("targetComponent.provider").as("targetProvider"),
      eb.ref("targetComponent.resourceType").as("targetResourceType"),
      eb.ref("targetComponent.lifecycle").as("targetLifecycle"),
      table === "observed_mounts_claims"
        ? eb.ref(`${table}.destination`).as("destination")
        : eb.val(null).as("destination"),
      eb.ref(`${table}.sourceId`).as("sourceId"),
      eb.ref("importer_sources.importerName").as("importerName"),
      eb.ref("importer_sources.externalIdentity").as("externalIdentity"),
      eb.ref("importer_sources.label").as("sourceLabel"),
      eb.ref("importer_sources.status").as("sourceStatus"),
      eb.ref("importer_sources.boundConfigId").as("boundConfigId"),
      eb.ref(`${table}.importRunId`).as("importRunId"),
      eb.ref(`${table}.createdAt`).as("createdAt"),
      eb.ref(`${table}.lastObservedAt`).as("lastObservedAt"),
    ])
    .where(CURRENTLY_VISIBLE)
    .where("targetComponent.lifecycle", "!=", "RETIRED")
    .where((eb) =>
      eb.or(
        keys.map((key) =>
          eb.and([
            eb(`${table}.subjectInstanceId`, "=", key.subjectInstanceId),
            eb(`${table}.targetComponentId`, "=", key.targetId),
            ...(table === "observed_mounts_claims"
              ? [eb(`${table}.destination`, "=", key.destination ?? "")]
              : []),
          ]),
        ),
      ),
    );

  if (options.direction === "forward") {
    query = query.where("subjectInstance.componentId", "=", componentId);
  } else {
    query = query.where("targetComponent.id", "=", componentId);
  }
  if (!options.includeGone) {
    query = query.where("subjectInstance.status", "!=", "GONE");
  }
  return query.execute() as Promise<ClaimReadRow[]>;
}

function groupRows(rows: ClaimReadRow[]): ObservedTopologyClaimItem[] {
  const groups = new Map<string, ObservedTopologyClaimItem>();
  for (const row of rows) {
    const key = keyOf(row);
    let item = groups.get(key);
    if (!item) {
      item = {
        relation: row.relation,
        subjectInstance: {
          id: row.subjectInstanceId,
          componentId: row.subjectComponentId,
          slug: row.subjectSlug,
          externalId: row.subjectExternalId,
          environment: row.subjectEnvironment,
          effectiveEnvironment:
            row.subjectEnvironmentOverride ?? row.subjectEnvironment,
          status: row.subjectStatus,
        },
        subjectComponent: {
          id: row.subjectComponentId,
          name: row.subjectComponentName,
          slug: row.subjectComponentSlug,
          category: row.subjectComponentCategory,
          provider: row.subjectComponentProvider,
          resourceType: row.subjectComponentResourceType,
          lifecycle: row.subjectComponentLifecycle,
        },
        targetComponent: {
          id: row.targetId,
          name: row.targetName,
          slug: row.targetSlug,
          category: row.targetCategory,
          provider: row.targetProvider,
          resourceType: row.targetResourceType,
          lifecycle: row.targetLifecycle,
        },
        destination: row.destination,
        provenance: [],
      };
      groups.set(key, item);
    }
    item.provenance.push({
      sourceId: row.sourceId,
      sourceLabel: row.sourceLabel,
      importerName: row.importerName,
      externalIdentity: row.externalIdentity,
      configId: row.boundConfigId,
      importRunId: row.importRunId,
      createdAt: row.createdAt,
      lastObservedAt: row.lastObservedAt,
    });
  }

  return [...groups.values()].sort((a, b) => {
    const relation = RELATION_ORDER[a.relation] - RELATION_ORDER[b.relation];
    if (relation !== 0) return relation;
    const target = a.targetComponent.name.localeCompare(b.targetComponent.name);
    if (target !== 0) return target;
    const targetId = a.targetComponent.id.localeCompare(b.targetComponent.id);
    if (targetId !== 0) return targetId;
    const subject = a.subjectInstance.id.localeCompare(b.subjectInstance.id);
    if (subject !== 0) return subject;
    return (a.destination ?? "").localeCompare(b.destination ?? "");
  });
}

/** Read direct one-hop observed topology for a Component. Group keys are
 * counted and paginated in PostgreSQL; only the current page's keys fan back
 * out to provenance rows. Hidden row counts count persisted claim rows, not
 * grouped logical claims. */
export async function getObservedTopology(
  componentId: string,
  options: QueryOptions,
): Promise<ObservedTopologyReadResult | null> {
  const component = await db
    .selectFrom("components")
    .select([
      "id",
      "name",
      "slug",
      "category",
      "provider",
      "resourceType",
      "lifecycle",
    ])
    .where("id", "=", componentId)
    .executeTakeFirst();
  if (!component) return null;

  const counts = await Promise.all(
    TABLE_RELATIONS.map(([relation, table]) =>
      countGroupKeys(table, relation, componentId, options),
    ),
  );
  const total = counts.reduce((sum, count) => sum + count, 0);
  const pageStart = (options.page - 1) * options.pageSize;
  const pageEnd = pageStart + options.pageSize;

  const keyPages: GroupKey[][] = [];
  let relationStart = 0;
  for (let i = 0; i < TABLE_RELATIONS.length; i++) {
    const [relation, table] = TABLE_RELATIONS[i]!;
    const count = counts[i]!;
    const overlapStart = Math.max(pageStart, relationStart);
    const overlapEnd = Math.min(pageEnd, relationStart + count);
    const limit = Math.max(0, overlapEnd - overlapStart);
    const offset = Math.max(0, pageStart - relationStart);
    keyPages.push(
      await readPageKeys(table, relation, componentId, options, offset, limit),
    );
    relationStart += count;
  }

  const rowPages = await Promise.all(
    TABLE_RELATIONS.map(([relation, table], i) =>
      readRowsForKeys(table, relation, componentId, options, keyPages[i] ?? []),
    ),
  );
  const grouped = groupRows(rowPages.flat());

  const rowCounts = await Promise.all(
    TABLE_RELATIONS.map(([, table]) =>
      Promise.all([
        countClaimRows(table, componentId, options, false),
        countClaimRows(table, componentId, options, true),
      ]),
    ),
  );
  const hiddenClaimCount = rowCounts.reduce(
    (sum, [all, visible]) => sum + Math.max(0, all - visible),
    0,
  );

  return {
    component,
    direction: options.direction,
    data: grouped,
    pagination: pagination(total, options.page, options.pageSize),
    visibility: { hiddenClaimCount },
  };
}
