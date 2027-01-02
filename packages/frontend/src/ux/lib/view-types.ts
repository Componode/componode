import type { SourceFreshness } from "@componode/core";
/**
 * View models consumed by the staged UX components. These mirror the v0
 * prototype's fixture shapes (originally `lib/mock-data.ts`) but live
 * independently so `mock-data.ts` can be deleted at cutover while routes
 * keep importing these types. Mappers in `src/api/mappers/` produce them.
 */
import type { DepSource, PaginationMeta } from "@componode/core";
import type {
  AgentCredentialState,
  AgentStatus,
  BomEvidenceSource,
  BomScope,
  Criticality,
  CredentialStatus,
  DisconnectReason,
  Environment,
  HealthStatus,
  InstanceStatus,
  Lifecycle,
  ProductType,
  Provider,
  Role,
  RunStatus,
  SourceStatus,
  UrlCheckAuthMode,
  UrlCheckMethod,
  UrlCheckOutcome,
  UrlCheckStatus,
  UrlCheckTargetWindow,
  UrlCheckVantage,
} from "@/ux/lib/domain";

export interface Link {
  title: string;
  url: string;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  type: ProductType;
  lifecycle: Lifecycle;
  status: HealthStatus | null;
  criticality: Criticality | null;
  description: string | null;
  lobOwnerId?: string | null;
  lobOwnerName: string | null;
  teamOwnerId?: string | null;
  teamOwnerName: string | null;
  tags: string[];
  links: Link[];
  sunsetAt: string | null;
  consumedByCount?: number;
  componentCount: number;
  completeness: { owner: boolean; description: boolean; dependencies: boolean };
  updatedAt: string;
}

export interface ComponentInstance {
  id: string;
  /** Effective environment — the override when set, else reported (spec 071). */
  environment: Environment;
  /** Latest importer-reported environment; refreshes on every import run. */
  reportedEnvironment: Environment;
  /** Human override — when non-null, `environment` carries this value. */
  environmentOverride: Environment | null;
  environmentOverriddenBy: string | null;
  environmentOverriddenAt: string | null;
  region: string | null;
  status: InstanceStatus;
  version: string | null;
  url: string | null;
  externalId: string;
  lastSeenAt: string | null;
  /** Importer-emitted allowlisted snapshot (dockerObservation — spec 047). */
  rawConfig: Record<string, unknown> | null;
}

export interface Component {
  id: string;
  name: string;
  slug: string;
  category: string;
  provider: Provider;
  resourceType: string;
  lifecycle: Lifecycle;
  /** Detail-read identity (spec 075): normalized purl on LIBRARY rows; null elsewhere. */
  externalId?: string | null;
  /** Spec 070: all group memberships — human + auto-managed. */
  componentGroups: { id: string; name: string; slug: string; autoSourceId?: string | null; autoGroupKey?: string | null }[];
  teamOwnerId: string | null;
  teamOwnerName: string | null;
  tags: string[];
  sunsetAt: string | null;
  links: Link[];
  instanceCount: number;
  /** Detail-only total including GONE rows. */
  totalInstanceCount?: number;
  instances: ComponentInstance[];
  lastSeenAt: string | null;
  /** Backend rollup (spec 039) — null when the component has no instances. */
  worstStatus: InstanceStatus | null;
  /** Shared canonical facts (composeProject/composeService for Docker) —
   *  only populated on the detail read; null on list rows. */
  details: Record<string, unknown> | null;
}

/** Prototype component-group card/detail shape (`componentGroups` fixture). */
export interface ComponentGroupView {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  lifecycle: Lifecycle;
  /** Owning team display name, null when unassigned. */
  team: string | null;
  members: number;
  /** Spec 070: auto-group provenance — non-null = auto-managed. */
  autoSourceId?: string | null;
  autoGroupKey?: string | null;
}

