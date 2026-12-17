# Feature Specification: OpenShift importer (inventory)

**Feature Branch**: `097-openshift-importer`

**Created**: 2026-12-17

**Status**: Shipped

**Input**: User description: "Add a read-only OpenShift importer — first spec, inventory only — as ratified in ADR-138 (research: `researches/openshift-importer_research.md`). A catalog owner connects an OpenShift cluster from the Hub or an Import Agent and gets the cluster, its Projects, workloads, Routes and storage claims as Components, grouped by cluster and by Project. SBOM, declared edges, observed topology, Route TLS tracking, Operators, ImageStreams and BuildConfigs are follow-up specs."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See an OpenShift cluster's applications in the catalog (Priority: P1)

A catalog owner adds an OpenShift importer configuration for a cluster, supplies a read-only ServiceAccount token, and runs it. The catalog gains a Component for the cluster, one per included Project, one per workload (Deployments, DeploymentConfigs, StatefulSets, DaemonSets, CronJobs), one per Route, and one per persistent volume claim. Each workload shows a single Instance summarizing its replicas and operational status.

**Why this priority**: Without inventory nothing else about the importer has value; this alone lets an owner attach real OpenShift workloads to Digital Products.

**Independent Test**: Run an import against a cluster with a known set of Projects and workloads; verify each expected Component exists with the right category, provider and resource type, and each workload has exactly one Instance whose status matches its replica availability.

**Acceptance Scenarios**:

1. **Given** a reachable cluster with included Projects containing workloads, Routes and claims, **When** the importer runs, **Then** the catalog contains one Cluster Component, one Project Component per included Project, and one Component per workload, Route and claim, all with provider OpenShift.
2. **Given** a workload with all desired replicas ready, **When** the importer runs, **Then** its single Instance is `RUNNING`; scaled to zero it is `STOPPED`; with no ready replicas, or only some ready while the controller reports it unavailable or its rollout failed, it is `ERROR` (a partially ready workload mid-rollout stays `RUNNING`).
3. **Given** a DeploymentConfig, **When** the importer runs, **Then** it is imported and flagged as deprecated in its details.
4. **Given** a Route, **When** the importer runs, **Then** the Component's URL is the Route's host.
5. **Given** a persistent volume claim, **When** the importer runs, **Then** only metadata is recorded — never volume contents.
6. **Given** pods exist for a workload, **When** the importer runs, **Then** no Instance is created per pod.
7. **Given** a Secret or ConfigMap exists in an included Project, **When** the importer runs, **Then** nothing about it is requested, stored or logged.

---

### User Story 2 - Connect clusters securely from the Hub or an Import Agent (Priority: P1)

A catalog owner configures the cluster's API address, stores a ServiceAccount token (and optionally a CA bundle) as credentials, then runs the importer from the Hub, or from an Import Agent when the cluster is not reachable from the Hub. The setup guide gives a minimal read-only role to create in the cluster.

**Why this priority**: Most clusters are private; without the Agent path and a safe credential model the importer cannot be adopted.

**Independent Test**: Run the same configuration through the Hub and through an Agent against the same cluster state; both produce equivalent catalog results. Attempt a connection to a server with an untrusted certificate and no CA bundle; the run fails with a clear message rather than skipping verification.

**Acceptance Scenarios**:

1. **Given** a cluster whose certificate chains to a supplied CA bundle, **When** the importer runs, **Then** the connection succeeds.
2. **Given** a cluster with an untrusted certificate and no matching CA, **When** the importer runs, **Then** the run fails and no option exists to skip verification.
3. **Given** a token that lacks permission to list an inventory kind (Projects, workloads, Routes or claims), **When** the importer runs, **Then** the run fails with a message naming the kind and the missing permission, and the catalog's existing inventory is left untouched.
3a. **Given** a cluster that does not serve an API group (for example Routes or DeploymentConfigs on a plain Kubernetes cluster), **When** the importer runs, **Then** that kind is treated as empty, reported as unavailable, and the run completes.
3b. **Given** a token that cannot read the cluster version or infrastructure details, **When** the importer runs, **Then** identity falls back, the Cluster Component is still emitted with fewer facts, and the run completes.
4. **Given** any run, **When** logs, errors, run history and stored raw configuration are inspected, **Then** the token and any response body are absent.
5. **Given** the same configuration run by the Hub and by an Import Agent, **Then** results are equivalent.

---

### User Story 3 - Stable identity across URL changes (Priority: P1)

An owner whose cluster API address changes (re-fronted, renamed or moved behind a new DNS name) re-points the target. The catalog treats it as the same cluster: no Components are duplicated or retired.

**Why this priority**: Identity drives reconciliation; a wrong identity duplicates or retires an entire cluster's inventory.

**Independent Test**: Run, change the target address to the same cluster at a new URL, run again; verify Components are unchanged and none are duplicated or retired.

**Acceptance Scenarios**:

