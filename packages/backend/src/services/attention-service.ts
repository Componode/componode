/**
 * The attention worklist (ADR-142, spec 119): one row per affected item,
 * derived on read from set-based queries, then filtered, sorted and paged in
 * memory. Side-effect-free (ADR-094); Kysely parameterized only (ADR-084).
 */
import {
  ATTENTION_KINDS,
  CERTIFICATE_CATEGORY,
  CERTIFICATE_CHANGE_LABELS,
  CERTIFICATE_RESOURCE_TYPE,
  isCertificateChangePending,
  type AttentionItem,
  type AttentionKind,
  type AttentionList,
  type CertificateChangeClassification,
  type ListAttentionQuery,
} from "@componode/core";
import { db } from "../db/connection.js";
import { paginationMeta } from "../utils/pagination.js";
import { computeHealthForProducts } from "./product-health-service.js";
import { coveragePopulationPredicate } from "./catalog-coverage-service.js";
import { freshnessByConfig } from "./freshness-service.js";
import { failureReason } from "./role-redaction.js";
import { lastDisconnectReasons } from "./agent-service.js";

// G5 convention: the credentials UI warns within 30 days of expiresAt —
// CREDENTIAL_EXPIRING uses the same window.
const CREDENTIAL_EXPIRY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const AFFECTED_PRODUCTS_PREVIEW = 3;

const IMPORTER_ISSUE_KINDS: ReadonlySet<AttentionKind> = new Set([
  "FAILED_RUN",
  "STALE_SOURCE",
  "OFFLINE_AGENT",
]);
// A deadline is more urgent the longer it has passed; everything else is
// most relevant when newest.
const OLDEST_FIRST: ReadonlySet<AttentionKind> = new Set([
  "CREDENTIAL_EXPIRING",
  "SUNSET_OVERDUE_PRODUCT",
  "SUNSET_OVERDUE_COMPONENT",
]);

type Problem = Pick<AttentionItem, "kind" | "detail" | "href" | "at" | "failureCount">;

interface Draft {
  label: string;
  owner: AttentionItem["owner"];
  affectedProducts: AttentionItem["affectedProducts"];
  problems: Problem[];
}

/** Collects problems per item key; the first caller describes the item. */
class Items {
  private readonly drafts = new Map<string, Draft>();

  add(key: string, item: Omit<Draft, "problems">, problem: Problem): void {
    const draft = this.drafts.get(key);
    if (draft) draft.problems.push(problem);
    else this.drafts.set(key, { ...item, problems: [problem] });
  }

  toList(): AttentionItem[] {
    return [...this.drafts].map(([key, { problems, ...item }]) => {
      const ranked = problems.sort((a, b) => rank(a.kind) - rank(b.kind));
      return { key, ...item, ...ranked[0]!, kinds: ranked.map((p) => p.kind) };
    });
  }
}

const rank = (kind: AttentionKind) => ATTENTION_KINDS.indexOf(kind);

const iso = (value: string | Date | null | undefined) =>
  value ? new Date(value).toISOString() : null;

const bare = (label: string) => ({ label, owner: null, affectedProducts: null });

