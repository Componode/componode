import type { ColumnType } from "kysely";

// Kysely row types — the DB interface maps table names to row types.
// Generated/updated timestamps use ColumnType for insert/update defaults.
type Generated<T> = ColumnType<T, T | undefined, T>;
type OptionalGenerated<T> = ColumnType<T | null, T | undefined, T | null>;

export interface PersonRow {
  id: string;
  username: string;
  passwordHash: string | null;
  oidcSubject: string | null;
  role: string;
  displayName: string | null;
  email: string | null;
  teamId: string | null;
  slug: string;
  isActive: boolean;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface SessionRow {
  id: string; // SHA-256 of the bearer token — never expose via the API
  publicId: string; // non-secret identifier safe to return to clients
  tokenLast4: string; // last 4 chars of the token, for display only
  userId: string;
  createdAt: Generated<string>;
  lastSeenAt: Generated<string>;
  expiresAt: string;
  revokedAt: string | null;
  // Captured at session creation for the sessions UX (spec 032); NULL for
  // sessions minted before migration 020 or without a request context.
  userAgent: string | null;
  ip: string | null;
}

export interface PasswordResetTokenRow {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdAt: Generated<string>;
}

export interface OidcConfigRow {
  id: Generated<number>;
  enabled: boolean;
  issuer: string | null;
  clientId: string | null;
  clientSecretRef: string | null;
  clientSecretCredentialId: string | null;
  roleClaimPath: string | null;
  claimValueField: string | null;
  roleMapping: Record<string, string> | null;
  updatedAt: Generated<string>;
}

export interface AppSettingsRow {
  key: string;
  value: unknown;
  updatedAt: Generated<string>;
}

export interface DigitalProductRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  type: string;
  lifecycle: string;
  lobOwnerId: string | null;
  teamOwnerId: string | null;
  links: Generated<{ title: string; url: string }[]>;
  tags: Generated<string[]>;
  criticality: string | null;
  sunsetAt: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface ComponentRow {
  id: string;
  name: string;
  slug: string;
  category: string;
  provider: string;
  resourceType: string;
  lifecycle: string;
  teamOwnerId: string | null;
  externalId: string | null;
  details: Record<string, unknown> | null;
  links: Generated<{ title: string; url: string }[]>;
  tags: Generated<string[]>;
  sunsetAt: string | null;
  lastSeenAt: string | null;
  lastSeenInRunId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface ComponentInstanceRow {
  id: string;
  componentId: string;
  environment: string;
  // Human override layer (spec 071): `environment` stays the
  // importer-reported value; effective = environmentOverride ?? environment.
  environmentOverride: string | null;
  environmentOverriddenBy: string | null;
  environmentOverriddenAt: string | null;
  url: string | null;
  region: string | null;
  status: string;
  version: string | null;
  deployedAt: string | null;
  rawConfig: Record<string, unknown> | null;
  externalId: string;
  slug: string;
  lastSeenAt: string | null;
  lastSeenInRunId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface ComponentGroupRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  lifecycle: string;
  teamOwnerId: string | null;
  // Auto-group provenance (spec 070, ADR-129 amendment): autoSourceId IS NOT
  // NULL marks the group auto-managed; autoGroupKey NULL = the source's own
  // group, 'compose:{p}'/'stack:{n}' = an app group.
  autoSourceId: string | null;
  autoGroupKey: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface ComponentGroupMemberRow {
  componentId: string;
  groupId: string;
  createdAt: Generated<string>;
}

export interface LineOfBusinessRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface TeamRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  lobId: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface ImporterConfigRow {
  id: string;
  importerName: string;
  label: string;
  scope: Record<string, unknown>;
  secretRefs: Array<{ key: string; env?: string; file?: string }> | null;
  schedule: string | null;
  enabled: boolean;
  agentId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface ImportAgentRow {
  id: string;
  name: string;
  status: Generated<string>;
  agentVersion: string | null;
  protocolVersion: number | null;
  importerVersions: Generated<Array<{ name: string; version: string }>>;
  allowedImporters: Generated<string[]>;
  maxConcurrentJobs: number | null;
  credentialHash: string | null;
  credentialIssuedAt: string | null;
  enrollmentTokenHash: string | null;
  enrollmentTokenExpiresAt: string | null;
  enrollmentTokenUsedAt: string | null;
  revokedAt: string | null;
  lastSeenAt: string | null;
  // Latest agent-reported ops snapshot (spec 028); NULL = not reported.
  reportedStatus: unknown;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface AgentSessionRow {
  id: string;
  agentId: string;
  connectedAt: Generated<string>;
  disconnectedAt: string | null;
  disconnectReason: string | null;
  remoteAddress: string | null;
  agentVersion: string | null;
  protocolVersion: number | null;
  importerVersions: Generated<Array<{ name: string; version: string }>>;
}

export interface ImporterSourceRow {
  id: string;
  importerName: string;
  externalIdentity: string;
  label: string | null;
  status: string;
  boundConfigId: string | null;
  firstSeenInRunId: string | null;
  lastSeenInRunId: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface SourceComponentMembershipRow {
  id: string;
  sourceId: string;
  componentId: string;
  active: boolean;
  details: Record<string, unknown> | null;
  firstSeenInRunId: string | null;
  lastSeenInRunId: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface SourceInstanceMembershipRow {
  id: string;
  sourceId: string;
  componentInstanceId: string;
  active: boolean;
  details: Record<string, unknown> | null;
  firstSeenInRunId: string | null;
  lastSeenInRunId: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface ImportRunRow {
  id: string;
  // Nullable — deleting a config preserves run history (ADR-047 A1).
  configId: string | null;
  // Durable source attribution; NULL = LEGACY_UNATTRIBUTED (ADR-119).
  sourceId: string | null;
  // The executing Import Agent for remote runs; NULL = in-process (spec 027).
  // No FK — run rows are history and must survive agent deletion.
  agentId: string | null;
  status: string;
  triggeredBy: string | null;
  startedAt: string | null;
  completedAt: string | null;
  assetsProcessed: number;
  assetsCreated: number;
  assetsUpdated: number;
  instancesOrphaned: number;
  componentsRetired: number;
  // Spec 073 package counters (migration 033, ADR-131 replace semantics).
  packagesCreated: Generated<number>;
  packagesUpdated: Generated<number>;
  packagesUnchanged: Generated<number>;
  packagesRemoved: Generated<number>;
  currentPhase: string | null;
  cancelRequestedAt: string | null;
  cancelReason: string | null;
  credentialIds: string[] | null;
  errorMessage: string | null;
  errorStack: string | null;
  errorType: string | null;
  createdAt: Generated<string>;
}

export interface DockerTargetRow {
  id: string;
  /** Spec 104: registry discriminator (HUB_TARGET_KINDS); defaults to DOCKER. */
  kind: Generated<"DOCKER" | "OPENSHIFT">;
  targetId: string;
  label: string;
  description: string | null;
  profile: Record<string, unknown>;
  enabled: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface CredentialRow {
  id: string;
  slug: string;
  label: string;
  status: string;
  kind: string;
  encryptedPayload: string | null;
  secretRefMap: Record<string, { env?: string; file?: string }> | null;
  keyVersion: number;
  keyHints: Record<string, string>;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface ImporterConfigCredentialRow {
  configId: string;
  credentialId: string;
  createdAt: Generated<string>;
}

export interface ImportRunErrorRow {
  id: string;
  runId: string;
  assetExternalId: string | null;
  errorType: string;
  errorMessage: string;
  errorStack: string | null;
  createdAt: Generated<string>;
}

export interface EntityChangeRow {
  id: string;
  entityType: string;
  entityId: string | null;
  action: string;
  changes: Record<string, unknown> | null;
  importRunId: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: Generated<string>;
}

export interface EdgeChangeRow {
  id: string;
  edgeType: string;
  fromEntityType: string;
  fromEntityId: string;
  toEntityType: string;
  toEntityId: string;
  action: string;
  reason: string | null;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: Generated<string>;
}

export interface JunctionRow {
  parentId?: string;
  childId?: string;
  consumerId?: string;
  platformId?: string;
  productId?: string;
  componentId?: string;
  componentGroupId?: string;
  serviceId?: string;
  repositoryId?: string;
  apiId?: string;
  // Spec 076 / ADR-133 — populated only on the three component-edge
  // junctions (depends_on / sources_from / exposes); absent elsewhere.
  provenance?: string;
  importerSourceId?: string | null;
  importRunId?: string | null;
  createdAt: Generated<string>;
}

export interface ComponentEdgeSuppressionRow {
  id: string;
  edgeKind: string;
  fromComponentId: string;
  toComponentId: string;
  suppressedBy: string | null;
  createdAt: Generated<string>;
}

export interface EdgeSuggestionRow {
  id: string;
  productId: string;
  componentId: string;
  reason: string | null;
  score: number | null;
  status: string;
  createdAt: Generated<string>;
  decidedAt: string | null;
  decidedBy: string | null;
}

export interface ComponentMonitoringSetupRow {
  id: string;
  componentId: string;
  cadenceSeconds: Generated<number>;
  vantage: Generated<string>;
  agentId: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface UrlCheckRow {
  id: string;
  setupId: string;
  componentInstanceId: string;
  credentialId: string | null;
  name: string;
  url: string;
  method: Generated<string>;
  enabled: Generated<boolean>;
  cadenceSeconds: number | null;
  successPolicy: Generated<unknown>;
  authMode: Generated<string>;
  authConfig: unknown;
  availabilityTarget: string | null; // numeric(5,2) arrives as string
  targetWindow: string | null;
  nextProbeAt: string | null;
  autoDisableAfter: number | null;
  consecutiveFailures: Generated<number>;
  autoDisabledAt: string | null;
  // ImporterConfig-declared check identity (spec 058, ADR-126); NULL =
  // legacy/manual row, retained disabled and read-only.
  managedKey: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

export interface UrlCheckObservationRow {
  id: string;
  urlCheckId: string;
  scheduledAt: string;
  outcome: string;
  httpStatus: number | null;
  durationMs: number | null;
  errorType: string | null;
  vantage: string;
  agentId: string | null;
  createdAt: Generated<string>;
}

/** Typed Source→URL Check ownership (spec 058, ADR-126): which Source
 *  declares which managed check, its reconciliation activity, and this
 *  Source's configured enabled intent. */
export interface SourceUrlCheckMembershipRow {
  id: string;
  sourceId: string;
  urlCheckId: string;
  checkKey: string;
  active: Generated<boolean>;
  configuredEnabled: Generated<boolean>;
  firstSeenInRunId: string | null;
  lastSeenInRunId: string | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}

/** Spec 073 / ADR-131 — importer-reported package inventory (factual, never
 *  user-edited). Self-parent FK preserves nested assemblies; NULL
 *  componentInstanceId = component-scoped entry. `resolvedComponentId` is
 *  Phase-2 surface — nothing writes it in Phase 1. */
export interface BomEntryRow {
  id: string;
  componentId: string;
  componentInstanceId: string | null;
  parentBomEntryId: string | null;
  purl: string;
  purlIdentity: string;
  name: string;
  version: string | null;
  ecosystem: string;
  scope: string;
  evidenceSource: string;
  evidenceDetail: string | null;
  supplier: string | null;
  licenses: Generated<unknown>;
  direct: Generated<boolean>;
  lastReportedAt: Generated<string>;
  cdxType: string | null;
  cdxBomRef: string | null;
  importRunId: string | null;
  sourceId: string | null;
  resolvedComponentId: string | null;
  details: Record<string, unknown> | null;
  createdAt: Generated<string>;
  updatedAt: Generated<string>;
}


export interface ObservedTopologyClaimRowBase {
  id: string;
  subjectInstanceId: string;
  targetComponentId: string;
  sourceId: string;
  importRunId: string | null;
  createdAt: Generated<string>;
  lastObservedAt: Generated<string>;
  updatedAt: Generated<string>;
}

export type ObservedRunsOnClaimRow = ObservedTopologyClaimRowBase;
export type ObservedAttachedToClaimRow = ObservedTopologyClaimRowBase;
export interface ObservedMountsClaimRow extends ObservedTopologyClaimRowBase {
  destination: string;
}

export interface BomComponentSuggestionRow {
  id: string;
  bomEntryId: string | null;
  parentComponentId: string;
  childComponentId: string;
  reason: string | null;
  score: number | null;
  status: string;
  createdAt: Generated<string>;
  decidedAt: string | null;
  decidedBy: string | null;
}

export interface KyselyMigrationRow {
  name: string;
  timestamp: number;
}

export interface KyselyMigrationLockRow {
  id: string;
}

export interface DB {
  persons: PersonRow;
  sessions: SessionRow;
  password_reset_tokens: PasswordResetTokenRow;
  oidc_config: OidcConfigRow;
  app_settings: AppSettingsRow;
  digital_products: DigitalProductRow;
  components: ComponentRow;
  component_instances: ComponentInstanceRow;
  component_groups: ComponentGroupRow;
  component_group_members: ComponentGroupMemberRow;
  line_of_businesses: LineOfBusinessRow;
  teams: TeamRow;
  product_composes: JunctionRow;
  product_consumes_from: JunctionRow;
  product_depends_on_component: JunctionRow;
  product_depends_on_component_group: JunctionRow;
  component_depends_on_component: JunctionRow;
  component_sources_from: JunctionRow;
  component_exposes: JunctionRow;
  component_edge_suppressions: ComponentEdgeSuppressionRow;
  importer_configs: ImporterConfigRow;
  docker_targets: DockerTargetRow;
  importer_config_credentials: ImporterConfigCredentialRow;
  credentials: CredentialRow;
  import_agents: ImportAgentRow;
  agent_sessions: AgentSessionRow;
  import_runs: ImportRunRow;
  import_run_errors: ImportRunErrorRow;
  importer_sources: ImporterSourceRow;
  source_component_memberships: SourceComponentMembershipRow;
  source_instance_memberships: SourceInstanceMembershipRow;
  entity_changes: EntityChangeRow;
  edge_changes: EdgeChangeRow;
  edge_suggestions: EdgeSuggestionRow;
  component_monitoring_setups: ComponentMonitoringSetupRow;
  url_checks: UrlCheckRow;
  url_check_observations: UrlCheckObservationRow;
  source_url_check_memberships: SourceUrlCheckMembershipRow;
  bom_entries: BomEntryRow;
  observed_runs_on_claims: ObservedRunsOnClaimRow;
  observed_attached_to_claims: ObservedAttachedToClaimRow;
  observed_mounts_claims: ObservedMountsClaimRow;
  bom_component_suggestions: BomComponentSuggestionRow;
  kysely_migration: KyselyMigrationRow;
  kysely_migration_lock: KyselyMigrationLockRow;
}

export type { OptionalGenerated };
