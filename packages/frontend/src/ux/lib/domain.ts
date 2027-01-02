import type { AttentionKind, SourceFreshnessState } from "@componode/core"
/**
 * Mirrors @componode/core constants. In the real app import the *_META maps from
 * @componode/core and only keep the `tone` mapping below in the frontend.
 */

import {
  COMPONENT_PROVIDER_GROUPS,
  COMPONENT_PROVIDER_GROUP_META,
} from "@componode/core"

export type Tone = "neutral" | "success" | "warning" | "destructive" | "info" | "brand"

export type Role = "ADMIN" | "EDITOR" | "VIEWER"
export type ProductType = "BUSINESS_CAPABILITY" | "PLATFORM" | "CUSTOMER_FACING"
export type Criticality = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW"
export type Lifecycle = "ACTIVE" | "RETIRED"
export type HealthStatus = "RUNNING" | "STOPPED" | "ERROR"
export type InstanceStatus = "RUNNING" | "STOPPED" | "ERROR" | "GONE"
export type Environment = "DEV" | "TEST" | "STAGING" | "DEMO" | "PRODUCTION" | "OTHER"
export type RunStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED" | "INTERRUPTED"
export type CredentialStatus = "ACTIVE" | "REVOKED"
export type AgentStatus = "CONNECTED" | "OFFLINE" | "NEVER_CONNECTED"
export type SourceStatus = "ACTIVE" | "UNMONITORED" | "RETIRED"
export type AgentCredentialState = "PENDING_ENROLLMENT" | "ACTIVE" | "REVOKED"
export type DisconnectReason = "client_close" | "heartbeat_timeout" | "revoked" | "shutdown" | "superseded" | "replaced"
export type CredentialKind = "STORED" | "AGENT_MANAGED"
export type UrlCheckVantage = "HUB" | "AGENT"
/** BOM dependency scopes (spec 073) — mirrors @componode/core BOM_DEPENDENCY_SCOPES. */
export type BomScope = "RUNTIME" | "DEV" | "BUILD" | "TEST" | "SYSTEM" | "OPTIONAL" | "BUNDLED" | "TRANSITIVE"
/** BOM evidence sources — mirrors @componode/core BOM_EVIDENCE_SOURCES. */
export type BomEvidenceSource = "LOCK_FILE" | "MANIFEST_FILE" | "SBOM_DOCUMENT" | "IMAGE_LAYER" | "REGISTRY_API" | "VCS_ANALYSIS"
/** Derived client-side: enabled + latest observation outcome (spec 051). */
export type UrlCheckStatus = "UP" | "DOWN" | "NO_DATA" | "DISABLED" | "AUTO_DISABLED"
export type UrlCheckOutcome = "SUCCESS" | "FAILURE" | "MISSED"
export type UrlCheckMethod = "GET" | "HEAD"
export type UrlCheckAuthMode = "NONE" | "BASIC" | "BEARER" | "CUSTOM_HEADERS"
export type UrlCheckTargetWindow = "24H" | "7D" | "30D"
export type Provider =
  | "GITHUB"
  | "AWS"
  | "AZURE"
  | "GOOGLE_CLOUD"
  | "ALIBABA_CLOUD"
  | "KUBERNETES"
  | "OPENSHIFT"
  | "DOCKER"
  | "WEB_URL"
  | "API_URL"
  | "MCP_SERVER"
  | "OTHER"
  // Package-registry providers (spec 075 / ADR-013 Amendment 2) — carried
  // by Library components promoted from BOM entries.
  | "NPM"
  | "PYPI"
  | "MAVEN"
  | "NUGET"
  | "GOLANG"
  | "CARGO"
  | "RUBYGEMS"
  | "PACKAGIST"
  | "GHCR"
  | "ECR"
  | "DEBIAN"
  | "RPM"
  | "ALPINE"

interface Meta {
  label: string
  description: string
  tone: Tone
}