/** Compact relative-past string for detail lines ("2h ago"). */
function relAgo(at: string | null): string | null {
  if (!at) return null;
  const mins = Math.floor((Date.now() - new Date(at).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

/** "Expired 2d ago" / "Expires in 3d" / "Expires today". */
function expiryDistance(expiresAt: string): string {
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms < 0) return `Expired ${relAgo(expiresAt) ?? "recently"}`;
  const days = Math.ceil(ms / (24 * 60 * 60 * 1000));
  return days <= 1 ? "Expires today" : `Expires in ${days}d`;
}

const joined = (parts: (string | null | undefined)[], separator = " · ") =>
  parts.filter(Boolean).join(separator) || null;

/** FAILED_RUN and STALE_SOURCE, one item per importer config. */
async function importerItems(items: Items, includeAdminItems: boolean): Promise<void> {
  // A failure is resolved once the same config completes a newer run.
  const unresolved = db
    .selectFrom("import_runs")
    .where("import_runs.status", "=", "FAILED")
    .where("import_runs.configId", "is not", null)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom("import_runs as newer")
            .select("newer.id")
            .whereRef("newer.configId", "=", "import_runs.configId")
            .whereRef("newer.createdAt", ">", "import_runs.createdAt")
            .where("newer.status", "=", "COMPLETED"),
        ),
      ),
    );

  const [configs, latest, totals, freshness, retiredBindings] = await Promise.all([
    db.selectFrom("importer_configs").select(["id", "importerName", "label"]).execute(),
    unresolved
      .select([
        "import_runs.id",
        "import_runs.configId",
        "import_runs.errorType",
        "import_runs.errorMessage",
      ])
      .distinctOn("import_runs.configId")
      .orderBy("import_runs.configId")
      .orderBy("import_runs.createdAt", "desc")
      .execute(),
    unresolved
      .select((eb) => [
        "import_runs.configId",
        eb.fn.countAll().as("failures"),
        eb.fn
          .max(eb.fn.coalesce("import_runs.completedAt", "import_runs.createdAt"))
          .as("at"),
      ])
      .groupBy("import_runs.configId")
      .execute(),
    freshnessByConfig(),
    db
      .selectFrom("importer_sources")
      .select("boundConfigId")
      .where("status", "=", "RETIRED")
      .where("boundConfigId", "is not", null)
      .execute(),
  ]);

  const latestByConfig = new Map(latest.map((r) => [r.configId!, r]));
  const totalsByConfig = new Map(totals.map((r) => [r.configId!, r]));
  const retired = new Set(retiredBindings.map((r) => r.boundConfigId));

  for (const config of configs) {
    const key = `config:${config.id}`;
    const item = bare(`${config.importerName} / ${config.label}`);
    const run = latestByConfig.get(config.id);
    const fresh = freshness.get(config.id);
    if (run) {
      const total = totalsByConfig.get(config.id)!;
      items.add(key, item, {
        kind: "FAILED_RUN",
        // ADR-142 Amendment 1: failure text can quote admin-only names.
        detail: includeAdminItems
          ? joined([run.errorType, run.errorMessage], ": ")
          : failureReason(run.errorType),
        href: `/importers/${config.id}/runs/${run.id}`,
        at: iso(total.at),
        failureCount: Number(total.failures),
      });
    } else if (fresh?.state === "STALE" && !retired.has(config.id)) {
      items.add(key, item, {
        kind: "STALE_SOURCE",
        detail: `Last completed import ${relAgo(fresh.lastCompletedRunAt)}`,
        href: `/importers/${config.id}`,
        at: fresh.lastCompletedRunAt,
        failureCount: null,
      });
    }
  }
}