1. **Given** a cluster that exposes a unique cluster ID, **When** the importer runs, **Then** the Source identity is that ID and every Component's identity is qualified by it.
2. **Given** a cluster whose ID cannot be read, **When** the importer runs, **Then** identity falls back to an admin-supplied source key when set, then to the canonical API address (the endpoint is always configured, so identity is always available).
3. **Given** two clusters with identically named Projects and workloads, **When** both are imported, **Then** no Components collide.

---

### User Story 4 - Group and label what was found (Priority: P2)

Imported Components are grouped automatically: one group per cluster and one application group per included Project. Each workload's environment is derived from a configurable label with an explicit value map; anything unmapped is `OTHER`. Platform Projects are excluded unless requested, and an owner can include or exclude Projects by pattern.

**Why this priority**: The inventory is useful ungrouped, but groups and environments make it navigable and usable for products at scale.

**Independent Test**: Import a cluster with labelled and unlabelled workloads and with platform Projects; verify groups, environments and exclusions.

**Acceptance Scenarios**:

1. **Given** automatic grouping on (default), **When** a run completes, **Then** a cluster group exists and each included Project has an application group containing its workloads, Routes, claims and Project Component.
2. **Given** grouping turned off, **When** a run completes, **Then** existing automatic groups are frozen as they are.
3. **Given** a workload label whose value is in the environment map, **When** the importer runs, **Then** its Instance has the mapped environment; a Project-level label is used when the workload has none; otherwise `OTHER`.
4. **Given** Project names that look like environments (for example ending in `-prod`), **Then** names are never parsed to infer environment.
5. **Given** default settings, **When** the importer runs, **Then** `openshift-*`, `kube-*` and `default` Projects are skipped but the Cluster Component is still emitted; turning on platform Projects includes them.
6. **Given** include and exclude patterns, **When** the importer runs, **Then** only matching Projects are imported, with exclusion winning on overlap.

---

### User Story 5 - Understand and operate the importer from the docs (Priority: P2)

A new user can set up, configure, troubleshoot and restrict the importer using only the OpenShift importer guide and the shared guides.

**Why this priority**: Every importer must ship a complete setup guide, and the read-only role must be documented for security review.

**Independent Test**: Follow the guide on a fresh cluster to a successful first import.

**Acceptance Scenarios**:

1. **Given** the OpenShift guide, **Then** it covers what is imported and not imported, cluster-side setup, a minimal read-only role with `list` on exactly the inventoried resources and nothing on secrets, credentials, every config field, and common failures.
2. **Given** the docs site, **Then** the guide is reachable from the sidebar and generated contract regions are current.

---

### Edge Cases

- The cluster version or infrastructure object is forbidden or absent: identity falls back and the Cluster Component is still emitted with fewer facts.
- The Project list or a workload, Route or claim list is forbidden: the run fails (a completed run would otherwise retire everything it did not report).
- An API group is not served (for example no DeploymentConfig or Route API on a plain Kubernetes cluster): that kind is empty and reported unavailable; the run continues.
- A very large cluster: listing is paginated, bounded, and proportional to workloads, not pods.
- A Project is deleted between runs: its Components retire through normal source-scoped reconciliation, and its application group follows.
- A Component reported by two Sources stays active while either reports it.
- A workload Component present in a Project excluded on a later run retires like any removed asset.
- Cluster-scoped objects carry no Project segment in their identity.
- A continued page token expires or a page is truncated mid-listing: the run fails instead of reporting a partial inventory as complete.
- A Route host is shared or empty: the Route is still imported; its URL is omitted when no host exists.
- A DeploymentConfig and a Deployment with the same name in one Project are distinct Components.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The catalog MUST gain an `openshift` importer as a new, self-contained importer; the existing Kubernetes importer MUST be unchanged.
- **FR-002**: `OPENSHIFT` MUST be a valid Component provider everywhere providers are enumerated, including storage constraints, and existing data MUST remain valid.
- **FR-003**: The importer MUST be read-only: it MUST only list resources and MUST NOT watch, create, modify or delete anything in the cluster.
- **FR-004**: Listing MUST be paginated and bounded; the importer MUST NOT depend on a command-line client or on a cluster SDK.
- **FR-005**: The importer MUST run on the Hub or an Import Agent with the cluster's API address in its configuration (https only, no embedded credentials, redirects never followed) and the ServiceAccount token and optional CA bundle held as credentials; the token MUST be sent only to the configured host; results MUST be equivalent on both executors.
- **FR-006**: TLS verification MUST always be enforced; there MUST be no option to skip it; a custom CA bundle MUST be supported.
- **FR-007**: The importer MUST NOT request, store or log Secrets or ConfigMap contents, and MUST NOT include the token or response bodies in logs, errors, run history or stored raw configuration.
- **FR-008**: The importer MUST report the cluster's unique ID as its Source identity, falling back to an admin-supplied source key when set, then the canonical API address.
- **FR-009**: Component identity MUST be `{clusterId}::{project}:{kind}/{name}`, with cluster-scoped objects omitting the Project segment; the identity prefix MUST follow the actual Source identity used.
- **FR-010**: The importer MUST import: the Cluster and each included Project as container-orchestration Components; Deployments, DeploymentConfigs, StatefulSets, DaemonSets and CronJobs as container Components with the Kind as resource type; Routes as network Components; persistent volume claims as storage Components with metadata only.
- **FR-011**: DeploymentConfigs MUST be flagged deprecated in their details.
- **FR-012**: Each workload MUST have exactly one Instance carrying bounded facts (desired and ready replicas, image references and digests, rollout strategy, conditions summary); individual pods MUST NOT become Instances.
- **FR-013**: Instance status MUST be `RUNNING` when all desired replicas are ready, `STOPPED` when scaled to zero, and `ERROR` when replicas are unavailable or a rollout failed.
- **FR-014**: A Route Component's URL MUST be the Route host when present.
- **FR-015**: Environment MUST be derived from a configurable label (default `environment`) through a configurable value map, read from the workload then its Project, falling back to `OTHER`; Project names MUST NOT be parsed.
- **FR-016**: Projects MUST be filterable by include and exclude patterns; `openshift-*`, `kube-*` and `default` MUST be excluded unless platform Projects are enabled with the `includeSystemProjects` setting (an include pattern alone does not override this); the Cluster Component MUST always be emitted.
- **FR-017**: With automatic grouping on (default) the importer MUST get one source group per cluster and one application group per included Project, following the existing auto-group rules; turning it off MUST freeze existing groups.
- **FR-018**: An API group that is not served MUST be treated as empty and reported through capability markers; a forbidden or incompletely listed inventory kind MUST fail the run with a non-secret message and MUST NOT retire existing inventory; enrichment that gates no Component (cluster version, infrastructure facts) MUST degrade through capability markers instead of failing the run.
- **FR-019**: The Component taxonomy, vocabulary, ADRs and indexes MUST reflect the importer, and the amended ADRs MUST carry back-pointers.
- **FR-020**: `docs/importers/openshift.md` MUST exist with the content required by Story 5, be linked from the sidebar, and its generated regions MUST be current; the importer count in documentation MUST be updated and the roadmap MUST list the follow-up capabilities.
- **FR-021**: Backend and Import Agent MUST register the importer so both executors run the same importer set.
- **FR-022**: Out of scope and MUST NOT be imported in this feature: Services, Pods, Jobs, ConfigMaps, Secrets, ImageStreams, BuildConfigs, Builds, Operators and ClusterOperators; no SBOM, declared edges, topology or certificate tracking.
- **FR-023**: Browser coverage MUST exercise creating and running an OpenShift configuration and browsing the resulting Components and groups.

