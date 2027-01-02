import { uuidv7 } from "uuidv7";
import PQueue from "p-queue";
import {
  RUN_ERROR_TYPES,
  NOOP_TRACER,
  canonicalizeSourceIdentity,
  isDeclaredEdgesEnabled,
  planCertificateUpdate,
  readCertificateAssetDetails,
  CERTIFICATE_RESOURCE_TYPE,
  type CertificateDetails,
  type CertificatePlan,
  unqualifyExternalId,
  validateDiscoveredAssetDetailed,
  type DiscoveredAsset,
  type DiscoveredObservedTopology,
  type ImportRun,
  type ImportRunError,
  type ListImporterRunsQuery,
  type ListRunErrorsQuery,
  type Logger,
  type ManagedCheckDefinition,
  type Paginated,
  HUB_TARGET_KIND_LABEL,
  isOptionalTargetRefAbsent,
  manifestTargetKind,
} from "@componode/core";
import { db } from "../db/connection.js";
import { logger as appLogger } from "../plugins/logging.js";
import { getImporter, getManifest } from "./importer-registry.js";
import {
  assertRequiredSecrets,
  resolveImportSecrets,
  type CredentialRecord,
} from "../utils/secret-resolver.js";
import { loadKeyring } from "../utils/credential-crypto.js";
import { generateUniqueSlug, generateComponentSlug, generateInstanceSlug } from "../utils/slug.js";
import { metrics } from "../plugins/metrics.js";
import { traceDbQuery } from "../plugins/tracing.js";
import { sql, type Kysely, type Selectable } from "kysely";
import type { DB, ImportRunRow } from "../db/types.js";
import { writeEntityChange, type Actor } from "./audit-service.js";
import { runSuggestionPass } from "./edge-suggestion-service.js";
import {
  collectDeclaredEdges,
  runImporterEdgePass,
  type DeclaredEdge,
} from "./importer-edge-pass.js";
import { runBomMatchPass } from "./bom-match-service.js";
import { runAutoGroupPass } from "./source-group-service.js";
import { runObservedTopologyPass } from "./observed-topology-pass.js";
import {
  hasEffectiveActiveComponentMembership,
  markOrphanedInstancesGone,
  recordRunSourceIdentity,
} from "./importer-source-service.js";
import {
  cleanupManagedChecksForGoneInstances,
  reconcileSourceCheckMemberships,
  syncManagedCheck,
} from "./url-check-service.js";
import { resolveHubTargetProfile } from "./hub-target-service.js";
import { failureReason, safeErrorType } from "./role-redaction.js";
import {
  deleteAbsentBomEntries,
  processBomEntries,
  type BomScope,
} from "./bom-service.js";
import { paginateQuery, sortTarget, type OrderTarget } from "../utils/pagination.js";

type ImportRunSortKey = NonNullable<ListImporterRunsQuery["sort"]>;
type RunErrorSortKey = NonNullable<ListRunErrorsQuery["sort"]>;

/** Sort whitelists mirror the run/errors query schemas (spec 069 / B.3). */
const IMPORT_RUN_SORT_COLUMNS: Record<ImportRunSortKey, OrderTarget> = {
  startedAt: "import_runs.startedAt",
  createdAt: "import_runs.createdAt",
  status: "import_runs.status",
  completedAt: "import_runs.completedAt",
  assetsProcessed: "import_runs.assetsProcessed",
};

const RUN_ERROR_SORT_COLUMNS: Record<RunErrorSortKey, OrderTarget> = {
  createdAt: "import_run_errors.createdAt",
  errorType: "import_run_errors.errorType",
  assetExternalId: "import_run_errors.assetExternalId",
  errorMessage: "import_run_errors.errorMessage",
};

const maxConcurrency = parseInt(process.env.IMPORTER_MAX_CONCURRENCY ?? "3", 10);
if (isNaN(maxConcurrency) || maxConcurrency < 1) {
  throw new Error("Invalid IMPORTER_MAX_CONCURRENCY");
}

const queue = new PQueue({ concurrency: maxConcurrency });
const runningControllers = new Map<string, AbortController>();

// Remote dispatch seam (spec 027): app.ts installs the RemoteRunService so
// this module never imports it — that would create an import cycle since
// the remote service reuses this module's shared run internals.
export interface RemoteRunDispatcher {
  enqueue(runId: string): Promise<void>;
  cancelRemoteRun(runId: string): Promise<void>;
}

let remoteDispatcher: RemoteRunDispatcher | null = null;

export function setRemoteRunDispatcher(d: RemoteRunDispatcher | null): void {
  remoteDispatcher = d;
}

/**
 * Quiesce seam for test truncation/teardown (spec 114, issue #410): resolves
 * when every queued and in-flight local import worker has fully finished —
 * including the post-completion passes (suggestion/BOM/edge/topology) that run
 * inside the worker after the terminal status write. Scope is the local
 * queue only: agent-dispatched runs finalize post-terminal on the hub through
 * a separate fire-and-forget frame queue (see remote-run-service), which
 * this drain does not cover.
 * Passive observation only: no pause, cancellation, or lifecycle change.
 */
export async function drainImportRunQueue(): Promise<void> {
  await queue.onIdle();
}

// Shared run internals — reused by remote-run-service so remote runs get
// identical upsert, reconciliation, and bookkeeping behavior (ADR-116).

/**
 * Spec 073 (FR-017): importer-sbom-file's `componentSlug` resolves at
 * dispatch to the component's dedup triple (`resolvedComponent`), which the
 * importer stamps verbatim — the run fails TARGET_RESOLUTION_FAILED before
 * the importer starts when the slug is missing, points at a RETIRED
 * component, or lands on a component with no externalId (manual components
 * can't be dedup-targeted). Remote runs resolve at job load instead so the
 * triple travels inside the job payload.
 */
export async function resolveSbomFileScope(
  importerName: string,
  scope: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (importerName !== "sbom-file") return scope;
  const slug = typeof scope.componentSlug === "string" ? scope.componentSlug.trim() : "";
  const component = slug
    ? await db
        .selectFrom("components")
        .select(["category", "provider", "externalId", "name", "slug", "lifecycle"])
        .where("slug", "=", slug)
        .executeTakeFirst()
    : undefined;
  if (!component || component.lifecycle === "RETIRED" || !component.externalId) {
    throw Object.assign(
      new Error(
        `sbom-file: componentSlug "${slug || "(missing)"}" does not resolve to an active component`,
      ),
      { code: "TARGET_RESOLUTION_FAILED" },
    );
  }
  return {
    ...scope,
    resolvedComponent: {
      category: component.category,
      provider: component.provider,
      externalId: component.externalId,
      name: component.name,
      slug: component.slug,
    },
  };
}

export function runActor(importerName: string): Actor {
  return { id: null, name: `importer:${importerName}` };
}

export function createRunLogger(runId: string): Logger {
  const child = appLogger.child({ runId });
  return {
    debug: (msg, data) => child.debug(data ?? {}, msg),
    info: (msg, data) => child.info(data ?? {}, msg),
    warn: (msg, data) => child.warn(data ?? {}, msg),
    error: (msg, data) => child.error(data ?? {}, msg),
    child: (bindings) => createRunLogger(`${runId}:${JSON.stringify(bindings)}`),
  };
}

export function isAbortError(err: unknown): boolean {
  if (err instanceof Error && err.name === "AbortError") return true;
  if (err instanceof Error && err.message === "AbortError") return true;
  if (typeof err === "object" && err !== null && "name" in err && (err as { name: string }).name === "AbortError") {
    return true;
  }
  return false;
}

export async function updateRun(
  runId: string,
  updates: Partial<ImportRun> & Record<string, unknown>,
): Promise<void> {
  await db.updateTable("import_runs").set(updates).where("id", "=", runId).execute();
}

export async function insertRunError(
  runId: string,
  assetExternalId: string | null,
  errorType: string,
  errorMessage: string,
  errorStack?: string | null,
): Promise<void> {
  await db
    .insertInto("import_run_errors")
    .values({
      id: uuidv7(),
      runId,
      assetExternalId,
      errorType,
      errorMessage,
      errorStack: errorStack ?? null,
      createdAt: new Date().toISOString(),
    })
    .execute();
}

