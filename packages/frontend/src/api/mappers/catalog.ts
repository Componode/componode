import { COMPONENT_PROVIDERS, type DepSource } from "@componode/core";
import type { InstanceDepRef } from "@/api/types";
import type {
  ComponentDepRef,
  Component as ApiComponent,
  ComponentGroup as ApiComponentGroup,
  ComponentInstance as ApiInstance,
  ComponentRelationshipsResponse,
  DigitalProduct,
  ObservedTopologyComponentRef,
  ObservedTopologyReadResult,
  ProductDetail,
  ProductRef,
  ProductSupportingInfrastructureSummary,
  RelatedComponentRef,
} from "@/api/types";
import type {
  Component,
  ComponentDependentNode,
  ComponentGroupView,
  ComponentInstance,
  ComponentRelationshipsView,
  ObservedTopologyComponentNode,
  ObservedTopologyView,
  Product,
  ProductComponentRow,
  ProductSupportSummaryView,
  ProductTopology,
  RelatedComponentNode,
  RelatedProduct,
} from "@/ux/lib/view-types";
import type {
  Environment,
  HealthStatus,
  InstanceStatus,
  Lifecycle,
  Provider,
  ProductType,
  Criticality,
} from "@/ux/lib/domain";

const PRODUCT_TYPES: readonly string[] = [
  "BUSINESS_CAPABILITY",
  "PLATFORM",
  "CUSTOMER_FACING",
];
const LIFECYCLES: readonly string[] = ["ACTIVE", "RETIRED"];
const HEALTH: readonly string[] = ["RUNNING", "STOPPED", "ERROR"];
const INSTANCE_STATUSES: readonly string[] = ["RUNNING", "STOPPED", "ERROR", "GONE"];
const ENVIRONMENTS: readonly string[] = [
  "DEV",
  "TEST",
  "STAGING",
  "DEMO",
  "PRODUCTION",
  "OTHER",
];
// Spec 075: the closed provider union comes from core so the 13
// package-registry providers (Library components) survive narrowing.
const PROVIDERS: readonly string[] = COMPONENT_PROVIDERS;
const CRITICALITIES: readonly string[] = ["CRITICAL", "HIGH", "MEDIUM", "LOW"];

/** Narrows an API string into a closed view union, with a neutral fallback. */
export function narrow<T extends string>(
  value: string | null | undefined,
  allowed: readonly string[],
  fallback: T,
): T {
  return value != null && allowed.includes(value) ? (value as T) : fallback;
}

/** Passes the API value through verbatim — the badge layer renders unknown values with a neutral fallback instead of mislabeling them. */
export function narrowOrRaw<T extends string>(
  value: string | null | undefined,
  allowed: readonly string[],
): T {
  return value != null && allowed.includes(value) ? (value as T) : (String(value ?? "unknown") as T);
}

export function narrowOrNull<T extends string>(
  value: string | null | undefined,
  allowed: readonly string[],
): T | null {
  return value != null && allowed.includes(value) ? (value as T) : null;
}

export function mapProduct(
  p: DigitalProduct,
  detail?: { componentCount?: number; consumedByCount?: number; status?: string | null },
): Product {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    type: narrow<ProductType>(p.type, PRODUCT_TYPES, "CUSTOMER_FACING"),
    lifecycle: narrow<Lifecycle>(p.lifecycle, LIFECYCLES, "ACTIVE"),
    status: detail?.status !== undefined ? narrowOrNull<HealthStatus>(detail.status, HEALTH) : narrowOrNull<HealthStatus>(p.status, HEALTH),
    criticality: narrowOrNull<Criticality>(p.criticality, CRITICALITIES),
    description: p.description ?? null,
    lobOwnerId: p.lobOwnerId ?? null,
    lobOwnerName: p.lobOwnerName ?? null,
    teamOwnerId: p.teamOwnerId ?? null,
    teamOwnerName: p.teamOwnerName ?? null,
    tags: p.tags ?? [],
    links: p.links ?? [],
    sunsetAt: p.sunsetAt ?? null,
    consumedByCount: detail?.consumedByCount ?? p.consumedByCount,
    componentCount: detail?.componentCount ?? p.componentCount ?? 0,
    completeness: p.completeness ?? {
      owner: false,
      description: false,
      dependencies: false,
    },
    updatedAt: p.updatedAt,
  };
}

/** Spec 059: enriched ProductRef → topology node. Absent enrichment fields
 *  degrade to no-data (null status, 0 components) — never fabricated. */
