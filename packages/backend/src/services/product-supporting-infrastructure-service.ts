import type { ProductSupportingInfrastructureSummary } from "@componode/core";
import { db } from "../db/connection.js";
import { productComponentScope } from "./product-dep-scope.js";
import {
  OBSERVED_TOPOLOGY_CURRENTLY_VISIBLE,
  OBSERVED_TOPOLOGY_SUBJECT_NOT_GONE,
  OBSERVED_TOPOLOGY_TARGET_NOT_RETIRED,
  OBSERVED_TOPOLOGY_TABLE_RELATIONS,
  observedTopologyClaimJoins,
  type ObservedTopologyClaimTable,
} from "./observed-topology-shared.js";

interface CountRow {
  componentId: string;
  total: string | number | bigint;
}

interface TargetRow {
  componentId: string;
  targetId: string;
}

function toNumber(value: string | number | bigint | undefined): number {
  return Number(value ?? 0);
}

/** Count persisted claim rows per reachable subject Component. Visibility is
 * layered in the caller so `visibleOnly=false` mirrors the detail read's
 * denominator while `visibleOnly=true` uses the shared current-visibility
 * boundary. Retired targets and gone-subject filtering match the detail read. */
async function countClaimsByComponent(
  table: ObservedTopologyClaimTable,
  componentIds: string[],
  includeGone: boolean,
  visibleOnly: boolean,
): Promise<CountRow[]> {
  let query = observedTopologyClaimJoins(table)
    .select((eb) => [
      eb.ref("subjectInstance.componentId").as("componentId"),
      eb.fn.countAll().as("total"),
    ])
    .where(OBSERVED_TOPOLOGY_TARGET_NOT_RETIRED)
    .where("subjectInstance.componentId", "in", componentIds)
    .groupBy("subjectInstance.componentId");

  if (visibleOnly) query = query.where(OBSERVED_TOPOLOGY_CURRENTLY_VISIBLE);
  if (!includeGone) query = query.where(OBSERVED_TOPOLOGY_SUBJECT_NOT_GONE);

  return query.execute() as Promise<CountRow[]>;
}

/** Read distinct visible target Components per reachable subject Component.
 * SQL performs the distincting so corroborating provenance rows do not make
 * the compact Product affordance count claims instead of infrastructure. */
async function readVisibleTargets(
  table: ObservedTopologyClaimTable,
  componentIds: string[],
  includeGone: boolean,
): Promise<TargetRow[]> {
  let query = observedTopologyClaimJoins(table)
    .select((eb) => [
      eb.ref("subjectInstance.componentId").as("componentId"),
      eb.ref(`${table}.targetComponentId`).as("targetId"),
    ])
    .distinct()
    .where(OBSERVED_TOPOLOGY_CURRENTLY_VISIBLE)
    .where(OBSERVED_TOPOLOGY_TARGET_NOT_RETIRED)
    .where("subjectInstance.componentId", "in", componentIds);

  if (!includeGone) query = query.where(OBSERVED_TOPOLOGY_SUBJECT_NOT_GONE);

  return query.execute() as Promise<TargetRow[]>;
}

/** Product-scope aggregate for the Components-tab Supporting infrastructure
 * surface. This is read-only metadata over the existing reachable component
 * scope; rows themselves come from the canonical component topology read. */
export async function getProductSupportingInfrastructureSummary(
  slug: string,
  options: { includeGone: boolean },
): Promise<ProductSupportingInfrastructureSummary | null> {
  const product = await db
    .selectFrom("digital_products")
    .select(["id", "name", "slug"])
    .where("slug", "=", slug)
    .executeTakeFirst();
  if (!product) return null;

  const scopeMap = await productComponentScope(product.id);
  const scoped = [...scopeMap.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
  const componentIds = scoped.map((entry) => entry.id);

  const targetSets = new Map<string, Set<string>>();
  const allCounts = new Map<string, number>();
  const visibleCounts = new Map<string, number>();

  if (componentIds.length > 0) {
    const relationAggregates = await Promise.all(
      OBSERVED_TOPOLOGY_TABLE_RELATIONS.map(async ([, table]) => {
        const [targets, allRows, visibleRows] = await Promise.all([
          readVisibleTargets(table, componentIds, options.includeGone),
          countClaimsByComponent(table, componentIds, options.includeGone, false),
          countClaimsByComponent(table, componentIds, options.includeGone, true),
        ]);
        return { targets, allRows, visibleRows };
      }),
    );

    for (const aggregate of relationAggregates) {
      for (const row of aggregate.targets) {
        let targets = targetSets.get(row.componentId);
        if (!targets) targetSets.set(row.componentId, (targets = new Set()));
        targets.add(row.targetId);
      }
      for (const row of aggregate.allRows) {
        allCounts.set(row.componentId, (allCounts.get(row.componentId) ?? 0) + toNumber(row.total));
      }
      for (const row of aggregate.visibleRows) {
        visibleCounts.set(row.componentId, (visibleCounts.get(row.componentId) ?? 0) + toNumber(row.total));
      }
    }
  }

  const components = scoped.map((entry) => {
    const visibleTargetCount = targetSets.get(entry.id)?.size ?? 0;
    const hiddenClaimCount = Math.max(
      0,
      (allCounts.get(entry.id) ?? 0) - (visibleCounts.get(entry.id) ?? 0),
    );
    return {
      component: {
        id: entry.id,
        name: entry.name,
        slug: entry.slug,
        category: entry.category,
        provider: entry.provider,
        resourceType: entry.resourceType,
        lifecycle: entry.lifecycle,
      },
      depSources: entry.sources,
      visibleTargetCount,
      hiddenClaimCount,
    };
  });

  const componentsWithVisibleSupport = components.filter(
    (entry) => entry.visibleTargetCount > 0,
  ).length;

  return {
    product,
    includeGone: options.includeGone,
    scope: {
      reachableComponentCount: components.length,
      componentsWithVisibleSupport,
      componentsWithoutVisibleSupport: components.length - componentsWithVisibleSupport,
      hiddenClaimCount: components.reduce((sum, entry) => sum + entry.hiddenClaimCount, 0),
    },
    components,
  };
}