export interface ImporterConfig {
  id: string;
  importerName: Provider;
  label: string;
  /** Configured scope — collection importers declare Component profiles here. */
  scope: Record<string, unknown>;
  schedule: string | null;
  scheduleLabel: string;
  enabled: boolean;
  /** `null` when the viewer may not read credentials. */
  credentialLabel: string | null;
  /** Agent binding; set even when the ADMIN-only `agent` record is omitted. */
  agentId?: string | null;
  /** Bound execution agent; null = in-process on the hub or not permitted. */
  agent?: { id: string; name: string } | null;
  /** Bound agent is revoked or its policy no longer covers this importer. */
  agentIncompatible?: boolean;
  /** Still uses legacy env/file secretRefs — eligible for convert-secrets. */
  secretRefsDeprecated?: boolean;
  lastRun: {
    status: RunStatus;
    /** null while the run is still pending or running. */
    at: string | null;
    processed: number;
    durationSec: number;
  } | null;
  history: { day: string; created: number; updated: number; failed: number }[];
  /** List rows only; `null` when the bound Source is retired. */
  freshness?: SourceFreshness | null;
}

export interface ImportRun {
  id: string;
  configId?: string | null;
  status: RunStatus;
  triggeredBy: string;
  startedAt: string | null;
  completedAt: string | null;
  durationSec: number | null;
  assetsProcessed: number;
  assetsCreated: number;
  assetsUpdated: number;
  instancesOrphaned: number;
  componentsRetired: number;
  /** Spec 073: dedupe-key package diffs for the run (0 when the importer
   *  collected no BOM). */
  packagesCreated: number;
  packagesUnchanged: number;
  packagesUpdated: number;
  packagesRemoved: number;
  currentPhase: string | null;
  cancelRequestedAt?: string | null;
  cancelReason?: "USER_REQUESTED" | "TARGET_DISABLED" | null;
  errorMessage: string | null;
  /** Failure classification from the hub (e.g. AGENT_LOST, AGENT_UNAVAILABLE). */
  errorType: string | null;
  /** Null or absent = ran in-process on the hub. */
  agentId?: string | null;
  agentName?: string | null;
}

export interface RunError {
  id: string;
  runId: string;
  assetExternalId: string | null;
  errorType: string;
  errorMessage: string;
  at: string;
}

export interface RunChange {
  id: string;
  runId: string;
  entityKind: "component" | "instance" | "product";
  entityName: string;
  action: "created" | "updated" | "orphaned" | "retired";
  actor: string;
  at: string;
}

/** Latest operational snapshot an agent reported in its heartbeat (spec 028). Counts only, never key names. */
export interface AgentReportedStatus {
  reportedAt: string;
  /** Hub-stamped, so freshness does not depend on the agent clock. */
  receivedAt: string;
  uptimeSeconds: number;
  activeJobs: number;
  jobs: {
    assigned: number;
    completed: number;
    failed: number;
    cancelled: number;
  };
  assetsStreamed: number;
  credentialTests: { dispatched: number; succeeded: number; failed: number };
  secretResolutionFailures: number;
  reconnects: number;
}

export interface User {
  id: string;
  username: string;
  displayName: string | null;
  email: string | null;
  role: Role;
  isActive: boolean;
  lastActiveAt: string | null;
  createdAt: string;
}

export interface Session {
  id: string;
  username: string;
  displayName: string;
  device: string;
  location: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current?: boolean;
}

export interface Credential {
  id: string;
  slug: string;
  label: string;
  /** STORED = hub-encrypted values; AGENT_MANAGED = references resolved on the agent host. */
  kind: "STORED" | "AGENT_MANAGED";
  status: CredentialStatus;
  keyHints: Record<string, string>;
  expiresAt: string | null;
  lastUsedAt: string | null;
  usedBy: number;
  updatedBy: string;
}

export interface ImportAgent {
  id: string;
  name: string;
  status: AgentStatus;
  credentialState: AgentCredentialState;
  /** Agent-reported. Null until the first handshake. */
  agentVersion: string | null;
  protocolVersion: number | null;
  importerVersions: Record<string, string>;
  maxConcurrentJobs: number | null;
  /** Hub-managed policy. Empty = all compiled importers. */
  allowedImporters: string[];
  boundConfigs: number;
  lastSeenAt: string | null;
  enrollmentExpiresAt: string | null;
  /** Display name of the enrolling user; null when unresolvable. */
  createdBy: string | null;
  createdAt: string;
  /** Null = never reported (older build). Drives the "not reported" empty state. */
  reportedStatus: AgentReportedStatus | null;
  /** Live session only. Null when no session is established. */
  lastHeartbeatAt: string | null;
  lastDisconnectReason: DisconnectReason | null;
}