export function mapRelatedProduct(ref: ProductRef): RelatedProduct {
  return {
    id: ref.id,
    name: ref.name,
    slug: ref.slug,
    type: narrow<ProductType>(ref.type, PRODUCT_TYPES, "CUSTOMER_FACING"),
    lifecycle: narrow<Lifecycle>(ref.lifecycle, LIFECYCLES, "ACTIVE"),
    criticality: narrowOrNull<Criticality>(ref.criticality, CRITICALITIES),
    status: narrowOrNull<HealthStatus>(ref.health?.status, HEALTH),
    componentCount: ref.componentCount ?? 0,
  };
}

/** Direct Product→Component DEPENDS_ON edge predicate (spec 042/061 shared). */
export const isDirectDep = (c: ComponentDepRef): boolean =>
  c.sources.some((s) => s.kind === "DIRECT");

/** Spec 059: detail response → the complete topology view-model — the sole
 *  conversion seam so every relation family and degradation flag is carried.
 *  Spec 061: `instances` feeds the component-node status rollup; omitting it
 *  degrades statuses to no-data, never fabricated. */
export function mapProductTopology(
  d: ProductDetail,
  extras: { instances?: InstanceDepRef[] } = {},
): ProductTopology {
  return {
    composedBy: (d.composedBy ?? []).map(mapRelatedProduct),
    composes: (d.composes ?? []).map(mapRelatedProduct),
    consumesFrom: (d.consumesFrom ?? []).map(mapRelatedProduct),
    consumedBy: (d.consumedBy ?? []).map(mapRelatedProduct),
    dependsOnComponents: (d.components?.declared ?? [])
      .filter(isDirectDep)
      .map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        category: c.category,
        lifecycle: narrow<Lifecycle>(c.lifecycle, LIFECYCLES, "ACTIVE"),
        worstStatus: worstInstanceStatus(extras.instances, c.id),
      })),
    dependsOnGroups: (d.dependsOnGroups ?? []).map((g) => ({
      id: g.id,
      name: g.name,
      slug: g.slug,
      memberCount: g.memberCount,
      lifecycle: narrow<Lifecycle>(
        (g as { lifecycle?: string }).lifecycle,
        LIFECYCLES,
        "ACTIVE",
      ),
    })),
    unavailableGroups: d.unavailableRelationGroups ?? [],
  };
}

function mapProductDependent(p: {
  id: string;
  name: string;
  slug: string;
  type: string;
  lifecycle: string;
}): ComponentDependentNode {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    type: narrow<ProductType>(p.type, PRODUCT_TYPES, "CUSTOMER_FACING"),
    lifecycle: narrow<Lifecycle>(p.lifecycle, LIFECYCLES, "ACTIVE"),
  };
}

/** Spec 060: typed related-Component ref → lane node. */
export function mapRelatedComponent(ref: RelatedComponentRef): RelatedComponentNode {
  return {
    id: ref.id,
    name: ref.name,
    slug: ref.slug,
    category: ref.category,
    provider: narrow<Provider>(ref.provider, PROVIDERS, "OTHER"),
    resourceType: ref.resourceType,
    lifecycle: narrow<Lifecycle>(ref.lifecycle, LIFECYCLES, "ACTIVE"),
    // Spec 076 / ADR-133 — edge provenance (six edge-lane rows only).
    ...(ref.edgeProvenance !== undefined
      ? {
          edgeProvenance: ref.edgeProvenance,
          edgeImporterSourceId: ref.edgeImporterSourceId ?? null,
          edgeImporterConfigId: ref.edgeImporterConfigId ?? null,
          edgeImportRunId: ref.edgeImportRunId ?? null,
        }
      : {}),
  };
}

/** Spec 060: relationships read → view-model — the sole conversion seam so
 *  every typed lane, provenance path, and degradation flag is carried. */
export function mapComponentRelationships(
  res: ComponentRelationshipsResponse,
): ComponentRelationshipsView {
  const rel = res.relationships;
  return {
    component: mapRelatedComponent(res.component),
    dependsOn: rel.dependsOn.map(mapRelatedComponent),
    dependedOnBy: rel.dependedOnBy.map(mapRelatedComponent),
    sourcesFrom: rel.sourcesFrom.map(mapRelatedComponent),
    sourcedBy: rel.sourcedBy.map(mapRelatedComponent),
    exposes: rel.exposes.map(mapRelatedComponent),
    exposedBy: rel.exposedBy.map(mapRelatedComponent),
    productDependents: {
      direct: (rel.productDependents?.direct ?? []).map(mapProductDependent),
      viaGroups: (rel.productDependents?.viaGroups ?? []).map((p) => ({
        ...mapProductDependent(p),
        viaGroup: {
          id: p.viaGroup.id,
          name: p.viaGroup.name,
          slug: p.viaGroup.slug,
          lifecycle: narrow<Lifecycle>(p.viaGroup.lifecycle, LIFECYCLES, "ACTIVE"),
        },
      })),
    },
    instances: (rel.instances ?? []).map(mapComponentInstance),
    // Spec 075 / UX-LIB-05 — bounded library counts, separate from lanes.
    libraryCounts: rel.libraryCounts ?? { dependsOn: 0, dependedOnBy: 0 },
    unavailableKinds: res.unavailableKinds ?? [],
  };
}

