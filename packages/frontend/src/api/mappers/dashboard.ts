import type { ActivityFeedItem, AttentionKind, CatalogCoverage } from "@componode/core";
import type { AttentionItem } from "@/api/types";
import { ATTENTION_KIND_META } from "@/ux/lib/domain";
import type { AttentionEntry, AuditEvent } from "@/ux/lib/view-types";

/** What `failureCount` counts, per kind: [singular, plural]. */
const COUNTED: Partial<Record<AttentionKind, [string, string]>> = {
  FAILED_RUN: ["failed run", "failed runs"],
  PRODUCT_ERROR: ["component in error", "components in error"],
  INSTANCE_ERROR: ["instance in error", "instances in error"],
  INSTANCE_GONE: ["gone instance", "gone instances"],
};

export function mapAttentionItem(item: AttentionItem): AttentionEntry {
  const noun = COUNTED[item.kind];
  const products = item.affectedProducts;
  return {
    key: item.key,
    kindLabels: item.kinds.map((k) => ATTENTION_KIND_META[k]?.label ?? k),
    label: item.label,
    detail: item.detail,
    href: item.href,
    at: item.at,
    countLabel:
      item.failureCount != null && noun
        ? `${item.failureCount} ${noun[item.failureCount === 1 ? 0 : 1]}`
        : null,
    owner: item.owner
      ? `${item.owner.type === "TEAM" ? "Team" : "Line of business"} ${item.owner.name}`
      : null,
    affectedProducts:
      products && products.total > 0
        ? { items: products.items, more: products.total - products.items.length }
        : null,
    tone: ATTENTION_KIND_META[item.kind]?.tone === "destructive" ? "destructive" : "warning",
  };
}

export interface Ratio {
  n: number;
  d: number;
}

/** CatalogCoverage (missing counts) → per-facet "n of d" pairs. */
export function mapCoverage(c: CatalogCoverage): {
  owner: Ratio;
  description: Ratio;
  dependencies: Ratio;
} {
  const ratio = (missing: number): Ratio => ({
    n: c.products.total - missing,
    d: c.products.total,
  });
  return {
    owner: ratio(c.products.missingOwner),
    description: ratio(c.products.missingDescription),
    dependencies: ratio(c.products.missingDependencies),
  };
}

// entity_type slug → AuditEvent.entityKind union member. Shares the slug
// domain with ux/lib/entity-type-labels.ts but is a different codomain
// (feed-row kind, not display label) — intentionally a separate map.
const ENTITY_KIND: Record<string, AuditEvent["entityKind"]> = {
  digital_product: "product",
  component: "component",
  component_instance: "component",
  component_group: "component",
  importer_config: "importer",
  credential: "credential",
  user: "user",
  settings: "settings",
  session: "session",
  auth: "session",
  import_agent: "agent",
};

const ACTIONS = new Set([
  "created",
  "updated",
  "deleted",
  "revoked",
  "rotated",
  "enrolled",
  "signed_in",
  "ran",
]);

/**
 * ActivityFeedItem (entity or edge change) → sentence-style feed row.
 * The API resolves display names server-side; unresolvable rows (deleted
 * or non-entity) fall back to the entity-kind label — never raw
 * identifiers (gap G11 resolved, spec 033).
 */
export function mapActivityItem(item: ActivityFeedItem): AuditEvent {
  const kindLabel = (entityType: string) => ENTITY_KIND[entityType] ?? "other";
  const nameFallback = (entityType: string) =>
    ENTITY_KIND[entityType] && ENTITY_KIND[entityType] !== "other"
      ? ENTITY_KIND[entityType]
      : entityType;
  if (item.kind === "edge") {
    return {
      id: item.id,
      actor: item.createdByName ?? "system",
      action: ACTIONS.has(item.action) ? (item.action as AuditEvent["action"]) : "other",
      entityKind: kindLabel(item.fromEntityType),
      entityName: item.fromEntityName ?? nameFallback(item.fromEntityType),
      summary: `${item.edgeType} edge ${item.action} → ${item.toEntityName ?? nameFallback(item.toEntityType)}`,
      at: item.createdAt,
    };
  }
  const action = ACTIONS.has(item.action) ? (item.action as AuditEvent["action"]) : "other";
  const entityKind = kindLabel(item.entityType);
  const changes = item.changes
    ? Object.entries(item.changes)
        .map(([k, v]) => {
          const diff = v as { from?: unknown; to?: unknown } | null;
          return diff && typeof diff === "object" && "from" in diff && "to" in diff
            ? `${k} changed from ${String(diff.from)} to ${String(diff.to)}`
            : `${k} changed`;
        })
        .join("; ")
    : null;
  return {
    id: item.id,
    actor: item.createdByName ?? "system",
    action,
    entityKind,
    entityName: item.entityName ?? nameFallback(item.entityType),
    summary: changes ?? item.action,
    at: item.createdAt,
  };
}