export interface AgentSession {
  id: string;
  agentId: string;
  connectedAt: string;
  disconnectedAt: string | null;
  reason: DisconnectReason | null;
  remoteAddress: string;
  agentVersion: string;
}

export interface AuditEvent {
  id: string;
  actor: string;
  action:
    | "created"
    | "updated"
    | "deleted"
    | "revoked"
    | "rotated"
    | "enrolled"
    | "signed_in"
    | "ran"
    | "other";
  entityKind:
    | "product"
    | "component"
    | "importer"
    | "credential"
    | "user"
    | "settings"
    | "session"
    | "agent"
    | "other";
  entityName: string;
  summary: string;
  at: string;
}

/** "Needs attention" row: one affected item. */
export interface AttentionEntry {
  key: string;
  /** One label per problem, worst first. */
  kindLabels: string[];
  label: string;
  detail: string | null;
  href: string;
  at: string | null;
  /** e.g. "3 failed runs"; null where the kind counts nothing. */
  countLabel: string | null;
  /** e.g. "Team Core". */
  owner: string | null;
  affectedProducts: {
    items: { name: string; slug: string }[];
    more: number;
  } | null;
  tone: "destructive" | "warning";
}

export interface Suggestion {
  id: string;
  kind: "COMPOSES" | "DEPENDS_ON" | "CONSUMES_FROM";
  from: string;
  to: string;
  reason: string;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  /** Queue fields carried for the spec-068 summary hover (optional —
   *  older producers may not populate them). */
  score?: number | null;
  status?: string | null;
  createdAt?: string | null;
  decidedAt?: string | null;
  decidedByName?: string | null;
}

/** Related product node in the detail topology (spec 059) — enriched
 *  ProductRef: derived health status (null = no data) and the same
 *  declared+inherited component count the product detail reports. */
export interface RelatedProduct {
  id: string;
  name: string;
  slug: string;
  type: ProductType;
  lifecycle: Lifecycle;
  criticality: Criticality | null;
  status: HealthStatus | null;
  componentCount: number;
}

/** ComponentGroup dependency node in the detail topology (spec 059). */
export interface TopologyGroup {
  id: string;
  name: string;
  slug: string;
  memberCount: number;
  lifecycle: Lifecycle;
}

/** Direct Component dependency node in the detail topology (spec 061). */
export interface TopologyComponent {
  id: string;
  name: string;
  slug: string;
  category: string;
  lifecycle: Lifecycle;
  /** Worst operational status across non-GONE instances; null = no data. */
  worstStatus: InstanceStatus | null;
}

/** Complete one-hop relation data for the Product detail topology. */
export interface ProductTopology {
  composedBy: RelatedProduct[];
  composes: RelatedProduct[];
  consumesFrom: RelatedProduct[];
  consumedBy: RelatedProduct[];
  dependsOnGroups: TopologyGroup[];
  /** Direct Product→Component DEPENDS_ON targets (spec 061, ADR-127 Amendment 2). */
  dependsOnComponents: TopologyComponent[];
  /** Relation families that failed to read — rendered as a partial warning. */
  unavailableGroups: string[];
}

/** Related-Component node in the spec-060 Relationships view. */
export interface RelatedComponentNode {
  id: string;
  name: string;
  slug: string;
  category: string;
  provider: Provider;
  resourceType: string;
  lifecycle: Lifecycle;
  // Spec 076 / ADR-133 — edge provenance for the badge + Source/run links.
  edgeProvenance?: "CURATED" | "IMPORTER";
  edgeImporterSourceId?: string | null;
  edgeImporterConfigId?: string | null;
  edgeImportRunId?: string | null;
}