function mapObservedComponent(ref: ObservedTopologyComponentRef): ObservedTopologyComponentNode {
  return {
    id: ref.id,
    name: ref.name,
    slug: ref.slug,
    category: ref.category,
    provider: narrow<Provider>(ref.provider, PROVIDERS, "OTHER"),
    resourceType: ref.resourceType,
    lifecycle: narrow<Lifecycle>(ref.lifecycle, LIFECYCLES, "ACTIVE"),
  };
}

/** Spec 093 / ADR-136: factual observed-topology read → row-oriented view.
 *  This is the sole conversion seam; exact corroboration remains grouped and
 *  provenance is preserved verbatim while freshness is only a display aid. */
export function mapObservedTopology(res: ObservedTopologyReadResult): ObservedTopologyView {
  return {
    component: mapObservedComponent(res.component),
    direction: res.direction,
    rows: res.data.map((claim) => {
      const latestObservedAt = claim.provenance.reduce<string | null>(
        (latest, p) => (latest === null || p.lastObservedAt > latest ? p.lastObservedAt : latest),
        null,
      );
      return {
        key: [
          claim.relation,
          claim.subjectInstance.id,
          claim.targetComponent.id,
          claim.destination ?? "",
        ].join("|"),
        relation: claim.relation,
        subjectInstance: {
          id: claim.subjectInstance.id,
          componentId: claim.subjectInstance.componentId,
          slug: claim.subjectInstance.slug,
          externalId: claim.subjectInstance.externalId,
          environment: narrow<Environment>(
            claim.subjectInstance.effectiveEnvironment,
            ENVIRONMENTS,
            "OTHER",
          ),
          reportedEnvironment: narrow<Environment>(
            claim.subjectInstance.environment,
            ENVIRONMENTS,
            "OTHER",
          ),
          status: narrow<InstanceStatus>(claim.subjectInstance.status, INSTANCE_STATUSES, "GONE"),
        },
        subjectComponent: mapObservedComponent(claim.subjectComponent),
        targetComponent: mapObservedComponent(claim.targetComponent),
        destination: claim.destination,
        provenance: claim.provenance.map((p) => ({ ...p })),
        latestObservedAt,
      };
    }),
    pagination: res.pagination,
    hiddenClaimCount: res.visibility.hiddenClaimCount,
  };
}

/** Spec 094: Product supporting-infrastructure summary API → keyed view model. */
export function mapProductSupportingInfrastructureSummary(
  res: ProductSupportingInfrastructureSummary,
): ProductSupportSummaryView {
  return {
    product: res.product,
    includeGone: res.includeGone,
    reachableComponentCount: res.scope.reachableComponentCount,
    componentsWithVisibleSupport: res.scope.componentsWithVisibleSupport,
    componentsWithoutVisibleSupport: res.scope.componentsWithoutVisibleSupport,
    hiddenClaimCount: res.scope.hiddenClaimCount,
    byComponentId: new Map(
      res.components.map((entry) => [
        entry.component.id,
        {
          componentId: entry.component.id,
          depSources: entry.depSources,
          visibleTargetCount: entry.visibleTargetCount,
          hiddenClaimCount: entry.hiddenClaimCount,
        },
      ]),
    ),
  };
}

export function mapComponentInstance(i: ApiInstance): ComponentInstance {
  return {
    id: i.id,
    environment: narrow<Environment>(i.environment, ENVIRONMENTS, "OTHER"),
    reportedEnvironment: narrow<Environment>(
      i.reportedEnvironment ?? i.environment,
      ENVIRONMENTS,
      "OTHER",
    ),
    environmentOverride: narrowOrNull<Environment>(i.environmentOverride, ENVIRONMENTS),
    environmentOverriddenBy: i.environmentOverriddenBy ?? null,
    environmentOverriddenAt: i.environmentOverriddenAt ?? null,
    region: i.region ?? null,
    status: narrow<InstanceStatus>(i.status, INSTANCE_STATUSES, "GONE"),
    version: i.version ?? null,
    url: i.url ?? null,
    externalId: i.externalId,
    lastSeenAt: i.lastSeenAt ?? null,
    rawConfig: i.rawConfig ?? null,
  };
}

