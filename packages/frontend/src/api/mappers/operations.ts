import type { EntityChange } from "@componode/core";
import type { ImportAgent as ApiImportAgent } from "@componode/core";
import type {
  Credential,
  ImportRun as ApiImportRun,
  ImportRunError,
  ImporterConfig as ApiImporterConfig,
  ImporterSourceListItem,
} from "@/api/types";
import { narrow, narrowOrNull, narrowOrRaw } from "@/api/mappers/catalog";
import type {
  CredentialStatus,
  DisconnectReason,
  Provider,
  RunStatus,
  SourceStatus,
} from "@/ux/lib/domain";
import type {
  AgentSession,
  ImportAgent,
  ImportRun,
  ImporterConfig,
  ImporterSource,
  RunChange,
  RunError,
} from "@/ux/lib/view-types";

const RUN_STATUSES: readonly string[] = [
  "PENDING",
  "RUNNING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
  "INTERRUPTED",
];

const DISCONNECT_REASONS: readonly string[] = [
  "client_close",
  "heartbeat_timeout",
  "revoked",
  "shutdown",
  "superseded",
  "replaced",
];

/** Importer package names → Provider enum used by the design system. */
const IMPORTER_PROVIDERS: Record<string, Provider> = {
  github: "GITHUB",
  aws: "AWS",
  azure: "AZURE",
  "alibaba-cloud": "ALIBABA_CLOUD",
  kubernetes: "KUBERNETES",
  openshift: "OPENSHIFT",
  "web-url": "WEB_URL",
  "api-url": "API_URL",
  "mcp-server": "MCP_SERVER",
  docker: "DOCKER",
};

export function importerProvider(name: string): Provider {
  return IMPORTER_PROVIDERS[name] ?? "OTHER";
}

/** Human label for a stored cron expression; mirrors the form presets. */
export function scheduleLabel(schedule: string | null): string {
  if (!schedule) return "Manual only";
  const labels: Record<string, string> = {
    "0 * * * *": "Every hour",
    "0 */6 * * *": "Every 6 hours",
    "0 2 * * *": "Daily at 02:00",
    "0 2 * * 1": "Weekly on Monday",
  };
  return labels[schedule] ?? `Cron ${schedule}`;
}

/** Seconds between run start and completion; null while running/pending. */
export function runDurationSec(
  startedAt: string | null,
  completedAt: string | null,
): number | null {
  if (!startedAt || !completedAt) return null;
  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 1000) : null;
}

/**
 * ImporterConfig API row → card view. `lastRun` is left to the caller;
 * `freshness` and `history` come with list rows only.
 */
export function mapImporterConfig(
  c: ApiImporterConfig,
  /** `null` = the viewer may not read credentials (no credential line). */
  credentials: Pick<Credential, "id" | "label">[] | null,
  lastRun?: { status: string | null; completedAt: string | null; assetsProcessed: number } | null,
): ImporterConfig {
  const credential = credentials?.find((cr) => c.credentialIds.includes(cr.id));
  return {
    id: c.id,
    importerName: importerProvider(c.importerName),
    label: c.label,
    scope: c.scope,
    schedule: c.schedule,
    scheduleLabel: scheduleLabel(c.schedule),
    enabled: c.enabled,
    credentialLabel: credentials ? (credential?.label ?? "None") : null,
    agentId: c.agentId,
    agent: c.agent ? { id: c.agent.id, name: c.agent.name } : null,
    agentIncompatible: c.agentIncompatible,
    secretRefsDeprecated: c.secretRefsDeprecated,
    lastRun: lastRun?.status
      ? {
          status: narrowOrRaw<RunStatus>(lastRun.status, RUN_STATUSES),
          at: lastRun.completedAt,
          processed: lastRun.assetsProcessed,
          durationSec: 0,
        }
      : null,
    freshness: c.freshness ?? null,
    history: c.runHistory ?? [],
  };
}