/** Product node that depends on the focused Component (spec 060). */
export interface ComponentDependentNode {
  id: string;
  name: string;
  slug: string;
  type: ProductType;
  lifecycle: Lifecycle;
}

/** ComponentGroup ref carried on group-mediated Product paths. */
export interface ComponentGroupNode {
  id: string;
  name: string;
  slug: string;
  lifecycle: Lifecycle;
}

/** Group-mediated Product path — attributed, never a direct edge. */
export interface GroupMediatedDependentNode extends ComponentDependentNode {
  viaGroup: ComponentGroupNode;
}

/** One-hop typed relation data for the Component Relationships tab (spec 060). */
export interface ComponentRelationshipsView {
  component: RelatedComponentNode;
  dependsOn: RelatedComponentNode[];
  dependedOnBy: RelatedComponentNode[];
  sourcesFrom: RelatedComponentNode[];
  sourcedBy: RelatedComponentNode[];
  exposes: RelatedComponentNode[];
  exposedBy: RelatedComponentNode[];
  productDependents: {
    direct: ComponentDependentNode[];
    viaGroups: GroupMediatedDependentNode[];
  };
  instances: ComponentInstance[];
  /** Spec 075 / UX-LIB-05 — LIBRARY neighbours counted, never listed. */
  libraryCounts: { dependsOn: number; dependedOnBy: number };
  /** Relation groups that failed to read — rendered as a partial warning. */
  unavailableKinds: string[];
}

/** Component reference used by factual observed-topology rows (spec 093). */
export interface ObservedTopologyComponentNode {
  id: string;
  name: string;
  slug: string;
  category: string;
  provider: Provider;
  resourceType: string;
  lifecycle: Lifecycle;
}

/** Instance-scoped subject attribution on one observed-topology row. */
export interface ObservedTopologyInstanceView {
  id: string;
  componentId: string;
  slug: string;
  externalId: string;
  /** Effective environment (reported value today; override-ready shape). */
  environment: Environment;
  /** Provider-reported environment before any effective-environment treatment. */
  reportedEnvironment: Environment;
  status: InstanceStatus;
}

/** Independent visible evidence for a grouped logical claim. */
export interface ObservedTopologyProvenanceView {
  sourceId: string;
  sourceLabel: string | null;
  importerName: string;
  externalIdentity: string;
  configId: string | null;
  importRunId: string | null;
  createdAt: string;
  lastObservedAt: string;
}

/** One backend-grouped logical observed-topology claim. */
export interface ObservedTopologyRow {
  key: string;
  relation: "RUNS_ON" | "ATTACHED_TO" | "MOUNTS";
  subjectInstance: ObservedTopologyInstanceView;
  subjectComponent: ObservedTopologyComponentNode;
  targetComponent: ObservedTopologyComponentNode;
  destination: string | null;
  provenance: ObservedTopologyProvenanceView[];
  latestObservedAt: string | null;
}

/** Paginated factual one-hop topology for the Component Topology tab. */
export interface ObservedTopologyView {
  component: ObservedTopologyComponentNode;
  direction: "forward" | "reverse";
  rows: ObservedTopologyRow[];
  pagination: PaginationMeta;
  hiddenClaimCount: number;
}

/**
 * Row on a product detail's components tab — the API's ComponentDepRef
 * joined with the catalog component for display fields (group/provider/
 * instanceCount are null when the join misses).
 */
export interface ProductComponentRow {
  id: string;
  name: string;
  slug: string;
  category: string;
  lifecycle: Lifecycle;
  provider: Provider | null;
  resourceType: string | null;
  instanceCount: number | null;
  componentGroupName: string | null;
  lastSeenAt: string | null;
  /** DepSource kinds in compact label form (DIRECT / GROUP:name / INHERITED:product). */
  sources: string[];
  /** Worst instance status across this component's dep instances; null = none observed. */
  worstStatus: InstanceStatus | null;
}

/** Compact support count keyed to one reachable Product Component row (spec 094). */
export interface ProductComponentSupportSummary {
  componentId: string;
  depSources: DepSource[];
  visibleTargetCount: number;
  hiddenClaimCount: number;
}