export function mapComponent(
  c: ApiComponent | (ApiComponent & { instances?: ApiInstance[]; lastSeenAt?: string | null; details?: Record<string, unknown> | null; externalId?: string | null }),
): Component {
  const detail = c as ApiComponent & { instances?: ApiInstance[]; lastSeenAt?: string | null; details?: Record<string, unknown> | null; totalInstanceCount?: number; externalId?: string | null };
  return {
    id: c.id,
    name: c.name,
    slug: c.slug,
    category: c.category,
    // Detail-only identity (spec 075): normalized purl for LIBRARY rows.
    externalId: detail.externalId ?? null,
    provider: narrow<Provider>(c.provider, PROVIDERS, "OTHER"),
    resourceType: c.resourceType,
    lifecycle: narrow<Lifecycle>(c.lifecycle, LIFECYCLES, "ACTIVE"),
    componentGroups: (c.componentGroups ?? []).map((g) => ({
      id: g.id,
      name: g.name,
      slug: g.slug,
      autoSourceId: g.autoSourceId ?? null,
      autoGroupKey: g.autoGroupKey ?? null,
    })),
    teamOwnerId: c.teamOwnerId ?? null,
    teamOwnerName: c.teamOwnerName ?? null,
    tags: c.tags ?? [],
    links: c.links ?? [],
    sunsetAt: c.sunsetAt ?? null,
    instanceCount: c.instanceCount,
    totalInstanceCount: detail.totalInstanceCount,
    instances: (detail.instances ?? []).map(mapComponentInstance),
    lastSeenAt: detail.lastSeenAt ?? null,
    worstStatus: narrowOrNull<InstanceStatus>(detail.worstStatus, INSTANCE_STATUSES),
    details: detail.details ?? null,
  };
}

const depSourceLabel = (s: DepSource): string => {
  switch (s.kind) {
    case "DIRECT":
      return "Direct";
    case "GROUP":
      return `Group: ${s.group.name}`;
    case "INHERITED":
      return `Inherited: ${s.product.name}`;
  }
};

/** ComponentDepRef joined with the catalog component (when found) for display fields. */
const RANK: Record<InstanceStatus, number> = { ERROR: 0, GONE: 1, STOPPED: 2, RUNNING: 3 };

function worstInstanceStatus(instances: InstanceDepRef[] | undefined, componentId: string): InstanceStatus | null {
  const statuses = (instances ?? [])
    .filter((i) => i.componentId === componentId)
    .map((i) => narrowOrNull<InstanceStatus>(i.status, INSTANCE_STATUSES))
    // GONE is reconciliation state, never Component health (ADR-127 Amend. 2).
    .filter((s): s is Exclude<InstanceStatus, "GONE"> => s !== null && s !== "GONE");
  if (!statuses.length) return null;
  return statuses.reduce((a, b) => (RANK[b] < RANK[a] ? b : a));
}

export function mapDepComponent(
  ref: ComponentDepRef,
  catalog: ApiComponent[],
  instances?: InstanceDepRef[],
): ProductComponentRow {
  const full = catalog.find((c) => c.id === ref.id);
  return {
    id: ref.id,
    name: ref.name,
    slug: ref.slug,
    category: ref.category,
    lifecycle: narrow<Lifecycle>(ref.lifecycle, LIFECYCLES, "ACTIVE"),
    provider: full ? narrow<Provider>(full.provider, PROVIDERS, "OTHER") : null,
    resourceType: full?.resourceType ?? null,
    instanceCount: full?.instanceCount ?? null,
    componentGroupName:
      full?.componentGroups?.map((g) => g.name).join(", ") || null,
    lastSeenAt: full?.lastSeenAt ?? null,
    sources: [...ref.sources]
      .sort((a, b) => {
        const rank = (source: DepSource) => (source.kind === "INHERITED" ? 2 : source.kind === "GROUP" ? 1 : 0);
        return rank(a) - rank(b);
      })
      .map(depSourceLabel),
    worstStatus: worstInstanceStatus(instances, ref.id),
  };
}

export function mapComponentGroup(g: ApiComponentGroup): ComponentGroupView {
  return {
    id: g.id,
    name: g.name,
    slug: g.slug,
    description: g.description ?? null,
    lifecycle: narrow<Lifecycle>(g.lifecycle, LIFECYCLES, "ACTIVE"),
    team: g.teamOwnerName ?? null,
    members: g.memberCount ?? 0,
    autoSourceId: g.autoSourceId ?? null,
    autoGroupKey: g.autoGroupKey ?? null,
  };
}