export function mapImportRun(r: ApiImportRun, usersById?: Map<string, string>): ImportRun {
  return {
    id: r.id,
    configId: r.configId,
    status: narrowOrRaw<RunStatus>(r.status, RUN_STATUSES),
    triggeredBy: r.triggeredBy ? (usersById?.get(r.triggeredBy) ?? r.triggeredBy) : "system",
    startedAt: r.startedAt,
    completedAt: r.completedAt,
    durationSec: runDurationSec(r.startedAt, r.completedAt),
    assetsProcessed: r.assetsProcessed,
    assetsCreated: r.assetsCreated,
    assetsUpdated: r.assetsUpdated,
    instancesOrphaned: r.instancesOrphaned,
    componentsRetired: r.componentsRetired,
    packagesCreated: r.packagesCreated,
    packagesUnchanged: r.packagesUnchanged,
    packagesUpdated: r.packagesUpdated,
    packagesRemoved: r.packagesRemoved,
    currentPhase: r.currentPhase,
    cancelRequestedAt: r.cancelRequestedAt,
    cancelReason: r.cancelReason ?? null,
    errorMessage: r.errorMessage,
    errorType: r.errorType ?? null,
    agentId: r.agentId,
    agentName: r.agentName,
  };
}

/**
 * Agent row → view. `credentialState` is derived (the API carries the
 * underlying facts: revokedAt / hasCredential / pendingEnrollment).
 * `importerVersions` arrives as {name, version}[] — flattened to a record.
 */
export function mapImportAgent(a: ApiImportAgent): ImportAgent {
  const credentialState = a.revokedAt
    ? "REVOKED"
    : a.hasCredential
      ? "ACTIVE"
      : "PENDING_ENROLLMENT";
  return {
    id: a.id,
    name: a.name,
    status: narrow(a.status, ["CONNECTED", "OFFLINE", "NEVER_CONNECTED"], "OFFLINE"),
    credentialState,
    agentVersion: a.agentVersion,
    protocolVersion: a.protocolVersion,
    importerVersions: Object.fromEntries(
      a.importerVersions.map((v) => [v.name, v.version]),
    ),
    maxConcurrentJobs: a.maxConcurrentJobs,
    allowedImporters: a.allowedImporters,
    boundConfigs: a.boundConfigCount,
    lastSeenAt: a.lastSeenAt,
    enrollmentExpiresAt: a.enrollmentExpiresAt ?? null,
    createdBy: a.createdBy ?? null,
    createdAt: a.createdAt,
    reportedStatus: a.reportedStatus
      ? {
          reportedAt: a.reportedStatus.reportedAt,
          receivedAt: a.reportedStatus.receivedAt,
          uptimeSeconds: a.reportedStatus.uptimeSeconds,
          activeJobs: a.reportedStatus.activeJobs,
          jobs: a.reportedStatus.jobs,
          assetsStreamed: a.reportedStatus.assetsStreamed,
          credentialTests: a.reportedStatus.credentialTests,
          secretResolutionFailures: a.reportedStatus.secretResolutionFailures,
          reconnects: a.reportedStatus.reconnects,
        }
      : null,
    lastHeartbeatAt: a.lastHeartbeatAt,
    lastDisconnectReason: narrowOrNull<DisconnectReason>(
      a.lastDisconnectReason,
      DISCONNECT_REASONS,
    ),
  };
}

export function mapAgentSession(s: {
  id: string;
  agentId: string;
  connectedAt: string;
  disconnectedAt: string | null;
  disconnectReason: string | null;
  remoteAddress: string | null;
  agentVersion: string | null;
}): AgentSession {
  return {
    id: s.id,
    agentId: s.agentId,
    connectedAt: s.connectedAt,
    disconnectedAt: s.disconnectedAt,
    reason: narrowOrNull<DisconnectReason>(s.disconnectReason, DISCONNECT_REASONS),
    remoteAddress: s.remoteAddress ?? "—",
    agentVersion: s.agentVersion ?? "—",
  };
}

const RUN_KIND: Record<string, RunChange["entityKind"]> = {
  component: "component",
  component_instance: "instance",
  digital_product: "product",
};

/** EntityChange → RunChange row. entityName arrives resolved server-side (spec 033). */
export function mapRunChange(c: EntityChange): RunChange {
  return {
    id: c.id,
    runId: c.importRunId ?? "",
    entityKind: RUN_KIND[c.entityType] ?? "component",
    entityName: c.entityName ?? RUN_KIND[c.entityType] ?? "component",
    action: narrow(c.action, ["created", "updated", "orphaned", "retired"], "updated"),
    actor: c.createdByName ?? "importer",
    at: c.createdAt,
  };
}