export const ATTENTION_KIND_META: Record<AttentionKind, Omit<Meta, "description">> = {
  FAILED_RUN: { label: "Failed import", tone: "destructive" },
  PRODUCT_ERROR: { label: "Product error", tone: "destructive" },
  INSTANCE_ERROR: { label: "Instance error", tone: "destructive" },
  INSTANCE_GONE: { label: "Instance gone", tone: "warning" },
  STALE_SOURCE: { label: "Stale source", tone: "warning" },
  OFFLINE_AGENT: { label: "Agent offline", tone: "warning" },
  CREDENTIAL_EXPIRING: { label: "Credential expiring", tone: "warning" },
  CERTIFICATE_CHANGED: { label: "Certificate changed", tone: "warning" },
  SUNSET_OVERDUE_PRODUCT: { label: "Sunset overdue", tone: "warning" },
  SUNSET_OVERDUE_COMPONENT: { label: "Sunset overdue", tone: "warning" },
}

export const SOURCE_FRESHNESS_META: Record<SourceFreshnessState, Omit<Meta, "description">> = {
  FRESH: { label: "Fresh", tone: "success" },
  STALE: { label: "Stale", tone: "warning" },
  UNSCHEDULED: { label: "Unscheduled", tone: "neutral" },
  NEVER_IMPORTED: { label: "Never imported", tone: "neutral" },
  UNMONITORED: { label: "Unmonitored", tone: "neutral" },
}

export const ROLE_META: Record<Role, Meta> = {
  ADMIN: { label: "Admin", description: "Full access including user management and settings", tone: "brand" },
  EDITOR: { label: "Editor", description: "Curate products, edges, and component lifecycle", tone: "info" },
  VIEWER: { label: "Viewer", description: "Read-only access to all entities", tone: "neutral" },
}

export const PRODUCT_TYPE_META: Record<ProductType, Meta> = {
  BUSINESS_CAPABILITY: {
    label: "Business capability",
    description: "Line-of-business capability that composes shared platforms",
    tone: "info",
  },
  PLATFORM: { label: "Platform", description: "Shared platform consumed by business capabilities", tone: "brand" },
  CUSTOMER_FACING: { label: "Customer-facing", description: "Delivered directly to external customers", tone: "neutral" },
}

export const CRITICALITY_META: Record<Criticality, Meta> = {
  CRITICAL: { label: "Critical", description: "Immediate attention in an incident", tone: "destructive" },
  HIGH: { label: "High", description: "Elevated priority in triage", tone: "warning" },
  MEDIUM: { label: "Medium", description: "Normal priority", tone: "info" },
  LOW: { label: "Low", description: "Least urgent in triage", tone: "neutral" },
}

export const LIFECYCLE_META: Record<Lifecycle, Meta> = {
  ACTIVE: { label: "Active", description: "In service", tone: "success" },
  RETIRED: { label: "Retired", description: "No longer in service", tone: "neutral" },
}

export const HEALTH_META: Record<InstanceStatus, Meta> = {
  RUNNING: { label: "Running", description: "Instance observed and healthy", tone: "success" },
  STOPPED: { label: "Stopped", description: "Instance observed but not serving", tone: "warning" },
  ERROR: { label: "Error", description: "Instance reported an error", tone: "destructive" },
  GONE: { label: "Gone", description: "Instance no longer observed by its importer", tone: "neutral" },
}

/** Operational instance status (ADRs 014/034) — provider-reported state only,
 * distinct from derived Product-health language. */
export const INSTANCE_STATUS_META: Record<InstanceStatus, Meta> = {
  RUNNING: { ...HEALTH_META.RUNNING, description: "Instance currently reported as running" },
  STOPPED: { ...HEALTH_META.STOPPED, description: "Instance currently reported as stopped" },
  ERROR: { ...HEALTH_META.ERROR, description: "Instance currently reported in error" },
  GONE: { ...HEALTH_META.GONE, description: "Instance no longer observed by its importer" },
}