/** Component and Digital Product items. */
async function catalogItems(items: Items): Promise<void> {
  const nowIso = new Date().toISOString();
  const [instanceRows, certificateRows, sunsetRows, products, edges, teams, lobs] =
    await Promise.all([
      db
        .selectFrom("component_instances")
        .innerJoin("components", "components.id", "component_instances.componentId")
        .select((eb) => [
          "component_instances.componentId",
          "component_instances.status",
          eb.fn.countAll().as("instances"),
          eb.fn.max("component_instances.lastSeenAt").as("lastSeenAt"),
        ])
        .where("component_instances.status", "in", ["ERROR", "GONE"])
        .where("components.lifecycle", "=", "ACTIVE")
        .groupBy(["component_instances.componentId", "component_instances.status"])
        .execute(),
      // ADR-137: a certificate change needs attention until acknowledged.
      db
        .selectFrom("components")
        .select(["id", "details"])
        .where("category", "=", CERTIFICATE_CATEGORY)
        .where("resourceType", "=", CERTIFICATE_RESOURCE_TYPE)
        .where("lifecycle", "=", "ACTIVE")
        .where((eb) => eb(eb.ref("details", "->>").key("changedAt"), "is not", null))
        .execute(),
      db
        .selectFrom("components")
        .select(["id", "sunsetAt"])
        .where((eb) => coveragePopulationPredicate(eb))
        .where("sunsetAt", "<", nowIso)
        .execute(),
      db
        .selectFrom("digital_products")
        .select(["id", "name", "slug", "lifecycle", "sunsetAt", "teamOwnerId", "lobOwnerId"])
        .where("lifecycle", "!=", "RETIRED")
        .execute(),
      // Direct and group-mediated dependencies of non-retired products.
      db
        .selectFrom("product_depends_on_component")
        .select(["productId", "componentId"])
        .union((eb) =>
          eb
            .selectFrom("product_depends_on_component_group")
            .innerJoin(
              "component_group_members",
              "component_group_members.groupId",
              "product_depends_on_component_group.componentGroupId",
            )
            .select([
              "product_depends_on_component_group.productId",
              "component_group_members.componentId",
            ]),
        )
        .execute(),
      db.selectFrom("teams").select(["id", "name"]).execute(),
      db.selectFrom("line_of_businesses").select(["id", "name"]).execute(),
    ]);

  const teamNames = new Map(teams.map((t) => [t.id, t.name]));
  const lobNames = new Map(lobs.map((l) => [l.id, l.name]));
  const owner = (teamId: string | null, lobId: string | null): AttentionItem["owner"] => {
    const team = teamId ? teamNames.get(teamId) : undefined;
    if (team) return { type: "TEAM", name: team };
    const lob = lobId ? lobNames.get(lobId) : undefined;
    return lob ? { type: "LOB", name: lob } : null;
  };

  // --- Components -----------------------------------------------------------
  const problems: [string, Problem][] = [];
  for (const row of instanceRows) {
    const seen = relAgo(iso(row.lastSeenAt));
    problems.push([
      row.componentId,
      {
        kind: row.status === "ERROR" ? "INSTANCE_ERROR" : "INSTANCE_GONE",
        detail: joined([row.status, seen ? `last seen ${seen}` : null]),
        href: "",
        at: iso(row.lastSeenAt),
        failureCount: Number(row.instances),
      },
    ]);
  }
  for (const row of certificateRows) {
    const details = (row.details ?? {}) as {
      changedAt?: string;
      acknowledgedAt?: string;
      previous?: { classification?: string };
    };
    if (!isCertificateChangePending(details)) continue;
    const classification = details.previous?.classification;
    problems.push([
      row.id,
      {
        kind: "CERTIFICATE_CHANGED",
        detail: joined([
          classification
            ? (CERTIFICATE_CHANGE_LABELS[classification as CertificateChangeClassification] ??
              classification)
            : null,
          relAgo(details.changedAt!),
        ]),
        href: "",
        at: details.changedAt!,
        failureCount: null,
      },
    ]);
  }
  for (const row of sunsetRows) {
    const at = iso(row.sunsetAt);
    problems.push([
      row.id,
      {
        kind: "SUNSET_OVERDUE_COMPONENT",
        detail: `Sunset ${relAgo(at) ?? "passed"}`,
        href: "",
        at,
        failureCount: null,
      },
    ]);
  }

  const productById = new Map(products.map((p) => [p.id, p]));
  const sourcesByProduct = new Map<string, Set<string>>();
  const dependentsByComponent = new Map<string, Set<string>>();
  for (const edge of edges) {
    const productId = edge.productId!;
    const componentId = edge.componentId!;
    if (!productById.has(productId)) continue;
    let sources = sourcesByProduct.get(productId);
    if (!sources) sourcesByProduct.set(productId, (sources = new Set()));
    sources.add(componentId);
    let dependents = dependentsByComponent.get(componentId);
    if (!dependents) dependentsByComponent.set(componentId, (dependents = new Set()));
    dependents.add(productId);
  }

  const componentIds = [...new Set(problems.map(([id]) => id))];
  const components =
    componentIds.length === 0
      ? []
      : await db
          .selectFrom("components")
          .select(["id", "name", "slug", "teamOwnerId"])
          .where("id", "in", componentIds)
          .execute();
  const componentById = new Map(components.map((c) => [c.id, c]));

  for (const [componentId, problem] of problems) {
    const component = componentById.get(componentId);
    if (!component) continue;
    const dependents = [...(dependentsByComponent.get(componentId) ?? [])]
      .map((id) => productById.get(id)!)
      .sort((a, b) => a.name.localeCompare(b.name));
    items.add(
      `component:${componentId}`,
      {
        label: component.name,
        owner: owner(component.teamOwnerId, null),
        affectedProducts: {
          total: dependents.length,
          items: dependents
            .slice(0, AFFECTED_PRODUCTS_PREVIEW)
            .map(({ name, slug }) => ({ name, slug })),
        },
      },
      { ...problem, href: `/components/${component.slug}` },
    );
  }

  // --- Digital Products -----------------------------------------------------
  const health = await computeHealthForProducts(products.map((p) => p.id));
  const errorSeenAt = new Map(
    instanceRows
      .filter((r) => r.status === "ERROR")
      .map((r) => [r.componentId, iso(r.lastSeenAt)]),
  );
  for (const product of products) {
    const key = `product:${product.id}`;
    const item = {
      label: product.name,
      owner: owner(product.teamOwnerId, product.lobOwnerId),
      affectedProducts: null,
    };
    const href = `/products/${product.slug}`;
    if (health.get(product.id)?.status === "ERROR") {
      const failing = [...(sourcesByProduct.get(product.id) ?? [])].filter((id) =>
        errorSeenAt.has(id),
      );
      items.add(key, item, {
        kind: "PRODUCT_ERROR",
        detail: null,
        href,
        at: failing.map((id) => errorSeenAt.get(id)!).filter(Boolean).sort().at(-1) ?? null,
        failureCount: failing.length,
      });
    }
    const sunsetAt = iso(product.sunsetAt);
    if (product.lifecycle === "ACTIVE" && sunsetAt && sunsetAt < nowIso) {
      items.add(key, item, {
        kind: "SUNSET_OVERDUE_PRODUCT",
        detail: `Sunset ${relAgo(sunsetAt) ?? "passed"}`,
        href,
        at: sunsetAt,
        failureCount: null,
      });
    }
  }
}