export function mapRunError(e: ImportRunError): RunError {
  return {
    id: e.id,
    runId: e.runId,
    assetExternalId: e.assetExternalId,
    errorType: e.errorType,
    errorMessage: e.errorMessage,
    at: e.createdAt,
  };
}

export function mapCredentialStatus(status: string | null | undefined): CredentialStatus {
  return narrowOrRaw<CredentialStatus>(status, ["ACTIVE", "REVOKED"]);
}

const ROLES: readonly string[] = ["VIEWER", "EDITOR", "ADMIN"];

/** API User → view. `lastActiveAt` = most recent session sighting (null for never-signed-in). */
export function mapUser(u: {
  id: string;
  username: string;
  role: string;
  displayName: string | null;
  email: string | null;
  isActive: boolean;
  lastActiveAt?: string | null;
  createdAt: string;
}): import("@/ux/lib/view-types").User {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    email: u.email,
    role: narrow(u.role, ROLES, "VIEWER"),
    isActive: u.isActive,
    lastActiveAt: u.lastActiveAt ?? null,
    createdAt: u.createdAt,
  };
}

/**
 * API Session → view. The API lists the caller's own sessions (or a user's,
 * for admins) — `username`/`displayName` come from the page context.
 * device/location are gap G2 placeholders; `current` is not derivable from
 * the API row (noted under G2).
 */
export function mapSession(
  s: {
    id: string;
    device: string | null;
    ip: string | null;
    current: boolean;
    createdAt: string;
    lastSeenAt: string;
    expiresAt: string;
  },
  owner: { username: string; displayName: string },
): import("@/ux/lib/view-types").Session {
  return {
    id: s.id,
    username: owner.username,
    displayName: owner.displayName,
    device: s.device ?? "—",
    location: s.ip ?? "—",
    createdAt: s.createdAt,
    lastSeenAt: s.lastSeenAt,
    expiresAt: s.expiresAt,
    current: s.current,
  };
}

/**
 * Credential → view. `keyHints` are already masked/non-reversible server-side
 * (ADR-107) — mapped verbatim, never raw values. `usedBy` comes from the
 * detail endpoint's dependents; list rows pass 0 until then.
 */
export function mapCredential(
  c: {
    id: string;
    slug: string;
    label: string;
    status: string;
    kind: string;
    keyHints: Record<string, string>;
    expiresAt: string | null;
    lastUsedAt: string | null;
    updatedBy?: string | null;
    usedByCount?: number;
  },
  usedBy?: number,
): import("@/ux/lib/view-types").Credential {
  return {
    id: c.id,
    slug: c.slug,
    label: c.label,
    kind: c.kind === "AGENT_MANAGED" ? "AGENT_MANAGED" : "STORED",
    status: mapCredentialStatus(c.status),
    keyHints: c.keyHints ?? {},
    expiresAt: c.expiresAt,
    lastUsedAt: c.lastUsedAt,
    usedBy: usedBy ?? c.usedByCount ?? 0,
    updatedBy: c.updatedBy ?? "—",
  };
}

const SOURCE_STATUSES: readonly string[] = [
  "ACTIVE",
  "UNMONITORED",
  "RETIRED",
];

/** ImporterSource list/detail row → view (spec 047). Provider is
 *  derived from the importer package name like importer configs. */
export function mapImporterSource(s: ImporterSourceListItem): ImporterSource {
  return {
    id: s.id,
    importerName: s.importerName,
    provider: importerProvider(s.importerName),
    externalIdentity: s.externalIdentity,
    label: s.label ?? null,
    status: narrow<SourceStatus>(s.status, SOURCE_STATUSES, "UNMONITORED"),
    boundConfig: s.boundConfig ?? null,
    lastCompletedRunAt: s.lastCompletedRunAt ?? null,
    freshness: s.freshness ?? null,
    activeComponentMemberships: s.activeComponentMemberships,
    activeInstanceMemberships: s.activeInstanceMemberships,
    firstSeenInRunId: s.firstSeenInRunId ?? null,
    lastSeenInRunId: s.lastSeenInRunId ?? null,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}