async function ensureUniqueComponentSlug(
  trx: Kysely<DB>,
  base: string,
): Promise<string> {
  return generateUniqueSlug(base, async (slug) => {
    const existing = await trx
      .selectFrom("components")
      .select("components.id")
      .where("components.slug", "=", slug)
      .executeTakeFirst();
    return existing !== undefined;
  });
}

async function ensureUniqueInstanceSlug(
  trx: Kysely<DB>,
  base: string,
  componentId: string,
): Promise<string> {
  return generateUniqueSlug(base, async (slug) => {
    const existing = await trx
      .selectFrom("component_instances")
      .select("component_instances.id")
      .where("component_instances.componentId", "=", componentId)
      .where("component_instances.slug", "=", slug)
      .executeTakeFirst();
    return existing !== undefined;
  });
}

/** Source attribution for a run — null pair = legacy config-scoped run. */
export interface RunSource {
  sourceId: string | null;
  sourceIdentity: string | null;
  /** The run's config — adoption is provenance-scoped to its runs. */
  configId: string | null;
}

/** A managed check definition plus the instance URL it defaults to —
 *  extracted from the validated v2 collection scope (spec 058). */
export interface ManagedCheckEntry {
  def: ManagedCheckDefinition;
  instanceUrl: string | null;
}

/**
 * Extract managed check definitions from a v2 collection scope, keyed
 * `componentKey::instanceKey`. Non-collection scopes return null so other
 * importers keep byte-identical behavior.
 */
export function managedCheckDefsFromScope(
  scope: unknown,
): Map<string, ManagedCheckEntry> | null {
  if (!scope || typeof scope !== "object") return null;
  const components = (scope as { components?: unknown }).components;
  if (!Array.isArray(components)) return null;
  const map = new Map<string, ManagedCheckEntry>();
  for (const comp of components) {
    if (!comp || typeof comp !== "object") continue;
    const componentKey = (comp as { componentKey?: unknown }).componentKey;
    const instances = (comp as { instances?: unknown }).instances;
    if (typeof componentKey !== "string" || !Array.isArray(instances)) continue;
    for (const inst of instances) {
      if (!inst || typeof inst !== "object") continue;
      const instanceKey = (inst as { instanceKey?: unknown }).instanceKey;
      const check = (inst as { check?: unknown }).check;
      if (typeof instanceKey === "string" && check && typeof check === "object") {
        const url = (inst as { url?: unknown }).url;
        map.set(`${componentKey}::${instanceKey}`, {
          def: check as ManagedCheckDefinition,
          instanceUrl: typeof url === "string" ? url : null,
        });
      }
    }
  }
  return map;
}