export const ENVIRONMENT_META: Record<Environment, Meta> = {
  PRODUCTION: { label: "Production", description: "Live environment serving real users", tone: "brand" },
  STAGING: { label: "Staging", description: "Pre-production mirror", tone: "info" },
  TEST: { label: "Test", description: "Automated test execution", tone: "neutral" },
  DEV: { label: "Development", description: "Active iteration", tone: "neutral" },
  DEMO: { label: "Demo", description: "Previews and training", tone: "neutral" },
  OTHER: { label: "Other", description: "Non-standard environment", tone: "neutral" },
}

export const RUN_STATUS_META: Record<RunStatus, Meta> = {
  PENDING: { label: "Pending", description: "Queued, not started", tone: "neutral" },
  RUNNING: { label: "Running", description: "Currently executing", tone: "info" },
  COMPLETED: { label: "Completed", description: "Finished successfully", tone: "success" },
  FAILED: { label: "Failed", description: "Terminated due to an error", tone: "destructive" },
  CANCELLED: { label: "Cancelled", description: "Cancelled by a user", tone: "neutral" },
  INTERRUPTED: { label: "Interrupted", description: "Interrupted before completion", tone: "warning" },
}

export const CREDENTIAL_STATUS_META: Record<CredentialStatus, Meta> = {
  ACTIVE: { label: "Active", description: "Can be resolved for importer runs", tone: "success" },
  REVOKED: { label: "Revoked", description: "Resolution fails fast until replaced", tone: "destructive" },
}

export const AGENT_STATUS_META: Record<AgentStatus, Meta> = {
  CONNECTED: { label: "Connected", description: "Holding a live, authenticated session with the hub", tone: "success" },
  OFFLINE: { label: "Offline", description: "No heartbeat for ~90 seconds or the session was closed", tone: "neutral" },
  NEVER_CONNECTED: { label: "Never connected", description: "Registered, but the enrollment token has not been used yet", tone: "warning" },
}

export const SOURCE_STATUS_META: Record<SourceStatus, Meta> = {
  ACTIVE: { label: "Active", description: "A bound config is feeding this source", tone: "success" },
  UNMONITORED: { label: "Unmonitored", description: "No active config feeds it — a config reporting the same identity rebinds on its next run", tone: "warning" },
  RETIRED: { label: "Retired", description: "Explicitly retired — excluded from catalog reads until reactivated", tone: "neutral" },
}

export const AGENT_CREDENTIAL_META: Record<AgentCredentialState, Meta> = {
  PENDING_ENROLLMENT: { label: "Awaiting enrollment", description: "A single-use enrollment token is outstanding", tone: "warning" },
  ACTIVE: { label: "Active", description: "Durable credential issued and valid", tone: "success" },
  REVOKED: { label: "Revoked", description: "Credential killed. Rotate to re-enable this identity", tone: "destructive" },
}

export const DISCONNECT_REASON_META: Record<DisconnectReason, { label: string; description: string; tone: Tone }> = {
  client_close: { label: "Client closed", description: "The agent closed the connection cleanly", tone: "neutral" },
  heartbeat_timeout: { label: "Heartbeat timeout", description: "No contact for ~90 seconds", tone: "warning" },
  revoked: { label: "Revoked", description: "An admin revoked the credential", tone: "destructive" },
  shutdown: { label: "Hub shutdown", description: "The hub restarted or shut down", tone: "neutral" },
  superseded: { label: "Superseded", description: "A newer connection used the same credential", tone: "warning" },
  replaced: { label: "Replaced", description: "A rotated credential took over this session", tone: "neutral" },
}

/**
 * URL Check monitoring status (spec 051, FR-024). Labels are deliberately
 * distinct from `HEALTH_META` — a check says "Up"/"Down" (is the URL
 * reachable from the vantage?) while an instance says "Running"/"Error"
 * (what did the importer observe?). The two never mix.
 */
