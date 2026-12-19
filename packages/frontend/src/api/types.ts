/** Shared API contract types for the Componode frontend. */

import type {
  DepSource,
  ProductHealth,
  ProductHealthStatus,
  ProductGroupEdge,
} from "@componode/core";

// Catalog coverage & hygiene (spec 023) — contract shapes live in core.
export type { CatalogCoverage, ProductCompleteness } from "@componode/core";
import type { CatalogCoverage, ProductCompleteness } from "@componode/core";

export type UserRole = "VIEWER" | "EDITOR" | "ADMIN";

export interface User {
  id: string;
  username: string;
  role: UserRole;
  displayName: string | null;
  email: string | null;
  isActive: boolean;
  /** Most recent session sighting — null when the user never signed in. */
  lastActiveAt?: string | null;
  createdAt: string;
}

export interface Session {
  id: string;
  tokenLast4?: string;
  userId: string;
  device: string | null;
  ip: string | null;
  current: boolean;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface AppSettings {
  allowSelfRegistration: boolean;
  sessionIdleTimeoutMs: number;
  sessionAbsoluteTimeoutMs: number;
  defaultUserRole: UserRole;
  requireOpenshiftTarget: boolean;
}

export interface OidcConfig {
  enabled: boolean;
  issuer: string;
  clientId: string;
  clientSecretRef: string;
  // Stored credential holding the client secret (spec 013 US7) — preferred
  // over the deprecated env clientSecretRef.
  clientSecretCredentialId?: string | null;
  roleClaimPath: string;
  claimValueField: string;
  roleMapping: Record<string, string>;
}

export interface OidcStatus {
  enabled: boolean;
}

export type ImportRunStatus =
  "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED" | "INTERRUPTED";

export interface ImportRunError {
  id: string;
  runId: string;
  assetExternalId: string | null;
  errorType: string;
  errorMessage: string;
  createdAt: string;
}

export interface ImporterManifest {
  name: string;
  label: string;
  description: string;
  configSchema: Record<string, unknown>;
  secrets?: Array<{ key: string; label: string; required: boolean }>;
  requiresAgent?: boolean;
  targetRefKey?: string;
  /** Spec 104: registry kind `targetRefKey` resolves against (default DOCKER). */
  targetKind?: string;
  /** Spec 107 / ADR-139: typed scope field offered instead of selecting a target (e.g. OpenShift `endpoint`). */
  targetAlternativeKey?: string;
  /** Spec 104: the target reference is an optional alternative to a typed connection. */
  targetRefOptional?: boolean;
  /** Spec 076 / ADR-133 — scope key that opts the importer into declared edges. */
  declaredEdgesConfigKey?: string;
}

export interface ImporterConfig {
  id: string;
  importerName: string;
  label: string;
  scope: Record<string, unknown>;
  secretRefs: Array<{ key: string; env?: string; file?: string }>;
  credentialIds: string[];
  secretRefsDeprecated: boolean;
  agentId: string | null;
  agent: { id: string; name: string; status: string } | null;
  agentIncompatible: boolean;
  schedule: string | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

// Credential shapes are owned by @componode/core contracts (ADR-117) —
// re-exported here so API types and core can't drift.
export type {
  Credential,
  CredentialDependents,
  CredentialDetail,
  CredentialKind,
  CredentialListItem,
  CredentialStatus,
  SecretRefMap,
} from "@componode/core";
import type { CredentialListItem, SecretRefInput } from "@componode/core";

// AGENT_MANAGED reference — names a source on the agent host, never a value
// (ADR-117).
export type SecretRef = SecretRefInput;

export type { CredentialTestResult } from "@componode/core";

export interface ImportRun {
  id: string;
  configId: string | null;
  agentId: string | null;
  agentName: string | null;
  status: ImportRunStatus;
  triggeredBy: string | null;
  startedAt: string | null;
  completedAt: string | null;
  assetsProcessed: number;
  assetsCreated: number;
  assetsUpdated: number;
  instancesOrphaned: number;
  componentsRetired: number;
  packagesCreated: number;
  packagesUnchanged: number;
  packagesUpdated: number;
  packagesRemoved: number;
  currentPhase: string | null;
  cancelRequestedAt: string | null;
  cancelReason?: "USER_REQUESTED" | "TARGET_DISABLED" | null;
  errorMessage: string | null;
  errorStack: string | null;
  errorType: string | null;
  // Credentials resolved for this run (spec 013 US4 run→credential linkage).
  credentialIds: string[] | null;
  createdAt: string;
}

export interface ComponentGroup {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  lifecycle: string;
  teamOwnerId?: string | null;
  teamOwnerName?: string | null;
  /** Spec 070: auto-group provenance — non-null = auto-managed group. */
  autoSourceId?: string | null;
  autoGroupKey?: string | null;
  memberCount?: number;
  /** Spec 068: returned on list rows (createdAt is a sort key). */
  createdAt?: string;
  updatedAt?: string;
}

/** Spec 070: one group membership on a component (multi-valued). */
export interface ComponentGroupRef {
  id: string;
  name: string;
  slug: string;
  /** Present on group-edge refs (e.g. viaGroup); absent on membership refs. */
  lifecycle?: string;
  autoSourceId?: string | null;
  autoGroupKey?: string | null;
}

export interface Link {
  title: string;
  url: string;
}

export interface Component {
  id: string;
  name: string;
  slug: string;
  category: string;
  provider: string;
  resourceType: string;
  lifecycle: string;
  componentGroups: ComponentGroupRef[];
  teamOwnerId?: string | null;
  teamOwnerName?: string | null;
  links?: Link[];
  tags?: string[];
  sunsetAt?: string | null;
  instanceCount: number;
  /** List-enrichment rollup (spec 039): worst instance status; null = no instances. */
  worstStatus?: string | null;
  /** List-enrichment rollup (spec 039): max instance lastSeenAt; null = none observed. */
  lastSeenAt?: string | null;
}

export interface ComponentInstance {
  id: string;
  componentId: string;
  /** Effective environment — override when set, else importer-reported (spec 071). */
  environment: string;
  /** Importer-reported/baseline environment — equals `environment` when not overridden. */
  reportedEnvironment: string;
  environmentOverride: string | null;
  environmentOverriddenBy: string | null;
  environmentOverriddenAt: string | null;
  url: string | null;
  region: string | null;
  status: string;
  version: string | null;
  deployedAt: string | null;
  externalId: string;
  slug: string;
  lastSeenAt: string | null;
  /** Importer-emitted allowlisted snapshot (e.g. dockerObservation — spec 047). */
  rawConfig?: Record<string, unknown> | null;
}

export interface ComponentWithInstances extends Component {
  externalId: string | null;
  details: Record<string, unknown> | null;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Detail-only total including GONE rows (used by first-instance recovery). */
  totalInstanceCount?: number;
  instances: ComponentInstance[];
}

export interface AttentionItem {
  kind:
    | "FAILED_RUN"
    | "INSTANCE_ERROR"
    | "INSTANCE_GONE"
    | "PRODUCT_ERROR"
    | "SUNSET_OVERDUE_PRODUCT"
    | "SUNSET_OVERDUE_COMPONENT"
    | "CREDENTIAL_EXPIRING"
    | "CERTIFICATE_CHANGED"
    | "OFFLINE_AGENT";
  label: string;
  /** Server-composed context line; null when the kind has nothing to add. */
  detail: string | null;
  href: string;
  at: string;
}

export interface ImporterRunStatus {
  configId: string;
  importerName: string;
  configLabel: string;
  runId: string | null;
  status: ImportRunStatus | null;
  completedAt: string | null;
  assetsProcessed: number;
  assetsCreated: number;
  assetsUpdated: number;
}

export interface DashboardSummary {
  counts: {
    products: { total: number; byType: Record<string, number> };
    components: { total: number; byLifecycle: Record<string, number> };
    instances: { total: number; byStatus: Record<string, number> };
  };
  /** Trailing-7-day created counts, scoped to each headline population. */
  deltas: {
    products: number;
    components: number;
    instances: number;
  };
  /** Importer-related attention items in the full (pre-truncation) queue. */
  importerIssues: number;
  lastImportAt: string | null;
  attention: AttentionItem[];
  lastRuns: ImporterRunStatus[];
  coverage: CatalogCoverage;
}

export interface SearchHit {
  id: string;
  name: string;
  slug: string | null;
  kind: "component" | "product" | "group" | "importer" | "lob" | "team" | "package";
  href: string;
}

export interface SearchResults {
  components: SearchHit[];
  products: SearchHit[];
  groups: SearchHit[];
  importers: SearchHit[];
  lobs: SearchHit[];
  teams: SearchHit[];
  packages: SearchHit[];
}

/**
 * Pagination envelope types of the unified list contract (spec 068 /
 * ADR-130 — the spec-003 `{data, pagination}` shape extended to every list
 * endpoint). Owned by `@componode/core`; re-exported here so the API layer
 * stays the single import site.
 */
export type { PaginationMeta, Paginated } from "@componode/core";
export type {
  ObservedTopologyClaimItem,
  ObservedTopologyComponentRef,
  ObservedTopologyInstanceRef,
  ObservedTopologyProvenance,
  ObservedTopologyReadResult,
  ProductSupportingInfrastructureComponentSummary,
  ProductSupportingInfrastructureProductRef,
  ProductSupportingInfrastructureScopeSummary,
  ProductSupportingInfrastructureSummary,
} from "@componode/core";
import type { Paginated } from "@componode/core";

/**
 * Spec 075 / UX-LIB-01: `librariesHidden` counts the ACTIVE LIBRARY rows
 * excluded by the default population (the "Show libraries (N)" toggle
 * sends `libraries=1` to include them).
 */
export type ComponentListResponse = Paginated<Component> & {
  librariesHidden?: number;
};

// --- Product hierarchy (spec 005) ---------------------------------------

export interface ProductRef {
  id: string;
  name: string;
  slug: string;
  type: string;
  lifecycle: string;
  /** Spec 059 topology enrichment — criticality/health on product-detail
   *  relations; componentCount also on list rows (declared+inherited). */
  criticality?: string | null;
  health?: ProductHealth | null;
  componentCount?: number;
}

export interface DigitalProduct extends ProductRef {
  status?: ProductHealthStatus | null;
  /** Spec 023: per-facet completeness (never a score). */
  completeness?: ProductCompleteness;
  /** Spec 023 US5: CONSUMES_FROM in-degree; rendered on PLATFORM rows. */
  consumedByCount?: number;
  description?: string | null;
  lobOwnerId?: string | null;
  teamOwnerId?: string | null;
  lobOwnerName?: string | null;
  teamOwnerName?: string | null;
  links?: Link[];
  tags?: string[];
  criticality?: string | null;
  sunsetAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Spec 068 / ADR-130: `/products` migrated to the unified list envelope —
 * `data` is the current page of products, `pagination` the contract meta,
 * and `edges` stays top-level scoped to the page's ids (unchanged shape).
 */
export type ProductListResponse = Paginated<DigitalProduct> & {
  edges: Array<{ parentId: string; childId: string }>;
};

export interface ComponentDepRef {
  id: string;
  name: string;
  slug: string;
  category: string;
  lifecycle: string;
  sources: DepSource[];
}

export interface InstanceDepRef {
  id: string;
  componentId: string;
  componentName: string;
  environment: string;
  status: string;
  region: string | null;
  via?: { id: string; name: string; slug: string };
}

/** Relation families of the product detail read (spec 059). */
export type RelationGroupKey =
  | "composedBy"
  | "composes"
  | "consumesFrom"
  | "consumedBy"
  | "dependsOnGroups";

export interface ProductDetail {
  product: DigitalProduct;
  health: ProductHealth | null;
  composedBy: ProductRef[];
  composes: ProductRef[];
  consumesFrom: ProductRef[];
  consumedBy: ProductRef[];
  components: { declared: ComponentDepRef[]; inherited: ComponentDepRef[] };
  dependsOnGroups: ProductGroupEdge[];
  instances: { declared: InstanceDepRef[]; inherited: InstanceDepRef[] };
  /** Spec 059: relation families that failed to read (their arrays are empty). */
  unavailableRelationGroups?: RelationGroupKey[];
  counts: {
    composedBy: number;
    composes: number;
    components: number;
    instances: number;
  };
}

export interface OrgEntity {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Team rows carry their LOB association (spec 034). */
export interface TeamEntity extends OrgEntity {
  lobId: string | null;
  lob: { id: string; name: string; slug: string } | null;
  /** List-enrichment counts (spec 039, G22). */
  memberCount: number;
  componentCount: number;
}

export interface TeamMember {
  id: string;
  displayName: string | null;
  username: string;
  slug: string;
}

// --- Standardized list rows (spec 068 / ADR-130) ---------------------------
// List endpoints return the `{data, pagination}` envelope; the row shapes
// below extend the detail/entity rows with server-derived counts.

/** GET /lobs row — derived ownership counts (optional until the backend lands). */
export interface LobListItem extends OrgEntity {
  teamCount?: number;
  productCount?: number;
}

/** GET /teams row — adds productCount to the spec-039 member/component counts. */
export interface TeamListItem extends TeamEntity {
  productCount?: number;
}

export type LobListResponse = Paginated<LobListItem>;
export type TeamListResponse = Paginated<TeamListItem>;
export type UserListResponse = Paginated<User>;
export type SessionListResponse = Paginated<Session>;
export type CredentialListResponse = Paginated<CredentialListItem>;

// --- Platform product workflow (spec 020 / ADR-017) ------------------------

export interface ComponentDependent {
  id: string;
  name: string;
  slug: string;
  type: string;
}

export interface PlatformCandidate {
  component: {
    id: string;
    name: string;
    slug: string;
    category: string;
    provider: string;
  };
  dependerCount: number;
  dependents: ComponentDependent[];
}

export interface PromoteToPlatformInput {
  name?: string;
  slug?: string;
  description?: string | null;
  lobOwnerId?: string | null;
  teamOwnerId?: string | null;
  links?: Link[];
  tags?: string[];
  criticality?: string | null;
  sunsetAt?: string | null;
  consumerIds?: string[];
}

export interface PromoteToPlatformResult {
  product: DigitalProduct;
  consumers: ComponentDependent[];
}

// --- Read-only Component relationships (spec 060 / ADR-128) ----------------

export interface RelatedComponentRef {
  id: string;
  name: string;
  slug: string;
  category: string;
  provider: string;
  resourceType: string;
  lifecycle: string;
  // Spec 076 / ADR-133 — edge provenance on the six component-edge lanes.
  edgeProvenance?: "CURATED" | "IMPORTER";
  edgeImporterSourceId?: string | null;
  edgeImporterConfigId?: string | null;
  edgeImportRunId?: string | null;
}

export interface ComponentProductDependent {
  id: string;
  name: string;
  slug: string;
  type: string;
  lifecycle: string;
}

/** Product dependency mediated through a ComponentGroup — never a direct edge. */
export interface GroupMediatedDependent extends ComponentProductDependent {
  viaGroup: ComponentGroupRef;
}

export interface ComponentRelationshipsResponse {
  component: RelatedComponentRef;
  relationships: {
    dependsOn: RelatedComponentRef[];
    dependedOnBy: RelatedComponentRef[];
    sourcesFrom: RelatedComponentRef[];
    sourcedBy: RelatedComponentRef[];
    exposes: RelatedComponentRef[];
    exposedBy: RelatedComponentRef[];
    productDependents: {
      direct: ComponentProductDependent[];
      viaGroups: GroupMediatedDependent[];
    };
    instances: ComponentInstance[];
    /**
     * Spec 075 / UX-LIB-05 — LIBRARY neighbours are counted, never
     * listed, so the read stays bounded. `dependsOn` = libraries the
     * focused component depends on; `dependedOnBy` = libraries that
     * depend on it. Optional until every read path populates it.
     */
    libraryCounts?: { dependsOn: number; dependedOnBy: number };
  };
  /** Relation groups that could not be read — never silently omitted. */
  unavailableKinds: string[];
}

export type { BootstrapReport, BootstrapSkippedItem } from "@componode/core";

// Edge suggestions (spec 022 / ADR-113) — contracts live in core; re-export
// so the API layer stays the single import site.
export type {
  EdgeSuggestion,
  EdgeSuggestionReason,
  EdgeSuggestionStatus,
  SuggestionQueueItem,
  SuggestionListResult,
  SuggestionRescanReport,
} from "@componode/core";

// BOM catalog curation + dependency suggestions (spec 075 / ADR-132) —
// contracts live in core; re-export so the API layer stays the single
// import site.
export type {
  AddToCatalogPreview,
  CurationResult,
  PackageVersionListItem,
  DependencySuggestion,
  DependencySuggestionQueueItem,
  DependencySuggestionListResult,
  DependencySuggestionGroup,
  DependencySuggestionGroupListResult,
  DependencyBulkResult,
  BomSuggestionReason,
  BomSuggestionStatus,
} from "@componode/core";

// Import Agents (spec 025 / ADR-116) — contracts live in core.
export type {
  ImportAgent,
  AgentSession,
  AgentEnrollment,
  AgentDetail,
  AgentActiveRun,
  AgentBoundConfig,
  AgentRun,
} from "@componode/core";

// URL Check monitoring (spec 051 / ADR-123) — contracts live in core.
export type {
  MonitoringSetup,
  SuccessPolicy,
  BasicAuthConfig,
  BearerAuthConfig,
  CustomHeadersAuthConfig,
  UrlCheckAuthConfig,
  UrlCheck,
  UrlCheckObservation,
  UrlCheckLatest,
  UrlCheckListItem,
  UrlCheckMetrics,
  UrlCheckSummary,
  UpdateMonitoringSetupInput,
  CreateUrlCheckInput,
  UpdateUrlCheckInput,
  CreateInstanceBlock,
  CreateMonitoringBlock,
} from "@componode/core";

export interface CreateAgentResult {
  agent: import("@componode/core").ImportAgent;
  enrollment: import("@componode/core").AgentEnrollment;
}

/** Show-once enrollment material plus the owning agent's display name —
 *  the state the enrollment dialog needs (create + rotate flows). */
export interface EnrollmentGrant {
  agentName: string;
  enrollment: import("@componode/core").AgentEnrollment;
}

// ImporterSource provenance (spec 044/ADR-119) — contracts live in core.
export type {
  ImporterSource,
  ImporterSourceListItem,
  BoundConfigSummary,
  ImporterSourceStatus,
  ImporterSourceListQuery,
} from "@componode/core";

/** GET /importer-sources/:id/memberships row shapes (openapi.yaml
 *  SourceComponentMembership/SourceInstanceMembership — not in core
 *  contracts, so mirrored here). */
export interface SourceComponentMembership {
  id: string;
  sourceId: string;
  componentId: string;
  active: boolean;
  details: Record<string, unknown> | null;
  componentName: string | null;
  componentExternalId: string | null;
  firstSeenInRunId: string | null;
  lastSeenInRunId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SourceInstanceMembership {
  id: string;
  sourceId: string;
  componentInstanceId: string;
  componentId: string | null;
  instanceExternalId: string | null;
  active: boolean;
  details: Record<string, unknown> | null;
  firstSeenInRunId: string | null;
  lastSeenInRunId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SourceMembershipsResponse {
  components: SourceComponentMembership[];
  instances: SourceInstanceMembership[];
  truncated: boolean;
}

export type DockerTransportProfile = Record<string, unknown>;

/** Spec 107: a Hub-managed target of any registered kind (profile is kind-specific, non-secret). */
export interface HubTarget {
  id: string;
  kind: string;
  targetId: string;
  label: string;
  description: string | null;
  profile: Record<string, unknown>;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

/** `GET /hub-targets/kinds` entry (spec 107). */
export interface HubTargetKindInfo {
  kind: string;
  label: string;
  importerName: string;
  testRequiresConfig: boolean;
  capabilities: { probe: boolean };
  profileSchema: JsonSchemaObject | null;
}

export interface JsonSchemaObject {
  type?: string;
  title?: string;
  description?: string;
  properties?: Record<string, JsonSchemaObject>;
  required?: string[];
  enum?: unknown[];
  format?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  default?: unknown;
  anyOf?: JsonSchemaObject[];
  oneOf?: JsonSchemaObject[];
}

export interface OpenshiftTarget {
  id: string;
  kind: "OPENSHIFT";
  targetId: string;
  label: string;
  description: string | null;
  profile: { endpoint: string };
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DockerTarget {
  id: string;
  kind?: "DOCKER";
  targetId: string;
  label: string;
  description: string | null;
  profile: DockerTransportProfile;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}