function isUrlLike(id: string): boolean {
  if (!/^https?:\/\//i.test(id)) return false;
  try {
    new URL(id);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a stored externalId is the raw spelling of the canonical
 * `target`: exact canonicalized match, or a URL-ish prefix before any
 * colon that canonicalizes (walks every colon right-to-left so
 * port-bearing endpoints like `{rawEp}:{rtype}:0` still match).
 */
function matchesCanonicalForm(stored: string, target: string): boolean {
  if (canonicalizeSourceIdentity(stored) === target) return true;
  for (let i = stored.lastIndexOf(":"); i > 0; i = stored.lastIndexOf(":", i - 1)) {
    const prefix = stored.slice(0, i);
    const canonPrefix = canonicalizeSourceIdentity(prefix);
    if (canonPrefix !== prefix && `${canonPrefix}${stored.slice(i)}` === target) {
      return true;
    }
  }
  return false;
}

export async function processAsset(
  trx: Kysely<DB>,
  runId: string,
  importerName: string,
  asset: DiscoveredAsset,
  triggeredBy: string | null,
  source: RunSource = { sourceId: null, sourceIdentity: null, configId: null },
  managedChecks: Map<string, ManagedCheckEntry> | null = null,
): Promise<{
  componentId: string;
  created: boolean;
  instancesOrphaned: number;
  packages: { created: number; updated: number; unchanged: number };
  bomScopes: BomScope[];
  topologyDeclarations: {
    subjectInstanceId: string;
    entries: DiscoveredObservedTopology[];
  }[];
  /** Spec 100: a report-only asset that created nothing (no stored row to merge against). */
  skipped?: true;
}> {
  const { sourceId, sourceIdentity } = source;
  const now = new Date().toISOString();
  const actor = runActor(importerName);

  let component = await trx
    .selectFrom("components")
    .selectAll()
    .where("category", "=", asset.category)
    .where("provider", "=", asset.provider)
    .where("externalId", "=", asset.externalId)
    .executeTakeFirst();

  // Adopt-on-report (ADR-120): an adopting run emitting a source-qualified
  // externalId that misses falls back to the pre-migration legacy form and
  // adopts that row — rewriting its externalId to the qualified form —
  // unless another Source already holds an active membership on it. Rows
  // never re-reported keep their legacy externalId and provenance.
  if (!component && sourceId && sourceIdentity) {
    const legacyId = unqualifyExternalId(asset.externalId, sourceIdentity);
    // Adoption is provenance-scoped (ADR-120 A2 §6): only rows last seen
    // by runs of THIS config may adopt — a provider-wide match could
    // steal another system's row on an id collision (e.g. GHES repo #42
    // adopting a github.com row). No config provenance → no adoption.
    const runConfigId = source.configId;
    // Subquery — only materialized inside the runConfigId-guarded lookups.
    const configRunIds = trx
      .selectFrom("import_runs")
      .select("id")
      .where("configId", "=", runConfigId);
    let legacy;
    if (legacyId !== null && runConfigId !== null) {
      legacy = await trx
        .selectFrom("components")
        .selectAll()
        .where("category", "=", asset.category)
        .where("provider", "=", asset.provider)
        .where("externalId", "=", legacyId)
        .where("lastSeenInRunId", "in", configRunIds)
        .executeTakeFirst();
    }
    // Canonical fallback (ADR-120): pre-migration rows may hold a raw URL
    // spelling (userinfo/auth params/trailing-slash drift) that canonical
    // emits no longer equal. Two bounded cases:
    //  (a) bare-URL emits (legacyId null) → compare canonicalized stored id;
    //  (b) qualified emits whose localId embeds an endpoint (legacyId
    //      contains "://") → canonicalize the stored id's URL-ish prefix.
    if (!legacy && runConfigId !== null) {
      const target =
        legacyId === null && isUrlLike(asset.externalId)
          ? asset.externalId
          : legacyId !== null && legacyId.includes("://")
            ? legacyId
            : null;
      if (target) {
        const candidates = await trx
          .selectFrom("components")
          .selectAll()
          .where("category", "=", asset.category)
          .where("provider", "=", asset.provider)
          .where("lastSeenInRunId", "in", configRunIds)
          .limit(500)
          .execute();
        legacy = candidates.find(
          (c) =>
            typeof c.externalId === "string" &&
            matchesCanonicalForm(c.externalId, target),
        );
      }
    }
    // Identity-transition adoption (ADR-120 A2): a Source whose reported
    // identity changed mid-life (github login/ → org/ on permission gain)
    // re-emits qualified ids under the NEW identity — `unqualifyExternalId`
    // can't strip the old prefix. Match stored ids by their `{*}::localId`
    // tail instead — provenance still bounds this to the config's runs.
    if (!legacy && legacyId !== null && runConfigId !== null) {
      const candidates = await trx
        .selectFrom("components")
        .selectAll()
        .where("category", "=", asset.category)
        .where("provider", "=", asset.provider)
        .where("lastSeenInRunId", "in", configRunIds)
        .where("externalId", "like", `%::${legacyId}`)
        .execute();
      legacy = candidates.find(
        (c) =>
          typeof c.externalId === "string" &&
          c.externalId.split("::").pop() === legacyId,
      );
    }
    if (legacy) {
        // Effective-active union (ADR-119 A1): a foreign membership only
        // blocks adoption while its Source is ACTIVE or UNMONITORED — a
        // RETIRED source's membership no longer defends the row.
        const foreignActive = await trx
          .selectFrom("source_component_memberships")
          .leftJoin(
            "importer_sources",
            "importer_sources.id",
            "source_component_memberships.sourceId",
          )
          .select("source_component_memberships.id")
          .where("source_component_memberships.componentId", "=", legacy.id)
          .where("source_component_memberships.sourceId", "!=", sourceId)
          .where("source_component_memberships.active", "=", true)
          .where("importer_sources.status", "in", ["ACTIVE", "UNMONITORED"])
          .executeTakeFirst();
        if (!foreignActive) {
          await trx
            .updateTable("components")
            .set({ externalId: asset.externalId, updatedAt: now })
            .where("id", "=", legacy.id)
            .execute();
          await writeEntityChange(
            {
              entityType: "component",
              entityId: legacy.id,
              action: "update",
              changes: {
                externalId: asset.externalId,
                previousExternalId: legacy.externalId,
                reason: "adopt-on-report",
              },
              importRunId: runId,
              actor,
            },
            trx,
          );
          component = legacy;
        }
    }
  }

  let componentId: string;
  let componentSlug: string;
  let created: boolean;

  // ADR-137: Certificate Components never take the importer's details
  // verbatim — the reported observation is merged against the stored record
  // so an unchanged certificate causes no write and a changed one is
  // classified, audited, and surfaced in Needs attention.
  let certPlan: CertificatePlan | null = null;
  if (asset.category === "CERTIFICATE" && asset.resourceType === CERTIFICATE_RESOURCE_TYPE) {
    const reported = readCertificateAssetDetails(asset.details);
    certPlan = planCertificateUpdate(
      (component?.details as CertificateDetails | null | undefined) ?? null,
      reported.endpoint,
      reported.observation,
      now,
    );
  }
  // Spec 100 / ADR-137 Amendment: a report-only certificate asset only
  // reports an observation about a provider's declaration. With no stored
  // Certificate Component and nothing to baseline (a Route that declares no
  // certificate, or whose certificate is unreadable) it creates nothing.
  if (
    asset.reportOnly === true &&
    certPlan !== null &&
    !component &&
    certPlan.details.certificate === null
  ) {
    return {
      componentId: "",
      created: false,
      instancesOrphaned: 0,
      packages: { created: 0, updated: 0, unchanged: 0 },
      bomScopes: [],
      topologyDeclarations: [],
      skipped: true,
    };
  }
  const resolvedDetails = certPlan ? (certPlan.details as unknown as Record<string, unknown>) : (asset.details ?? null);

  if (component) {
    componentId = component.id;
    componentSlug = component.slug;
    created = false;
    const reactivating = component.lifecycle === "RETIRED";
    // Unchanged certificate: leave the Component row byte-identical. Source
    // membership freshness (below) is what keeps it from being retired.
    const untouched =
      certPlan?.action === "skip" && !reactivating && component.name === asset.name;
    if (!untouched) {
      await trx
        .updateTable("components")
        .set({
          name: asset.name,
          resourceType: asset.resourceType,
          details: resolvedDetails,
          lifecycle: "ACTIVE",
          lastSeenAt: now,
          lastSeenInRunId: runId,
          updatedAt: now,
        })
        .where("id", "=", componentId)
        .execute();
    }
    if (certPlan?.change) {
      await writeEntityChange(
        {
          entityType: "component",
          entityId: componentId,
          action: "certificate.changed",
          changes: {
            classification: certPlan.change.classification,
            before: certPlan.change.before,
            after: certPlan.change.after,
          },
          importRunId: runId,
          actor,
        },
        trx,
      );
    }

    if (reactivating) {
      await writeEntityChange(
        {
          entityType: "component",
          entityId: componentId,
          action: "lifecycle",
          changes: { lifecycle: "ACTIVE", previousLifecycle: component.lifecycle },
          importRunId: runId,
          actor,
        },
        trx,
      );
    }
  } else {
    componentId = uuidv7();
    const baseSlug = asset.slug ?? generateComponentSlug(asset.name, asset.externalId);
    componentSlug = await ensureUniqueComponentSlug(trx, baseSlug);
    await trx
      .insertInto("components")
      .values({
        id: componentId,
        name: asset.name,
        slug: componentSlug,
        category: asset.category,
        provider: asset.provider,
        resourceType: asset.resourceType,
        lifecycle: "ACTIVE",
        externalId: asset.externalId,
        details: resolvedDetails,
        lastSeenAt: now,
        lastSeenInRunId: runId,
        createdBy: triggeredBy,
        updatedBy: triggeredBy,
        createdAt: now,
        updatedAt: now,
      })
      .execute();
    created = true;

    await writeEntityChange(
      {
        entityType: "component",
        entityId: componentId,
        action: "discovered",
        changes: {
          name: asset.name,
          category: asset.category,
          provider: asset.provider,
          resourceType: asset.resourceType,
          externalId: asset.externalId,
        },
        importRunId: runId,
        actor,
      },
      trx,
    );
  }

  // Source membership upsert (ADR-119 #4): adopting runs stamp the durable
  // Source→Component membership; legacy runs (sourceId null) skip it.
  if (sourceId) {
    await upsertComponentMembership(trx, sourceId, componentId, runId, now, asset.sourceDetails ?? null);
  }

  const yieldedInstanceIds = new Set<string>();
  // Instance id → yielded instance, for per-instance sourceDetails on the
  // membership upsert below.
  const yieldedInstanceAssets = new Map<string, DiscoveredAsset["instances"][number]>();

  // Spec 058: after a managed URL Check's first observation its outcomes
  // are authoritative for the ComponentInstance status — later importer
  // status values must not overwrite it. One batch read, no per-row
  // fan-out (FR-015/T037).
  const checkObservedInstanceIds = new Set(
    (
      await trx
        .selectFrom("url_checks")
        .innerJoin(
          "url_check_observations",
          "url_check_observations.urlCheckId",
          "url_checks.id",
        )
        .innerJoin(
          "component_instances",
          "component_instances.id",
          "url_checks.componentInstanceId",
        )
        .select("url_checks.componentInstanceId")
        .where("component_instances.componentId", "=", componentId)
        .where("url_checks.managedKey", "is not", null)
        .groupBy("url_checks.componentInstanceId")
        .execute()
    ).map((r) => r.componentInstanceId),
  );

  for (const instance of asset.instances) {
    const baseInstanceSlug = generateInstanceSlug(componentSlug, instance.environment, instance.externalId);
    const instanceSlug = await ensureUniqueInstanceSlug(trx, baseInstanceSlug, componentId);

    let existingInstance = await trx
      .selectFrom("component_instances")
      .selectAll()
      .where("componentId", "=", componentId)
      .where("externalId", "=", instance.externalId)
      .executeTakeFirst();

    // Canonical-URL adoption (ADR-120): pre-migration instances stored a
    // raw URL spelling; canonical emits miss. Match by canonicalized
    // stored id within this component and rekey to the canonical form.
    if (!existingInstance && isUrlLike(instance.externalId)) {
      const siblings = await trx
        .selectFrom("component_instances")
        .selectAll()
        .where("componentId", "=", componentId)
        .execute();
      existingInstance = siblings.find((s) =>
        matchesCanonicalForm(s.externalId, instance.externalId),
      );
      if (existingInstance) {
        await trx
          .updateTable("component_instances")
          .set({ externalId: instance.externalId, updatedAt: now })
          .where("id", "=", existingInstance.id)
          .execute();
        await writeEntityChange(
          {
            entityType: "component_instance",
            entityId: existingInstance.id,
            action: "update",
            changes: {
              externalId: instance.externalId,
              previousExternalId: existingInstance.externalId,
              reason: "adopt-on-report",
            },
            importRunId: runId,
            actor,
          },
          trx,
        );
      }
    }

    // A managed check with observations owns the status — the importer's
    // one-shot result is ignored for monitored instances (spec 058).
    const checkOwnsStatus =
      existingInstance !== undefined &&
      checkObservedInstanceIds.has(existingInstance.id);
    const effectiveStatus = checkOwnsStatus
      ? existingInstance!.status
      : (instance.status ?? "RUNNING");

    const instanceValues = {
      environment: instance.environment,
      url: instance.url ?? null,
      region: instance.region ?? null,
      status: effectiveStatus,
      version: instance.version ?? null,
      deployedAt: instance.deployedAt ?? null,
      rawConfig: instance.rawConfig ?? null,
      slug: instanceSlug,
      lastSeenAt: now,
      lastSeenInRunId: runId,
      updatedAt: now,
    };

    if (existingInstance) {
      yieldedInstanceIds.add(existingInstance.id);
      yieldedInstanceAssets.set(existingInstance.id, instance);
      const statusChanged = existingInstance.status !== effectiveStatus;
      await trx
        .updateTable("component_instances")
        .set(instanceValues)
        .where("id", "=", existingInstance.id)
        .execute();

      if (statusChanged) {
        await writeEntityChange(
          {
            entityType: "component_instance",
            entityId: existingInstance.id,
            action: "status_change",
            changes: {
              previousStatus: existingInstance.status,
              status: effectiveStatus,
              environment: instance.environment,
            },
            importRunId: runId,
            actor,
          },
          trx,
        );
      }
    } else {
      const instanceId = uuidv7();
      yieldedInstanceIds.add(instanceId);
      yieldedInstanceAssets.set(instanceId, instance);
      await trx
        .insertInto("component_instances")
        .values({
          id: instanceId,
          componentId,
          externalId: instance.externalId,
          ...instanceValues,
          createdBy: triggeredBy,
          createdAt: now,
        })
        .execute();

      await writeEntityChange(
        {
          entityType: "component_instance",
          entityId: instanceId,
          action: "discovered",
          changes: {
            environment: instance.environment,
            status: effectiveStatus,
            componentId,
          },
          importRunId: runId,
          actor,
        },
        trx,
      );
    }
  }

  // Managed URL Check sync (spec 058): the ImporterConfig scope is
  // canonical — one check per configured instance, materialized in the
  // same per-asset transaction. Conflicts are run errors, never
  // last-writer-wins.
  if (sourceId && managedChecks) {
    for (const [instanceId, yielded] of yieldedInstanceAssets) {
      const entry = managedChecks.get(
        `${asset.externalId}::${yielded.externalId}`,
      );
      if (!entry) continue;
      const result = await syncManagedCheck(trx, {
        sourceId,
        componentId,
        componentInstanceId: instanceId,
        instanceUrl: yielded.url ?? entry.instanceUrl ?? "",
        def: entry.def,
        runId,
        actor,
      });
      if (result.conflict) {
        await trx
          .insertInto("import_run_errors")
          .values({
            id: uuidv7(),
            runId,
            assetExternalId: asset.externalId,
            errorType: "CONFLICT",
            errorMessage: result.conflict,
            createdAt: now,
          })
          .execute();
      }
    }
  }

  // BOM ingest (spec 073 / ADR-057 A1 + ADR-131). Presence drives the
  // write: `bomEntries` present — including `[]` — means collection
  // finished and the reported scope replaces on run completion; absent
  // means not attempted and the scope is not recorded, preserving the
  // Source's prior set. Upserts ride the per-asset transaction so a
  // mid-run failure can never stage a half-written tree.
  const packages = { created: 0, updated: 0, unchanged: 0 };
  const bomScopes: BomScope[] = [];
  if (asset.bomEntries !== undefined) {
    const res = await processBomEntries(trx, {
      componentId,
      componentInstanceId: null,
      sourceId,
      runId,
      entries: asset.bomEntries,
    });
    packages.created += res.created;
    packages.updated += res.updated;
    packages.unchanged += res.unchanged;
    bomScopes.push({ componentId, componentInstanceId: null });
  }
  for (const [instanceId, yielded] of yieldedInstanceAssets) {
    if (yielded.bomEntries === undefined) continue;
    const res = await processBomEntries(trx, {
      componentId,
      componentInstanceId: instanceId,
      sourceId,
      runId,
      entries: yielded.bomEntries,
    });
    packages.created += res.created;
    packages.updated += res.updated;
    packages.unchanged += res.unchanged;
    bomScopes.push({ componentId, componentInstanceId: instanceId });
  }

  // Phase 1 reconciliation.
  let instancesOrphaned: number;
  if (sourceId) {
    // Source-scoped (ADR-036 A1): deactivate this Source's instance
    // memberships it did not refresh on this component, then recompute
    // GONE over the effective-active union (active membership on a
    // non-RETIRED source). Manually-created instances carry no
    // memberships and are never touched.
    for (const instanceId of yieldedInstanceIds) {
      await upsertInstanceMembership(trx, sourceId, instanceId, runId, now, yieldedInstanceAssets.get(instanceId)?.sourceDetails ?? null);
    }

    const staleMemberships = await trx
      .updateTable("source_instance_memberships")
      .set({ active: false, updatedAt: now })
      .where("sourceId", "=", sourceId)
      .where("active", "=", true)
      .where("lastSeenInRunId", "!=", runId)
      .where(
        "componentInstanceId",
        "in",
        trx
          .selectFrom("component_instances")
          .select("id")
          .where("componentId", "=", componentId),
      )
      .returning("componentInstanceId")
      .execute();

    instancesOrphaned = await markOrphanedInstancesGone(
      trx,
      staleMemberships.map((m) => m.componentInstanceId),
      now,
    );
    // Managed checks die with their GONE instance (spec 058 FR-019).
    await cleanupManagedChecksForGoneInstances(
      trx,
      staleMemberships.map((m) => m.componentInstanceId),
    );
  } else {
    // Legacy path (non-adopting importers — byte-identical behavior):
    // orphan instances for this component not seen this run.
    const orphanResult = await trx
      .updateTable("component_instances")
      .set({ status: "GONE", updatedAt: now })
      .where("componentId", "=", componentId)
      .where("lastSeenInRunId", "!=", runId)
      .executeTakeFirst();
    instancesOrphaned = Number(orphanResult.numUpdatedRows ?? 0);
  }

  const topologyDeclarations = [...yieldedInstanceAssets]
    .filter(([, yielded]) => yielded.observedTopology !== undefined)
    .map(([subjectInstanceId, yielded]) => ({
      subjectInstanceId,
      entries: yielded.observedTopology ?? [],
    }));

  return {
    componentId,
    created,
    instancesOrphaned,
    packages,
    bomScopes,
    topologyDeclarations,
  };
}

/** Upsert the durable Source→Component membership for an adopting run.
 *  `details` carries the asset's per-source facts (ADR-120, spec 045
 *  FR-005) — refreshed on every report, null when the asset supplies
 *  none. */
async function upsertComponentMembership(
  trx: Kysely<DB>,
  sourceId: string,
  componentId: string,
  runId: string,
  now: string,
  details: Record<string, unknown> | null = null,
): Promise<void> {
  await trx
    .insertInto("source_component_memberships")
    .values({
      id: uuidv7(),
      sourceId,
      componentId,
      active: true,
      details,
      firstSeenInRunId: runId,
      lastSeenInRunId: runId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflict((oc) =>
      oc.columns(["sourceId", "componentId"]).doUpdateSet({
        active: true,
        details,
        lastSeenInRunId: runId,
        updatedAt: now,
      }),
    )
    .execute();
}

/** Upsert the durable Source→ComponentInstance membership. */
async function upsertInstanceMembership(
  trx: Kysely<DB>,
  sourceId: string,
  componentInstanceId: string,
  runId: string,
  now: string,
  details: Record<string, unknown> | null = null,
): Promise<void> {
  await trx
    .insertInto("source_instance_memberships")
    .values({
      id: uuidv7(),
      sourceId,
      componentInstanceId,
      active: true,
      details,
      firstSeenInRunId: runId,
      lastSeenInRunId: runId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflict((oc) =>
      oc.columns(["sourceId", "componentInstanceId"]).doUpdateSet({
        active: true,
        details,
        lastSeenInRunId: runId,
        updatedAt: now,
      }),
    )
    .execute();
}


export async function reconcileRetiredComponents(
  runId: string,
  importerName: string,
  configId: string,
  yieldedComponentIds: Set<string>,
  sourceId: string | null = null,
): Promise<{ componentsRetired: number; instancesOrphaned: number }> {
  const now = new Date().toISOString();
  const actor = runActor(importerName);

  // Source-scoped reconciliation (ADR-036 A1, spec 044): the reporting
  // Source's durable memberships are the reconciliation unit. Runs still
  // carry LEGACY_UNATTRIBUTED provenance (sourceId null) keep the
  // config-scoped path byte-identical.
  if (sourceId) {
    return db.transaction().execute(async (trx) => {
      // Deactivate this Source's memberships it did not refresh this run —
      // including an empty inventory, which deactivates all of them.
      const staleComponentMemberships = await trx
        .updateTable("source_component_memberships")
        .set({ active: false, updatedAt: now })
        .where("sourceId", "=", sourceId)
        .where("active", "=", true)
        .where("lastSeenInRunId", "!=", runId)
        .returning("componentId")
        .execute();

      const staleInstanceMemberships = await trx
        .updateTable("source_instance_memberships")
        .set({ active: false, updatedAt: now })
        .where("sourceId", "=", sourceId)
        .where("active", "=", true)
        .where("lastSeenInRunId", "!=", runId)
        .returning("componentInstanceId")
        .execute();

      // Managed-check memberships reconcile independently: a scope edit that
      // only changes a checkKey leaves component/instance memberships intact
      // but deactivates the old check — it must not early-return first
      // (spec 058 FR-019, contracts/managed-url-check-sync).
      await reconcileSourceCheckMemberships(trx, sourceId, runId);
      if (staleComponentMemberships.length === 0 && staleInstanceMemberships.length === 0) {
        return { componentsRetired: 0, instancesOrphaned: 0 };
      }

      // GONE applies only when no effective-active membership remains.
      const orphaned = await markOrphanedInstancesGone(
        trx,
        staleInstanceMemberships.map((m) => m.componentInstanceId),
        now,
      );
      const goneInstanceIds = staleInstanceMemberships.map(
        (m) => m.componentInstanceId,
      );
      await cleanupManagedChecksForGoneInstances(trx, goneInstanceIds);
      if (orphaned > 0) {
        await trx
          .updateTable("import_runs")
          .set((eb) => ({ instancesOrphaned: eb("instancesOrphaned", "+", orphaned) }))
          .where("id", "=", runId)
          .execute();
      }

      // RETIRED applies only when no effective-active membership remains —
      // entities nobody ever reported have no memberships and are never
      // reconciled by a source run.
      let retired = 0;
      for (const stale of staleComponentMemberships) {
        const stillReported = await hasEffectiveActiveComponentMembership(
          trx,
          stale.componentId,
        );
        if (stillReported) continue;

        const updated = await trx
          .updateTable("components")
          .set({ lifecycle: "RETIRED", updatedAt: now })
          .where("id", "=", stale.componentId)
          .where("lifecycle", "=", "ACTIVE")
          .returning(["id", "name", "slug"])
          .executeTakeFirst();
        if (!updated) continue;
        retired++;

        const goneInstanceIds = await trx
          .updateTable("component_instances")
          .set({ status: "GONE", updatedAt: now })
          .where("componentId", "=", updated.id)
          .where("status", "!=", "GONE")
          .returning("id")
          .execute();
        await cleanupManagedChecksForGoneInstances(
          trx,
          goneInstanceIds.map((i) => i.id),
        );

        await writeEntityChange(
          {
            entityType: "component",
            entityId: updated.id,
            action: "retired",
            changes: { lifecycle: "RETIRED", name: updated.name, slug: updated.slug },
            importRunId: runId,
            actor,
          },
          trx,
        );
      }

      return { componentsRetired: retired, instancesOrphaned: orphaned };
    });
  }

  // Legacy path — unchanged for non-adopting importers (FR-013).
  if (yieldedComponentIds.size === 0) {
    return { componentsRetired: 0, instancesOrphaned: 0 };
  }

  return db.transaction().execute(async (trx) => {
    const toRetire = await trx
      .selectFrom("components")
      .select(["id", "name", "slug"])
      .where("lifecycle", "=", "ACTIVE")
      .where(
        "lastSeenInRunId",
        "in",
        (eb) => eb.selectFrom("import_runs").select("id").where("configId", "=", configId),
      )
      .where("id", "not in", Array.from(yieldedComponentIds))
      .execute();

    if (toRetire.length === 0) {
      return { componentsRetired: 0, instancesOrphaned: 0 };
    }

    const ids = toRetire.map((c) => c.id);
    await trx
      .updateTable("components")
      .set({ lifecycle: "RETIRED", updatedAt: now })
      .where("id", "in", ids)
      .execute();

    await trx
      .updateTable("component_instances")
      .set({ status: "GONE", updatedAt: now })
      .where("status", "!=", "GONE")
      .where("componentId", "in", ids)
      .execute();

    for (const component of toRetire) {
      await writeEntityChange(
        {
          entityType: "component",
          entityId: component.id,
          action: "retired",
          changes: { lifecycle: "RETIRED", name: component.name, slug: component.slug },
          importRunId: runId,
          actor,
        },
        trx,
      );
    }

    return { componentsRetired: toRetire.length, instancesOrphaned: 0 };
  });
}

async function worker(runId: string): Promise<void> {
  const controller = new AbortController();
  runningControllers.set(runId, controller);

  let terminalStatus: "COMPLETED" | "FAILED" | "CANCELLED" = "FAILED";
  let importerName: string | undefined;
  let startTime = Date.now();

  try {
    const run = await db
      .selectFrom("import_runs")
      .selectAll()
      .where("id", "=", runId)
      .executeTakeFirst();

    if (!run) {
      return;
    }

    if (run.status !== "PENDING") {
      return;
    }

    if (run.cancelRequestedAt) {
      terminalStatus = "CANCELLED";
      await updateRun(runId, {
        status: terminalStatus,
        completedAt: new Date().toISOString(),
        currentPhase: "Cancelled before start",
      });
      return;
    }

    const config = await db
      .selectFrom("importer_configs")
      .selectAll()
      .where("id", "=", run.configId)
      .executeTakeFirst();

    if (!config) {
      throw Object.assign(new Error("Importer config not found"), {
        code: "CONFIG_NOT_FOUND",
      });
    }

    importerName = config.importerName;
    if (!importerName) {
      throw Object.assign(new Error("Importer name missing from config"), {
        code: "CONFIG_NOT_FOUND",
      });
    }
    startTime = Date.now();

    const now = new Date().toISOString();
    await updateRun(runId, {
      status: "RUNNING",
      startedAt: now,
      currentPhase: "Initializing",
    });

    // Resolve the config's secrets: stored credentials (junction-linked)
    // merged with any legacy env/file refs (deprecation window). Collisions,
    // revoked/missing credentials, and uncovered required keys fail fast —
    // before the importer starts (spec 013 FR-007/008/009/010).
    const runLogger = createRunLogger(runId);
    const junctionRows = await db
      .selectFrom("importer_config_credentials")
      .select("credentialId")
      .where("configId", "=", config.id)
      .execute();
    const keyring = await loadKeyring();
    const resolution = await resolveImportSecrets(
      { secretRefs: config.secretRefs, credentialIds: junctionRows.map((r) => r.credentialId) },
      {
        keyring,
        loadCredential: async (credentialId): Promise<CredentialRecord | null> => {
          const row = await db
            .selectFrom("credentials")
            .select(["id", "label", "status", "kind", "encryptedPayload", "keyVersion", "expiresAt"])
            .where("id", "=", credentialId)
            .executeTakeFirst();
          return row ?? null;
        },
      },
    );

    const manifest = await getManifest(config.importerName);
    assertRequiredSecrets(resolution.secrets, manifest.secrets ?? [], resolution.credentialLabels);

    const secrets = resolution.secrets;
    if (resolution.credentialIds.length > 0) {
      await updateRun(runId, {
        credentialIds: JSON.stringify(resolution.credentialIds) as unknown as string[],
      });
      await db
        .updateTable("credentials")
        .set({ lastUsedAt: new Date().toISOString() })
        .where("id", "in", resolution.credentialIds)
        .execute();
    }
    for (const warning of resolution.warnings) {
      runLogger.warn(warning);
    }
    if (resolution.legacyRefsUsed) {
      runLogger.warn("Importer config uses deprecated env/file secret refs — migrate to stored credentials");
    }

    const importer = await getImporter(config.importerName);
    let resolvedTarget: unknown;
    const targetRefKey = manifest.targetRefKey;
    if (targetRefKey && !config.agentId) {
      const targetId = (config.scope as Record<string, unknown> | null)?.[targetRefKey];
      // Spec 104: an optional reference (OpenShift) is an alternative to a
      // config-carried connection — absent means "no target", not an error.
      const skip = isOptionalTargetRefAbsent(manifest, targetId);
      if (!skip) {
        if (typeof targetId !== "string" || !targetId) {
          throw Object.assign(new Error(`scope key "${targetRefKey}" must carry a targetId`), { code: "TARGET_RESOLUTION_FAILED" });
        }
        resolvedTarget = (await resolveHubTargetProfile(manifestTargetKind(manifest), targetId)).profile;
      }
    }

    const reportPhase = async (name: string) => {
      if (controller.signal.aborted) return;
      try {
        await updateRun(runId, { currentPhase: name });
      } catch (err) {
        runLogger.warn("phase write raced run finalization — discarded", { err });
      }
    };

    let reportedSourceId: string | null = null;
    // Canonical identity as registered — drives adopt-on-report legacy
    // matching in processAsset (ADR-120).
    let reportedSourceIdentity: string | null = null;
    // Stored so an importer that forgets to await its report still has the
    // registration complete before the ordering check (unawaited-report race).
    let sourceReportPromise: Promise<void> | null = null;

    const context = {
      runId,
      logger: runLogger,
      signal: controller.signal,
      reportPhase,
      tracer: NOOP_TRACER,
      reportSourceIdentity: (identity: { externalIdentity: string; label?: string }) => {
        // Non-adopting manifests stay on the legacy config-scoped path
        // (FR-013) — a stray report must not flip the run's reconciliation.
        if (!manifest.reportsSourceIdentity) {
          runLogger.warn("source identity report from a non-adopting importer — ignoring");
          return;
        }
        if (reportedSourceId || sourceReportPromise) {
          runLogger.warn("source identity already reported for this run — ignoring subsequent report");
          return sourceReportPromise ?? undefined;
        }
        sourceReportPromise = (async () => {
          reportedSourceId = await recordRunSourceIdentity(
            importerName!,
            identity,
            runId,
            config.id,
            runActor(importerName!),
          );
          reportedSourceIdentity = canonicalizeSourceIdentity(identity.externalIdentity);
        })();
        // Keep the rejection observable if the run aborts before the
        // ordering checks get a chance to await it.
        sourceReportPromise.catch((err) =>
          runLogger.warn(`source identity registration failed: ${err}`),
        );
        return sourceReportPromise;
      },
      resolveTarget: (targetId: string): unknown => {
        const expected = (config.scope as Record<string, unknown>)[targetRefKey ?? "targetId"];
        if (!resolvedTarget || targetId !== expected) throw new Error(`resolveTarget: no resolved profile for target "${targetId}"`);
        return resolvedTarget;
      },
    };

    // Spec 073: sbom-file's componentSlug resolves to the component's
    // dedup triple at dispatch — failure aborts before the importer runs.
    const runScope = await resolveSbomFileScope(
      config.importerName,
      config.scope as Record<string, unknown>,
    );

    // Spec 058: managed check definitions live in the validated config
    // scope — extracted once and synchronized inside each per-asset
    // transaction. Non-collection scopes yield null (other importers).
    const managedCheckDefs = managedCheckDefsFromScope(config.scope);
    const yieldedComponentIds = new Set<string>();
    let assetsProcessed = 0;
    let assetsCreated = 0;
    let assetsUpdated = 0;
    let instancesOrphaned = 0;
    let componentsRetired = 0;
    // Spec 073 package counters + the scopes whose `bomEntries` field was
    // present this run — only those scopes diff-replace at completion.
    const packages = { created: 0, updated: 0, unchanged: 0, removed: 0 };
    const bomScopes = new Map<string, BomScope>();

    // ADR-133 (spec 076): declared edges are collected only when the
    // manifest names a config-scope key and this config set it true —
    // server-side opt-in. The externalId→componentId map scopes target
    // resolution to this run's yield.
    const declaredEdgesEnabled = isDeclaredEdgesEnabled(
      manifest,
      config.scope as Record<string, unknown> | null,
    );
    const declaredEdges: DeclaredEdge[] = [];
    const externalIdToComponentId = new Map<string, string>();
    const topologyDeclarations: {
      subjectInstanceId: string;
      entries: DiscoveredObservedTopology[];
    }[] = [];
    const observedTopologyWritesEnabled =
      (config.scope as Record<string, unknown> | null)?.importObservedTopology === true;
    // `relationships` field presence is the run's edge-completeness signal
    // (mirroring bomEntries, ADR-057 A1): a run where no asset carried the
    // field — a degraded yield, a no-graph collection — is NOT
    // authoritative and must not retire the Source's prior importer edges.
    let sawEdgeDeclaration = false;

    for await (const asset of importer.run(runScope, secrets, context)) {
      if (controller.signal.aborted) {
        throw Object.assign(new Error("AbortError"), { name: "AbortError" });
      }

      // Adopting importers must report source identity before the first
      // yield (ADR-056 A1/A2) — an asset arriving first is a contract
      // violation, not a partial import. Await an in-flight report so an
      // importer that forgot `await` isn't falsely flagged.
      if (sourceReportPromise) await sourceReportPromise;
      if (manifest.reportsSourceIdentity && !reportedSourceId) {
        throw Object.assign(
          new Error("Importer yielded an asset before reporting its source identity"),
          { code: "CONTRACT_VIOLATION" },
        );
      }

      const validation = validateDiscoveredAssetDetailed(asset);
      if (!validation.valid) {
        await insertRunError(runId, asset.externalId, "VALIDATION_FAILED", validation.errors?.join("; ") ?? "Validation failed");
        metrics.importRunErrorsTotal.inc({ importer: importerName, errorType: "VALIDATION_FAILED" });
        assetsProcessed++;
        await updateRun(runId, { assetsProcessed });
        continue;
      }

      const result = await traceDbQuery("processAsset", () =>
        db.transaction().execute(async (trx) => processAsset(trx, runId, importerName!, asset, run.triggeredBy, { sourceId: reportedSourceId, sourceIdentity: reportedSourceIdentity, configId: run.configId }, managedCheckDefs)),
      );

      if (result.skipped) {
        // Report-only asset with nothing to record (spec 100): counted as
        // processed, never as yielded, created or updated.
        assetsProcessed++;
        await updateRun(runId, { assetsProcessed });
        continue;
      }

      yieldedComponentIds.add(result.componentId);
      externalIdToComponentId.set(asset.externalId, result.componentId);
      if (declaredEdgesEnabled) {
        if (asset.relationships !== undefined) sawEdgeDeclaration = true;
        declaredEdges.push(
          ...collectDeclaredEdges(asset, result.componentId),
        );
      }
      assetsProcessed++;
      assetsCreated += result.created ? 1 : 0;
      assetsUpdated += result.created ? 0 : 1;
      instancesOrphaned += result.instancesOrphaned;
      packages.created += result.packages.created;
      packages.updated += result.packages.updated;
      packages.unchanged += result.packages.unchanged;
      for (const scope of result.bomScopes) {
        bomScopes.set(`${scope.componentId}|${scope.componentInstanceId ?? ""}`, scope);
      }
      topologyDeclarations.push(...result.topologyDeclarations);

      metrics.importRunAssetsYieldedTotal.inc({ importer: importerName });

      await updateRun(runId, {
        assetsProcessed,
        assetsCreated,
        assetsUpdated,
        instancesOrphaned,
      });
    }

    const cancelCheck = await db
      .selectFrom("import_runs")
      .select("cancelRequestedAt")
      .where("id", "=", runId)
      .executeTakeFirst();

    if (controller.signal.aborted || cancelCheck?.cancelRequestedAt) {
      terminalStatus = "CANCELLED";
      await updateRun(runId, {
        status: terminalStatus,
        completedAt: new Date().toISOString(),
        currentPhase: "Cancelled",
      });
      return;
    }

    // An adopting importer that finished without ever reporting identity
    // fails the run — "reachable but empty" must still register the Source.
    if (sourceReportPromise) await sourceReportPromise;
    if (manifest.reportsSourceIdentity && !reportedSourceId) {
      throw Object.assign(
        new Error("Importer completed without reporting its source identity"),
        { code: "CONTRACT_VIOLATION" },
      );
    }

    const now2 = new Date().toISOString();
    const rec = await reconcileRetiredComponents(runId, importerName!, config.id, yieldedComponentIds, reportedSourceId);
    componentsRetired = rec.componentsRetired;
    instancesOrphaned += rec.instancesOrphaned;

    // ADR-129: refresh source-scoped auto groups before the run reports
    // COMPLETED and before suggestions, so group coverage can suppress stale
    // component-pair suggestions. Self-isolating — never fails the run.
    // Runs on every completed import run (FR-002); the pass itself skips
    // when no capable source exists.
    await runAutoGroupPass({
      actor: runActor(importerName!),
      runId,
      trigger: "hub-run",
    });

    // ADR-131: source-scoped diff-replace runs only here — on the completed
    // path, before the terminal write — so FAILED/CANCELLED/INTERRUPTED runs
    // never delete. Only scopes whose `bomEntries` field was present this
    // run participate; unreported scopes preserve the Source's prior set.
    if (bomScopes.size > 0) {
      packages.removed = await db.transaction().execute((trx) =>
        deleteAbsentBomEntries(trx, [...bomScopes.values()], reportedSourceId, runId),
      );
    }

    terminalStatus = "COMPLETED";
    await updateRun(runId, {
      status: terminalStatus,
      completedAt: now2,
      currentPhase: "Completed",
      assetsProcessed,
      assetsCreated,
      assetsUpdated,
      instancesOrphaned,
      componentsRetired,
      packagesCreated: packages.created,
      packagesUpdated: packages.updated,
      packagesUnchanged: packages.unchanged,
      packagesRemoved: packages.removed,
    });

    // ADR-136: observed topology writes and retirements occur only on the
    // completed path. Disappearance deletion applies even when writes are
    // disabled; insert/refresh/replacement requires the run's opt-in key.
    try {
      const topologyReport = await runObservedTopologyPass({
        declarations: topologyDeclarations,
        externalIdToComponentId,
        sourceId: reportedSourceId,
        runId,
        writesEnabled: observedTopologyWritesEnabled,
      });
      if (topologyReport) {
        appLogger.info(
          { runId, ...topologyReport },
          "observed topology claims applied after import run",
        );
      }
    } catch (err) {
      appLogger.warn({ runId, err }, "observed topology pass failed after import run");
    }

    // ADR-113: stage edge suggestions for the components this run touched.
    // Failure-isolated — a suggestion bug must never flip a completed run.
    const suggestionReport = await runSuggestionPass(
      { componentIds: [...yieldedComponentIds] },
      { runId },
    );
    if (suggestionReport) {
      appLogger.info(
        { runId, ...suggestionReport },
        "edge suggestions staged after import run",
      );
    }

    // ADR-132: resolve BOM entries to catalog components and stage
    // dependency suggestions. Failure-isolated like the edge pass.
    const bomMatchReport = await runBomMatchPass(
      { componentIds: [...yieldedComponentIds] },
      { runId },
    );
    if (bomMatchReport) {
      appLogger.info(
        { runId, ...bomMatchReport },
        "BOM matches staged after import run",
      );
    }

    // ADR-133: apply importer-declared edges — same-run resolution,
    // suppression veto, source-scoped retire. Runs when at least one
    // yielded asset declared `relationships` (present, including []):
    // authoritative-empty still retires, while a run whose assets never
    // carried the field — degraded or no-graph — is not authoritative
    // and preserves prior edges (spec 077 FR-007). Failure-isolated.
    if (declaredEdgesEnabled && sawEdgeDeclaration) {
      const edgeReport = await runImporterEdgePass({
        edges: declaredEdges,
        externalIdToComponentId,
        sourceId: reportedSourceId,
        runId,
        actor: runActor(importerName!),
      });
      if (edgeReport) {
        appLogger.info(
          { runId, ...edgeReport },
          "importer-declared edges applied after import run",
        );
      }
    }
  } catch (err) {
    if (isAbortError(err)) {
      terminalStatus = "CANCELLED";
      await updateRun(runId, {
        status: terminalStatus,
        completedAt: new Date().toISOString(),
        currentPhase: "Cancelled",
      });
      return;
    }

    const error = err instanceof Error ? err : new Error(String(err));
    const debug = process.env.DEBUG_ERROR_DETAILS === "true";
    terminalStatus = "FAILED";
    const errorType = (error as { code?: string }).code ?? "RUNTIME_ERROR";
    await updateRun(runId, {
      status: terminalStatus,
      completedAt: new Date().toISOString(),
      currentPhase: "Failed",
      errorMessage: error.message,
      errorType,
      errorStack: debug ? error.stack ?? null : null,
    });

    if (importerName) {
      metrics.importRunErrorsTotal.inc({
        importer: importerName,
        errorType: safeErrorType(errorType),
      });
    }
  } finally {
    runningControllers.delete(runId);

    if (importerName) {
      const durationSeconds = (Date.now() - startTime) / 1000;
      metrics.importRunDurationSeconds.observe({ importer: importerName }, durationSeconds);
      metrics.importRunsTotal.inc({ importer: importerName, status: terminalStatus });
    }
  }
}

export async function startRun(
  configId: string,
  triggeredBy: string | null,
): Promise<{ runId: string }> {
  const runId = uuidv7();
  const now = new Date().toISOString();

  const config = await db
    .selectFrom("importer_configs")
    .select(["id", "agentId", "importerName", "scope"])
    .where("id", "=", configId)
    .executeTakeFirst();
  const agentId = config?.agentId ?? null;

  await db
    .transaction()
    .execute(async (trx) => {
      const existing = await trx
        .selectFrom("import_runs")
        .select("id")
        .where("configId", "=", configId)
        .where("status", "in", ["PENDING", "RUNNING"])
        .forUpdate()
        .executeTakeFirst();

      if (existing) {
        throw Object.assign(new Error("An import run is already in progress for this config"), {
          statusCode: 409,
          code: "RUN_IN_PROGRESS",
        });
      }

      await trx
        .insertInto("import_runs")
        .values({
          id: runId,
          configId,
          agentId,
          status: "PENDING",
          triggeredBy,
          assetsProcessed: 0,
          assetsCreated: 0,
          assetsUpdated: 0,
          instancesOrphaned: 0,
          componentsRetired: 0,
          createdAt: now,
        })
        .execute();
    });

  // Agent-bound configs dispatch over the agent stream; everything else
  // keeps the in-process worker path unchanged. Fail closed when the
  // dispatcher isn't wired — a bound run must never execute in-process
  // (AGENT_MANAGED refs can't resolve hub-side).
  // Dispatch-time requiresAgent gate (ADR-121, FR-003): a config that
  // drifted to agentId-less (e.g. bound before the flag landed) fails
  // fast here instead of dying in the worker on resolveTarget refs.
  if (!agentId && config) {
    const manifest = await getManifest(config.importerName);
    if (manifest?.requiresAgent) {
      await updateRun(runId, {
        status: "FAILED",
        completedAt: new Date().toISOString(),
        currentPhase: "Failed",
        errorType: "AGENT_INCOMPATIBLE",
        errorMessage: `Importer "${config.importerName}" requires an Import Agent`,
      });
      throw Object.assign(
        new Error(`Importer "${config.importerName}" requires an Import Agent`),
        { statusCode: 400, code: "AGENT_INCOMPATIBLE" },
      );
    }
  }

  // Dispatch-time target gate (spec 063; generalised by spec 104): a manifest
  // declaring `targetRefKey` must resolve an enabled Hub target before the
  // run starts. An optional reference that is absent skips the gate.
  const gateManifest = !agentId && config ? await getManifest(config.importerName) : null;
  const gateKey = gateManifest?.targetRefKey;
  const gateTargetId = gateKey ? (config?.scope as Record<string, unknown> | null)?.[gateKey] : undefined;
  if (gateManifest && gateKey && !isOptionalTargetRefAbsent(gateManifest, gateTargetId)) {
    const targetId = gateTargetId;
    const gateKind = manifestTargetKind(gateManifest);
    const kindLabel = HUB_TARGET_KIND_LABEL[gateKind];
    try {
      if (typeof targetId !== "string") throw Object.assign(new Error(`${kindLabel} targetId is required`), { code: "TARGET_RESOLUTION_FAILED" });
      await resolveHubTargetProfile(gateKind, targetId);
    } catch (e) {
      const code = (e as { code?: string }).code ?? "TARGET_RESOLUTION_FAILED";
      await updateRun(runId, { status: "FAILED", completedAt: new Date().toISOString(), currentPhase: "Failed", errorType: code, errorMessage: (e as Error).message });
      throw e;
    }
  }

  if (agentId) {
    if (!remoteDispatcher) {
      // Finalize the committed row — a PENDING orphan would block every
      // future run for the config and can never resolve on its own.
      await updateRun(runId, {
        status: "FAILED",
        completedAt: new Date().toISOString(),
        currentPhase: "Failed",
        errorType: "AGENT_UNAVAILABLE",
        errorMessage: "Remote run dispatcher is not available",
      });
      throw Object.assign(new Error("Remote run dispatcher is not available"), {
        statusCode: 503,
        code: "AGENT_UNAVAILABLE",
      });
    }
    await remoteDispatcher.enqueue(runId);
  } else {
    queue.add(() => worker(runId));
  }

  return { runId };
}

export async function cancelRun(runId: string, reason: "USER_REQUESTED" | "TARGET_DISABLED" = "USER_REQUESTED"): Promise<void> {
  const now = new Date().toISOString();

  await db
    .updateTable("import_runs")
    .set({ cancelRequestedAt: now, cancelReason: reason })
    .where("id", "=", runId)
    .execute();

  const run = await db
    .selectFrom("import_runs")
    .select("agentId")
    .where("id", "=", runId)
    .executeTakeFirst();

  if (run?.agentId && remoteDispatcher) {
    await remoteDispatcher.cancelRemoteRun(runId);
    return;
  }

  const controller = runningControllers.get(runId);
  if (controller) {
    controller.abort();
  }
}

// Run payloads carry the executing agent's display name (spec 027 US5).
// Left join tolerates a deleted agent row — history outlives the agent.
export async function getRun(runId: string) {
  return db
    .selectFrom("import_runs")
    .leftJoin("import_agents", "import_agents.id", "import_runs.agentId")
    .selectAll("import_runs")
    .select("import_agents.name as agentName")
    .where("import_runs.id", "=", runId)
    .executeTakeFirst();
}

// Spec 068 / ADR-130: standardized list contract — page/pageSize/sort/order +
// status filter scoped to the config. `completedAt` is the schema's name for
// the contract's `finishedAt`; the joined agentName and raw run row shape are
// preserved (credentialIds stays as today — ids, never secret material).
export async function listRunsForConfig(
  configId: string,
  query: ListImporterRunsQuery,
): Promise<Paginated<Selectable<ImportRunRow> & { agentName: string | null }>> {
  let q = db
    .selectFrom("import_runs")
    .leftJoin("import_agents", "import_agents.id", "import_runs.agentId")
    .selectAll("import_runs")
    .select("import_agents.name as agentName")
    .where("import_runs.configId", "=", configId);

  if (query.status) {
    q = q.where("import_runs.status", "=", query.status);
  }

  return paginateQuery(
    q,
    { page: query.page, pageSize: query.pageSize },
    {
      orderBy: (qb) =>
        // `assetsProcessed` is the stored counter behind the run history's
        // "Processed" column; `import_runs.id` is the deterministic
        // tie-break (ADR-130).
        qb.orderBy(
          sortTarget(IMPORT_RUN_SORT_COLUMNS, query.sort, IMPORT_RUN_SORT_COLUMNS.createdAt),
          query.order,
        ).orderBy("import_runs.id", query.order),
    },
  );
}

/**
 * Per-day run aggregates for one importer config over a bounded window
 * (spec 031, gap G1). Buckets by UTC day of createdAt via a parameterized
 * sql-template expression — never sql.raw/fragment (ADR-084). Cost is
 * O(days), not O(run rows); the sparse group-by result is zero-filled so
 * every day in the window appears, ascending.
 */
export async function listRunDayAggregates(configIds: string[], days: number) {
  const cutoff = new Date(Date.now() - days * 86400000)
    .toISOString()
    .slice(0, 10);

  const rows =
    configIds.length === 0
      ? []
      : await db
          .selectFrom("import_runs")
          .select((eb) => [
            "configId",
            sql<string>`to_char("createdAt", 'YYYY-MM-DD')`.as("day"),
            eb.fn.countAll<number>().as("runs"),
            eb.fn.sum("assetsCreated").as("created"),
            eb.fn.sum("assetsUpdated").as("updated"),
            eb.fn
              .countAll<number>()
              .filterWhere("status", "=", "FAILED")
              .as("failed"),
          ])
          .where("configId", "in", configIds)
          .where("createdAt", ">=", cutoff)
          .groupBy(["configId", sql`to_char("createdAt", 'YYYY-MM-DD')`])
          .execute();

  const byKey = new Map(rows.map((r) => [`${r.configId}|${r.day}`, r]));
  const start = Date.now() - (days - 1) * 86400000;
  const dayKeys = Array.from({ length: days }, (_, i) =>
    new Date(start + i * 86400000).toISOString().slice(0, 10),
  );
  return new Map(
    configIds.map((configId) => [
      configId,
      dayKeys.map((day) => {
        const r = byKey.get(`${configId}|${day}`);
        return {
          day,
          runs: r ? Number(r.runs) : 0,
          created: r ? Number(r.created ?? 0) : 0,
          updated: r ? Number(r.updated ?? 0) : 0,
          failed: r ? Number(r.failed) : 0,
        };
      }),
    ]),
  );
}

// Spec 068 / ADR-130: run errors paginate with an id tie-break; sort keys
// map to stored `import_run_errors` columns behind the errors table's
// Asset/Type/Message/Time cells (FR-005); `errorType` is the whitelisted
// filter (the contract's code/severity column).
// A non-ADMIN filters and sorts by what they are shown (spec 119 FR-020): the
// replaced type and its fixed reason, never the stored type or message.
const shownErrorType = sql<string>`case when ${sql.ref("import_run_errors.errorType")} in (${sql.join([...RUN_ERROR_TYPES])}) then ${sql.ref("import_run_errors.errorType")} else ${"RUNTIME_ERROR"} end`;
const shownReason = sql<string>`case ${sql.join(
  RUN_ERROR_TYPES.map(
    (type) => sql`when ${sql.ref("import_run_errors.errorType")} = ${type} then ${failureReason(type)}`,
  ),
  sql` `,
)} else ${failureReason("RUNTIME_ERROR")} end`;

export async function listRunErrors(
  runId: string,
  query: ListRunErrorsQuery,
  admin: boolean,
): Promise<Paginated<ImportRunError>> {
  const sortColumns: Record<RunErrorSortKey, OrderTarget> = admin
    ? RUN_ERROR_SORT_COLUMNS
    : { ...RUN_ERROR_SORT_COLUMNS, errorType: shownErrorType, errorMessage: shownReason };

  let q = db
    .selectFrom("import_run_errors")
    .selectAll()
    .where("runId", "=", runId);

  if (query.errorType) {
    q = admin
      ? q.where("errorType", "=", query.errorType)
      : q.where(shownErrorType, "=", query.errorType);
  }

  const { data, pagination } = await paginateQuery(
    q,
    { page: query.page, pageSize: query.pageSize },
    {
      orderBy: (qb) =>
        // Deterministic tie-break (ADR-130).
        qb.orderBy(
          sortTarget(sortColumns, query.sort, sortColumns.createdAt),
          query.order,
        ).orderBy("import_run_errors.id", query.order),
    },
  );
  return { data, pagination };
}