export const CHECK_STATUS_META: Record<UrlCheckStatus, Meta> = {
  UP: { label: "Up", description: "Latest probe satisfied the check's success policy", tone: "success" },
  DOWN: { label: "Down", description: "Latest probe failed under the check's success policy", tone: "destructive" },
  NO_DATA: { label: "No data", description: "No probe observations recorded yet", tone: "neutral" },
  DISABLED: { label: "Disabled", description: "Probes are not scheduled; history is retained", tone: "neutral" },
  AUTO_DISABLED: { label: "Auto-disabled", description: "Stopped after reaching its consecutive-failure threshold — re-enable resumes probing", tone: "warning" },
}

/** Observation outcome — MISSED means the monitor itself did not run a scheduled slot (coverage gap). */
export const CHECK_OUTCOME_META: Record<UrlCheckOutcome, Meta> = {
  SUCCESS: { label: "Success", description: "Response satisfied the success policy", tone: "success" },
  FAILURE: { label: "Failure", description: "Probe ran but failed or returned an unaccepted status", tone: "destructive" },
  MISSED: { label: "Missed", description: "Scheduled probe did not run — monitor-side coverage gap", tone: "warning" },
}

/** Human labels for normalized probe error reasons (outcome FAILURE/MISSED). */
export const CHECK_ERROR_TYPE_LABELS: Record<string, string> = {
  DNS: "DNS failure",
  CONNECT: "Connection failed",
  TLS: "TLS failure",
  TIMEOUT: "Timed out",
  HTTP_STATUS: "Unaccepted status",
  POLICY_BLOCKED: "Blocked by URL policy",
  AGENT_OFFLINE: "Agent offline",
  ABORTED: "Aborted",
  OTHER: "Other error",
}

/**
 * BOM dependency-scope badges (spec 073, UX-BOM-05). Tones are restricted to
 * neutral/brand/info — scope is descriptive metadata, never a severity.
 */
export const BOM_SCOPE_META: Record<BomScope, Meta> = {
  RUNTIME: { label: "Runtime", description: "Required for the component to run", tone: "brand" },
  DEV: { label: "Dev", description: "Development tooling, not shipped", tone: "neutral" },
  BUILD: { label: "Build", description: "Needed only to build the component", tone: "neutral" },
  TEST: { label: "Test", description: "Used by the test suite only", tone: "neutral" },
  SYSTEM: { label: "System", description: "Operating-system or platform package", tone: "info" },
  OPTIONAL: { label: "Optional", description: "Optional feature dependency", tone: "neutral" },
  BUNDLED: { label: "Bundled", description: "Vendored or shipped inside the artifact", tone: "info" },
  TRANSITIVE: { label: "Transitive", description: "Pulled in by another package, not declared", tone: "neutral" },
}

/** BOM evidence sources (UX-BOM-06) — where the importer observed the entry. */
export const BOM_EVIDENCE_META: Record<BomEvidenceSource, Meta> = {
  LOCK_FILE: { label: "Lockfile", description: "Resolved from a dependency lockfile", tone: "neutral" },
  MANIFEST_FILE: { label: "Manifest", description: "Declared in a package manifest", tone: "neutral" },
  SBOM_DOCUMENT: { label: "SBOM file", description: "Imported from an SBOM document", tone: "neutral" },
  IMAGE_LAYER: { label: "Image layer", description: "Reported by a container image's SBOM", tone: "neutral" },
  REGISTRY_API: { label: "Registry", description: "Reported by a registry or provider API", tone: "neutral" },
  VCS_ANALYSIS: { label: "Repository analysis", description: "Derived from the source repository", tone: "neutral" },
}

export const CHECK_AUTH_MODE_META: Record<UrlCheckAuthMode, { label: string; description: string }> = {
  NONE: { label: "None", description: "No authentication — public endpoints" },
  BASIC: { label: "Basic auth", description: "Authorization: Basic from a username/password credential" },
  BEARER: { label: "Bearer token", description: "Authorization: Bearer from a token credential" },
  CUSTOM_HEADERS: { label: "Custom headers", description: "Header names mapped to credential-held values" },
}

export const KIND_META: Record<CredentialKind, { label: string; description: string }> = {
  STORED: {
    label: "Stored in Componode",
    description: "Secret values are encrypted at rest and resolved on the hub. Values cannot be read back after saving.",
  },
  AGENT_MANAGED: {
    label: "Resolved on an Import Agent",
    description: "Holds references only. Values live on the agent host as environment variables or files.",
  },
}