/** Product-scope supporting-infrastructure summary view model. */
export interface ProductSupportSummaryView {
  product: { id: string; name: string; slug: string };
  includeGone: boolean;
  reachableComponentCount: number;
  componentsWithVisibleSupport: number;
  componentsWithoutVisibleSupport: number;
  hiddenClaimCount: number;
  byComponentId: Map<string, ProductComponentSupportSummary>;
}

/** ImporterSource list/detail row (spec 047) — provenance record from the
 *  existing `/importer-sources*` API; never a catalog entity. */
export interface ImporterSource {
  id: string;
  importerName: string;
  provider: Provider;
  externalIdentity: string;
  label: string | null;
  status: SourceStatus;
  boundConfig: { id: string; label: string } | null;
  lastCompletedRunAt: string | null;
  /** `null` for retired Sources. */
  freshness: SourceFreshness | null;
  activeComponentMemberships: number;
  activeInstanceMemberships: number;
  firstSeenInRunId: string | null;
  lastSeenInRunId: string | null;
  createdAt: string;
  updatedAt: string;
}

// --- Bill of Materials (spec 073) ------------------------------------------

/** One row in the component BOM tab — mirrors `BomEntryListItem` in core. */
export interface BomEntryView {
  id: string;
  purl: string;
  name: string;
  version: string | null;
  ecosystem: string;
  scope: BomScope;
  direct: boolean;
  evidenceSource: BomEvidenceSource;
  evidenceDetail: string | null;
  licenses: string[];
  supplier: string | null;
  cdxType: string | null;
  source: { id: string; name: string } | null;
  lastReportedAt: string;
  parentId: string | null;
  parentName: string | null;
  hasChildren: boolean;
  childCount: number;
  /** Instances carrying this package (merged view); 0 on scoped reads. */
  instanceCount: number;
  /** Component's total BOM-bearing instances. */
  instanceTotal: number;
  resolvedComponent: { id: string; slug: string; name: string } | null;
  pendingSuggestionId: string | null;
  pendingSuggestionChildId: string | null;
}

/** `GET /components/:id/bom/summary` — backs the summary strip, instance
 *  picker, tree toggle and stale state (mirrors `BomSummary`). */
export interface BomSummaryView {
  total: number;
  direct: number;
  ecosystems: string[];
  licenseCount: number;
  hasNesting: boolean;
  lastReportedAt: string | null;
  staleThresholdDays: number;
  sources: {
    id: string;
    name: string;
    importerKind: string | null;
    lastReportedAt: string;
  }[];
  instances: {
    id: string;
    name: string;
    environment: Environment;
    entryCount: number;
  }[];
}

// --- URL Check monitoring (spec 051) ---------------------------------------

/** Shared per-component probe defaults — cadence and execution vantage. */
export interface MonitoringSetupView {
  id: string;
  cadenceSeconds: number;
  vantage: UrlCheckVantage;
  agentId: string | null;
  agentName: string | null;
  /** Display label for the vantage: "Hub" or the agent's name. */
  vantageLabel: string;
}

/** Latest-observation summary embedded on list rows. */
export interface UrlCheckLatestView {
  scheduledAt: string;
  outcome: UrlCheckOutcome;
  httpStatus: number | null;
  durationMs: number | null;
  errorType: string | null;
  vantage: UrlCheckVantage;
}

/** authConfig maps logical fields to credential KEY NAMES — never values. */
export type UrlCheckAuthConfigView =
  | { usernameKey: string; passwordKey: string }
  | { tokenKey: string }
  | { headers: { name: string; key: string }[] };

/** Compact 24h rollup embedded on list rows (spec 053). */
export interface UrlCheckSummaryView {
  window: "24h";
  /** Human label for the rolling window, e.g. "24 hours". */
  windowLabel: string;
  /** 0..1 — successful scheduled probes / all scheduled probes. */
  availability: number | null;
  /** Request-start → response-headers p95 over successful probes. */
  p95: number | null;
  /** 0..1 — scheduled slots that never ran (monitor-side downtime). */
  coverageGap: number;
  counts: { success: number; failure: number; missed: number };
}