### Key Entities

- **OpenShift cluster Source**: the ImporterSource for one cluster, identified by its cluster ID.
- **Cluster Component**: one per Source; carries bounded cluster facts (version, platform).
- **OpenShift Project Component**: one per included Project; also the boundary for its application group.
- **Workload Component and Instance**: one Component per workload, one aggregate Instance summarizing replicas.
- **Route Component**: the exposed host of a workload.
- **Volume claim Component**: metadata-only storage Component.
- **Auto groups**: one cluster group and one application group per Project.
- **OpenShift connection**: the configured API address plus stored token and optional CA, used identically by the Hub and an Agent.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After one run against a reference cluster, 100% of included Projects, supported workloads, Routes and claims appear as Components with correct category and provider, and every workload has exactly one Instance.
- **SC-002**: Re-running against an unchanged cluster produces no new, duplicated or retired Components.
- **SC-003**: Re-pointing a configuration at the same cluster's new address produces zero duplicated or retired Components.
- **SC-004**: With default settings, zero platform-Project Components are imported while the Cluster Component is present.
- **SC-005**: No Secret or ConfigMap data and no credential value appears anywhere in logs, run history, errors or stored raw configuration across all runs, including failing ones.
- **SC-006**: A run against a cluster that does not serve Routes or DeploymentConfigs completes with those kinds reported unavailable, and a run whose token cannot list an inventory kind fails without retiring a single existing Component.
- **SC-007**: A new user reaches a first successful import using only the OpenShift guide.
- **SC-008**: Hub and Import Agent runs against the same cluster state yield equivalent catalog results.

## Assumptions

- Decisions in ADR-138 are final; this spec does not reopen them.
- Supported clusters are current Red Hat–supported OpenShift 4.x releases; 4.12 is a best-effort API-compatibility floor, not a support claim.
- Cluster access is by a ServiceAccount token; user and OAuth login flows are out of scope.
- The connection is carried in the importer configuration, not a managed target registry (ADR-138 Amendment 1); a managed OpenShift target registry is a follow-up spec.
- CronJobs have no replicas: their Instance is `STOPPED` when the CronJob is suspended and `RUNNING` otherwise; DaemonSet "desired" means the number of nodes scheduled for it.
- The Kubernetes importer remains a scaffold; consolidating it with this importer is future work.
- Importer manifest version bumps for other importers are not part of this work.
- Follow-up specs: SBOM and declared edges; observed topology; Route TLS tracking; Operators, ImageStreams and BuildConfigs.