/** OFFLINE_AGENT and CREDENTIAL_EXPIRING — ADMIN-only data (ADR-142 d5). */
async function adminItems(items: Items): Promise<void> {
  const [agents, credentials] = await Promise.all([
    // An OFFLINE agent that still owns bound configs: their runs sit queued.
    db
      .selectFrom("import_agents")
      .select(["id", "name", "lastSeenAt"])
      .where("status", "=", "OFFLINE")
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom("importer_configs")
            .select("importer_configs.id")
            .whereRef("importer_configs.agentId", "=", "import_agents.id"),
        ),
      )
      .execute(),
    db
      .selectFrom("credentials")
      .select(["id", "label", "expiresAt"])
      .where("status", "=", "ACTIVE")
      .where("expiresAt", "is not", null)
      .where("expiresAt", "<=", new Date(Date.now() + CREDENTIAL_EXPIRY_WINDOW_MS).toISOString())
      .execute(),
  ]);
  const reasons = await lastDisconnectReasons(agents.map((a) => a.id));

  for (const agent of agents) {
    const seen = iso(agent.lastSeenAt);
    items.add(`agent:${agent.id}`, bare(agent.name), {
      kind: "OFFLINE_AGENT",
      detail: joined([
        seen ? `Last heartbeat ${relAgo(seen)}` : "No recent contact",
        reasons.get(agent.id),
      ]),
      href: `/agents/${agent.id}`,
      at: seen,
      failureCount: null,
    });
  }
  for (const credential of credentials) {
    const expiresAt = iso(credential.expiresAt)!;
    items.add(`credential:${credential.id}`, bare(credential.label), {
      kind: "CREDENTIAL_EXPIRING",
      detail: expiryDistance(expiresAt),
      href: `/credentials/${credential.id}`,
      at: expiresAt,
      failureCount: null,
    });
  }
}

/** Items without a time sort last in either direction. */
function compareAt(a: string | null, b: string | null, direction: 1 | -1): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a.localeCompare(b) * direction;
}

const byKey = (a: AttentionItem, b: AttentionItem) => a.key.localeCompare(b.key);

const bySeverity = (a: AttentionItem, b: AttentionItem) =>
  rank(a.kind) - rank(b.kind) ||
  compareAt(a.at, b.at, OLDEST_FIRST.has(a.kind) ? 1 : -1) ||
  byKey(a, b);

function sortItems(
  items: AttentionItem[],
  { sort, order }: Pick<ListAttentionQuery, "sort" | "order">,
): AttentionItem[] {
  const direction = order === "asc" ? 1 : -1;
  return items.sort((a, b) => {
    if (sort === "latest") return compareAt(a.at, b.at, direction) || byKey(a, b);
    if (sort === "name") return (a.label.localeCompare(b.label) || byKey(a, b)) * direction;
    return bySeverity(a, b) * direction;
  });
}

export async function listAttention(
  query: ListAttentionQuery,
  { includeAdminItems }: { includeAdminItems: boolean },
): Promise<AttentionList> {
  const items = new Items();
  await Promise.all([
    importerItems(items, includeAdminItems),
    catalogItems(items),
    // Not even read for other roles, so they can never reach a total.
    includeAdminItems ? adminItems(items) : undefined,
  ]);
  const all = items.toList();

  const search = query.search?.toLowerCase();
  const matches = all.filter(
    (item) =>
      (!query.kind?.length || item.kinds.some((k) => query.kind!.includes(k))) &&
      (!search || item.label.toLowerCase().includes(search)),
  );
  const offset = (query.page - 1) * query.pageSize;

  return {
    data: sortItems(matches, query).slice(offset, offset + query.pageSize),
    pagination: paginationMeta(matches.length, query.page, query.pageSize),
    importerIssues: all.filter((item) => IMPORTER_ISSUE_KINDS.has(item.kind)).length,
  };
}