/** Importer names an agent may be allowed to serve. Mirrors the compiled importer packages. */
export const IMPORTER_NAMES = ["github", "aws", "azure", "alibaba-cloud", "kubernetes", "openshift", "web-url", "api-url", "mcp-server", "docker"] as const

export const PROVIDER_META: Record<Provider, { label: string; short: string }> = {
  GITHUB: { label: "GitHub", short: "GH" },
  AWS: { label: "AWS", short: "AWS" },
  AZURE: { label: "Azure", short: "AZ" },
  GOOGLE_CLOUD: { label: "Google Cloud", short: "GCP" },
  ALIBABA_CLOUD: { label: "Alibaba Cloud", short: "ALI" },
  KUBERNETES: { label: "Kubernetes", short: "K8s" },
  OPENSHIFT: { label: "OpenShift", short: "OCP" },
  DOCKER: { label: "Docker", short: "DKR" },
  WEB_URL: { label: "Web URL", short: "WEB" },
  API_URL: { label: "API URL", short: "API" },
  MCP_SERVER: { label: "MCP server", short: "MCP" },
  OTHER: { label: "Other", short: "OTH" },
  // Package-registry providers (spec 075) — labels mirror
  // COMPONENT_PROVIDER_META in @componode/core.
  NPM: { label: "npm", short: "NPM" },
  PYPI: { label: "PyPI", short: "PyPI" },
  MAVEN: { label: "Maven", short: "MVN" },
  NUGET: { label: "NuGet", short: "NUG" },
  GOLANG: { label: "Go modules", short: "GO" },
  CARGO: { label: "Cargo", short: "CRG" },
  RUBYGEMS: { label: "RubyGems", short: "GEM" },
  PACKAGIST: { label: "Packagist", short: "PKG" },
  GHCR: { label: "GitHub Container Registry", short: "GHCR" },
  ECR: { label: "Amazon ECR", short: "ECR" },
  DEBIAN: { label: "Debian apt", short: "DEB" },
  RPM: { label: "RPM", short: "RPM" },
  ALPINE: { label: "Alpine apk", short: "APK" },
}

/**
 * Spec 075 / UX-LIB-03 — Provider filter option groups: *Platforms* (the
 * importer/endpoint providers) then *Package registries*, ordered per
 * `COMPONENT_PROVIDER_GROUPS`. Rendered as optgroups by FilterDef.
 */
export const PROVIDER_FILTER_GROUPS = (
  Object.keys(COMPONENT_PROVIDER_GROUPS) as (keyof typeof COMPONENT_PROVIDER_GROUPS)[]
).map((key) => ({
  label: COMPONENT_PROVIDER_GROUP_META[key].label,
  options: COMPONENT_PROVIDER_GROUPS[key].map((value) => ({
    value,
    label: PROVIDER_META[value as Provider]?.label ?? value,
  })),
}))

export const CATEGORY_LABELS: Record<string, string> = {
  ACCOUNT: "Account",
  COMPUTE: "Compute",
  SERVERLESS: "Serverless",
  CONTAINER: "Container",
  CONTAINER_ORCHESTRATION: "Orchestration",
  DATABASE: "Database",
  STORAGE: "Storage",
  NETWORK: "Network",
  QUEUE: "Queue",
  CDN: "CDN",
  DNS: "DNS",
  CERTIFICATE: "Certificate",
  SECRET: "Secret",
  KMS_KEY: "KMS key",
  IDENTITY: "Identity",
  OBSERVABILITY: "Observability",
  API: "API",
  MCP_SERVER: "MCP server",
  WEB_ENDPOINT: "Web endpoint",
  REPOSITORY: "Repository",
  PACKAGE_REGISTRY: "Package registry",
  DOCUMENTATION: "Documentation",
  IAC: "Infrastructure as code",
  JOB: "Job",
  LIBRARY: "Library",
}