export interface UrlCheckView {
  id: string;
  setupId: string;
  componentInstanceId: string;
  /** ImporterConfig-declared check identity (spec 058); null = legacy/manual. */
  managedKey: string | null;
  /** ImporterConfig owning this managed check — the only edit surface. */
  managedByConfigId: string | null;
  credentialId: string | null;
  name: string;
  url: string;
  method: UrlCheckMethod;
  enabled: boolean;
  /** null = inherits the monitoring setup cadence. */
  cadenceSeconds: number | null;
  successPolicy: { codes: number[]; ranges: { min: number; max: number }[] };
  /** Compact rendering of successPolicy, e.g. "200–299, 301". */
  successPolicyLabel: string;
  authMode: UrlCheckAuthMode;
  authConfig: UrlCheckAuthConfigView | null;
  availabilityTarget: number | null;
  targetWindow: UrlCheckTargetWindow | null;
  nextProbeAt: string | null;
  /** null = inherit the global URL_CHECK_AUTO_DISABLE_AFTER; 0 = never auto-disable. */
  autoDisableAfter: number | null;
  /** Current non-SUCCESS streak — resets on SUCCESS and manual re-enable. */
  consecutiveFailures: number;
  /** Set only when the check disabled itself at its streak threshold. */
  autoDisabledAt: string | null;
  createdAt: string;
  updatedAt: string;
  latest: UrlCheckLatestView | null;
  /** Compact 24h summary from the bounded list payload (null fields = no data). */
  summary: UrlCheckSummaryView;
  /** ≤12 most recent observations — the outcome-dot strip payload. */
  recent: UrlCheckObservationView[];
  /** Derived display status — visually distinct from instance health. */
  status: UrlCheckStatus;
}

export interface UrlCheckObservationView {
  id: string;
  scheduledAt: string;
  outcome: UrlCheckOutcome;
  httpStatus: number | null;
  durationMs: number | null;
  errorType: string | null;
  vantage: UrlCheckVantage;
  agentId: string | null;
}

export interface UrlCheckMetricsView {
  window: "24h" | "7d" | "30d";
  /** Human label for the rolling window, e.g. "24 hours". */
  windowLabel: string;
  /** 0..1 — successful scheduled probes / all scheduled probes. */
  availability: number | null;
  /** 0..1 — failed probes / attempted probes. */
  errorRate: number | null;
  /** 0..1 — scheduled slots that never ran (monitor-side downtime). */
  coverageGap: number;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  counts: { success: number; failure: number; missed: number };
  latest: UrlCheckLatestView | null;
  vantage: UrlCheckVantage;
  /** "Hub" or the executing agent's name — phrase as "reachable from". */
  vantageLabel: string;
  target: { availability: number; window: UrlCheckTargetWindow } | null;
}

// --- Packages explorer (spec 074) --------------------------------------------

/** One row in the /packages rollup — mirrors `PackageListItem` in core. */
export interface PackageView {
  purl: string;
  name: string;
  ecosystem: string;
  versionCount: number;
  /** Top-5 versions by component count. */
  versions: { version: string; componentCount: number }[];
  componentCount: number;
  catalogComponent: { id: string; slug: string; name: string } | null;
  pendingSuggestionCount: number;
  /** Derived display: versions beyond the top-5 chips. */
  versionsOverflow: number;
}

// --- Product package roll-up (spec 080) ---------------------------------------

/** One row in the product Packages tab — mirrors `ProductPackageListItem` in core. */
export interface ProductPackageView {
  purl: string;
  name: string;
  ecosystem: string;
  versionCount: number;
  /** Top-5 versions by contributing-component count. */
  versions: { version: string; componentCount: number }[];
  componentCount: number;
  lastReportedAt: string;
  catalogComponent: { id: string; slug: string; name: string } | null;
  /** Declared-dependency signal — non-null when the matched Library
   *  component is reachable from the product (DepSource attribution). */
  declared: DepSource | null;
  /** Derived display: versions beyond the top-5 chips. */
  versionsOverflow: number;
}

