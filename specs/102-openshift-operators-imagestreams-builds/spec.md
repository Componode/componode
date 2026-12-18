# Feature Specification: OpenShift Operators, ImageStreams and BuildConfigs

**Feature Branch**: `102-openshift-operators-imagestreams-builds`

**Created**: 2026-12-18

**Status**: Shipped

**Input**: User description: "OpenShift importer follow-up (ADR-138, roadmap 'OpenShift follow-ups' item 1): import OpenShift Operators (OLM ClusterServiceVersions/Subscriptions), ImageStreams, and BuildConfigs as discovered assets with their relationships to existing OpenShift components (workloads, images, cluster), read-only via the existing ServiceAccount-token REST API. Follow existing OpenShift importer specs 097-101 conventions; update docs/importers/openshift.md and ADR-138 amendment as needed."

## Overview

The OpenShift importer inventories a cluster's Projects, workloads, Routes and volume claims (spec 097) and, behind opt-ins, reports their images, observed topology and TLS certificates (specs 098-101). Three kinds of OpenShift object that explain *where a workload came from and who keeps it running* are still invisible to the catalog:

- **Operators** — the Operator Lifecycle Manager objects (Subscriptions and ClusterServiceVersions) that install and upgrade platform software such as databases, service meshes and CI tooling.
- **ImageStreams** — the cluster's named, tracked image references that workloads and builds consume.
- **BuildConfigs** — the build definitions that produce images from source or from other images.

Today an administrator who asks "which operator manages this database?", "which workloads run an image that comes through this ImageStream?" or "which build produces this image?" must leave the catalog and query the cluster. Spec 097 recorded these kinds as explicitly *not imported* (ADR-138 decision 7); Amendment 3 item 6 left them for a follow-up.

This feature imports all three as read-only catalog assets behind a new opt-in, each with provider-reported relationships to the components the importer already yields. Nothing is inferred from names or labels: a relationship is reported only when the cluster's own objects state it.

## Clarifications

### Session 2026-12-18

- Q: Which OpenShift follow-up does this run deliver? → A: Operators / ImageStreams / BuildConfigs (the first listed in the roadmap). Hub-managed targets and the explicit registry credential remain separate roadmap specs.
- Q: Does this need new cluster permissions? → A: Yes, read-only `get`/`list` on the Operator Lifecycle Manager, image and build API groups. It is therefore opt-in, defaults off, and the guide's ClusterRole documents the addition separately.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Operators see which Operators run on the cluster and what they manage (Priority: P1)

An administrator enables the new option and sees each installed Operator as a component with its name, channel, installed version, catalog source and health. Opening a workload that an Operator owns shows that Operator as its manager.

**Why this priority**: Operators are the main way platform software reaches an OpenShift cluster and the most common "who owns this?" question during upgrades and incidents.

**Independent Test**: Run importer fixtures with a Subscription and its installed ClusterServiceVersion, a Subscription with no installed version yet, a ClusterServiceVersion that is failed or replacing, and workloads carrying an ownership reference to a ClusterServiceVersion; assert the imported assets and relationships.

**Acceptance Scenarios**:

1. **Given** the option on and a Subscription whose installed ClusterServiceVersion exists, **When** the run completes, **Then** one Operator component is imported carrying the package name, channel, catalog source, installed version and phase, with a stable identity across runs and version upgrades.
2. **Given** a Subscription that has not yet resolved an installed version, **When** the run completes, **Then** the Operator is still imported, marked as having no installed version, and no guessed version is shown.
3. **Given** a ClusterServiceVersion in a failed or replacing phase, **When** the run completes, **Then** the Operator's instance reports the corresponding error status rather than running.
4. **Given** a workload whose own ownership reference names a ClusterServiceVersion, **When** the run completes, **Then** the workload reports that Operator as its manager and the Operator's reverse view lists it.
5. **Given** an Operator that is uninstalled between runs, **When** a later run completes, **Then** the Operator and its relationships are retired per the core reconciliation contract.

---

### User Story 2 - Operators see ImageStreams and which workloads run their images (Priority: P1)

An administrator sees each ImageStream as a component listing its tags, and sees on a workload which ImageStream its running image came from.

**Why this priority**: Images that arrive through ImageStreams are the dominant way OpenShift workloads are promoted; without the ImageStream the workload's provenance stops at an opaque digest.

**Independent Test**: Fixtures with an ImageStream with several tags, a tag tracking an external registry, a tag with no resolved image, and workloads whose pod-reported image digest matches an ImageStream tag; assert assets and relationships.

**Acceptance Scenarios**:

1. **Given** the option on, **When** the run completes, **Then** every ImageStream in an included Project is imported once, with its tag names, per-tag source reference and current image digest.
2. **Given** a workload whose live pod reports an image digest that an imported ImageStream in the same Project has recorded for exactly one ImageStream, **When** the run completes, **Then** the workload reports a relationship to that ImageStream.
3. **Given** an image reference that matches more than one ImageStream or no ImageStream, **When** the run completes, **Then** no relationship is guessed for the ambiguous or unmatched reference.
4. **Given** a tag whose image is not yet resolved, **When** the run completes, **Then** the ImageStream is imported with that tag marked unresolved.

---

### User Story 3 - Operators see BuildConfigs and what they build from and into (Priority: P2)

An administrator sees each BuildConfig as a component, with its build strategy and trigger types, the source repository or base image it builds from, and the ImageStream tag it pushes to.

**Why this priority**: It completes the source-to-runtime chain (repository → build → ImageStream → workload) but depends on Story 2's ImageStream identity.

**Independent Test**: Fixtures with Source-to-Image, Docker and pipeline-strategy BuildConfigs, one pushing to an ImageStreamTag, one pushing to an external registry, one with a Git source, and one with none; assert assets and relationships.

**Acceptance Scenarios**:

1. **Given** a BuildConfig, **When** the run completes, **Then** it is imported with strategy, trigger types, output kind and its latest build number (no build runs or logs are read).
2. **Given** a BuildConfig whose output is an ImageStreamTag of an imported ImageStream, **When** the run completes, **Then** the BuildConfig reports a relationship to that ImageStream.
3. **Given** a BuildConfig whose source is a Git repository URL, **When** the run completes, **Then** it records that URL as a source reference in its details, exactly as declared but with any embedded credentials removed.
4. **Given** a BuildConfig whose strategy builds from another ImageStreamTag, **When** the run completes, **Then** it reports a relationship to that ImageStream.
5. **Given** a BuildConfig whose output is an external registry image, **When** the run completes, **Then** no ImageStream relationship is reported.

---

### User Story 4 - Everything stays safe, optional and fail-closed (Priority: P1)

An administrator can turn the option on without exposing secrets, and any unreadable or unrecognised data degrades visibly instead of corrupting the inventory.

**Why this priority**: The importer's trust model (ADR-138) forbids guessed facts, secret reads and partial authority.

**Independent Test**: Fixtures with forbidden or not-served API groups (OLM not installed, no image API), BuildConfigs containing secret references and webhook secrets, Git URLs with embedded credentials; assert markers, redaction and unchanged baseline output.

**Acceptance Scenarios**:

1. **Given** the option off, **When** runs complete, **Then** behaviour and output are exactly as before, with no added reads.
2. **Given** the option on and an API group that is not served (for example OLM is not installed), **When** the run completes, **Then** that kind is treated as authoritatively empty and a capability marker says so; the run does not fail.
3. **Given** the option on and a served API group the ServiceAccount is forbidden to read, **When** the run completes, **Then** the run fails with a clear permission message and nothing is retired, consistent with the inventory-kind rule of ADR-138 Amendment 1.
4. **Given** BuildConfig webhook secrets, build secrets, pull/push secret names, environment variables and build logs, **When** assets are emitted, **Then** none of them appears in any imported field.
5. **Given** the importer guide and ClusterRole, **When** the option is on, **Then** every request made is covered by the documented role, which adds only read verbs on the three API groups and still grants nothing on `secrets` or `configmaps`, and no write or `watch` verb.
6. **Given** Hub and Import Agent execution of the same configuration, **When** the run completes, **Then** both produce equivalent output.

### Edge Cases

- Operators installed cluster-wide appear as a ClusterServiceVersion copy in many Projects; they MUST be imported once (by Subscription/package identity), not once per copy.
- A Subscription whose catalog source is unavailable is imported with that fact recorded in the Operator's details (`catalogSourceHealthy: false`), not as a failure.
- An ImageStream in an excluded Project is neither imported nor used as a relationship target; a reference to it is left unrelated.
- The `openshift` Project holds platform ImageStreams; it is governed by the existing system-project filter (`includeSystemProjects`).
- A BuildConfig Git URL with userinfo (`https://user:token@host/repo.git`) is stored without the userinfo.
- A relationship target that was not yielded in the same run is never used (prior-run or other-Source components are ignored).
- A cluster without a Git source declared on a BuildConfig simply reports no source reference.

## Requirements *(mandatory)*

### Functional Requirements

#### Configuration and rollout

- **FR-001**: A new opt-in configuration option, default `false`, MUST enable import of Operators, ImageStreams and BuildConfigs. Existing configurations remain valid without migration.
- **FR-002**: When the option is off, the importer MUST NOT perform any read it did not perform before and its output MUST be unchanged.
- **FR-003**: Hub and Import Agent execution MUST produce equivalent output.

#### Inventory

- **FR-004**: Each Operator MUST be imported as one component per installed Subscription package, with a stable identity independent of version, carrying package name, channel, catalog source, installed version (when resolved) and phase. The catalog-source Project and every ClusterServiceVersion copy MUST NOT create duplicate components.
- **FR-005**: Each Operator MUST have one aggregate instance whose operational status derives from the ClusterServiceVersion phase (succeeded → running; failed/replacing/pending/deleting problems → error; absent installed version → stopped).
- **FR-006**: Each ImageStream in an included Project MUST be imported as one component carrying its tags, each tag's declared source reference, and the current image digest per tag when the cluster reports one.
- **FR-007**: Each BuildConfig in an included Project MUST be imported as one component carrying strategy type, trigger types, output kind, source kind and the latest build number.
- **FR-008**: ImageStreams and BuildConfigs MUST respect the existing Project include/exclude and system-Project filters. Operators are installed in system Projects by design (for example `openshift-operators`), so Subscriptions are exempt from the default system-Project exclusion but still honour explicit `projectInclude` / `projectExclude`.
- **FR-009**: Importing these kinds MUST NOT read, store or log secrets, webhook secrets, pull/push secret names, environment variables, build logs, or any ConfigMap/Secret content.

#### Relationships

- **FR-010**: A workload whose own `ownerReferences` name a ClusterServiceVersion MUST record that Operator as its manager in its details, and, when `importDeclaredEdges` is on, declare a catalog dependency edge to it; relationships MUST be reported only from ownership references the cluster states.
- **FR-011**: A workload MUST report a relationship to an ImageStream only when a live pod's reported image digest has been recorded (current or history) by exactly one imported ImageStream in the same Project. Ambiguous or unmatched digests MUST report nothing. (Matching by internal-registry reference text, and across Projects, is not performed; see research R4.)
- **FR-012**: A BuildConfig MUST report a relationship to its output ImageStream and to any ImageStream its strategy builds from, only when the reference names an ImageStream imported in the same run.
- **FR-013**: A BuildConfig MUST record its Git source URL in its details with any userinfo removed; no repository content, branch tips or commit history is read. (No repository component is yielded by this importer, so no catalog edge is declared for it.)
- **FR-014**: Relationship targets MUST resolve only against assets yielded in the same run and Source; nothing is inferred from names, labels or annotations.
- **FR-015**: Operators, ImageStreams, BuildConfigs and their relationships MUST NOT feed Product composition or Product health.

#### Failure behaviour

- **FR-016**: An API group that is not served MUST be treated as authoritatively empty and reported through a capability marker; a forbidden or incomplete read of a served group MUST fail the run without retiring anything (ADR-138 Amendment 1).
- **FR-017**: A relationship that cannot be definitively resolved MUST be omitted and MUST NOT make unrelated assets partial.

#### Access, surfaces and documentation

- **FR-018**: The documented ClusterRole MUST gain only `get`/`list` on the Operator Lifecycle Manager, image and build API groups, presented as an addition required only when the option is on; a coverage test MUST confirm every request is covered and no write or `watch` verb, `secrets` or `configmaps` access is present.
- **FR-019**: The importer's manifest and importer version MUST advance; `docs/importers/openshift.md`, the generated importer docs, ADR-138 (new amendment) and the roadmap MUST be updated in the same change; the "not imported" statements in the guide and ADR-138 MUST be corrected.
- **FR-020**: Catalog UI and API surfaces MUST render the new components and relationships through existing screens; no backend schema, endpoint or core contract change is introduced unless the plan finds an existing contract cannot carry them, in which case it is ratified by ADR.

### Key Entities

- **Operator component**: an installed OLM package on the cluster (category and resource type decided in planning), with one aggregate instance.
- **ImageStream component**: a named set of tracked image tags within a Project.
- **BuildConfig component**: a build definition within a Project.
- **Manager / image / build / source relationships**: provider-reported, Source-scoped facts linking the above to workloads, ImageStreams and repositories already in the run.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With the option on, 100% of installed Operators, ImageStreams and BuildConfigs in included scope appear in the catalog after one completed run, with no duplicate per ClusterServiceVersion copy.
- **SC-002**: An administrator can answer "which operator manages this workload?" and "which workloads run images from this ImageStream?" from the catalog in a single view each.
- **SC-003**: Zero guessed relationships: across fixtures with ambiguous, unmatched and out-of-scope references, no relationship is reported that the cluster's objects do not state.
- **SC-004**: Zero secrets or credentials in any imported field across fixtures containing webhook secrets, build secrets and credentialed Git URLs.
- **SC-005**: With the option off, output is byte-for-byte unchanged.
- **SC-006**: A cluster without OLM installed imports successfully with a marker, and a forbidden served group fails the run with no data retired.
- **SC-007**: An administrator can find what the option reads, the extra permissions required and the exclusions from the guide alone, without reading source or ADRs.

## Assumptions

- Operators are identified through Subscriptions (what an administrator installs); the ClusterServiceVersion supplies installed version and phase. Operators installed without a Subscription are not imported (they are not administratively declared packages).
- Only `get`/`list` verbs on `operators.coreos.com`, `image.openshift.io` and `build.openshift.io` are used; individual Build runs are never read (only the BuildConfig's own latest build number).
- Catalog dependency edges for these relationships reuse the existing `importDeclaredEdges` consent (edges are added without review and can be hidden); with it off, the same facts appear in component details only.
- ImageStream matching uses the image digest already reported by pods for the spec 098 image mapping; no registry is contacted by this feature.
- Component categories and resource types for the three kinds, their identities, and whether relationships use existing discovered-relationship types or the observed-topology carrier, are decisions for the plan, ratified in an ADR-138 amendment.
- Hub-managed OpenShift targets and an explicit registry credential remain separate roadmap specs and out of scope.
- Individual Builds, ImageStreamImages, Operator catalogs (CatalogSources, OperatorGroups, InstallPlans) and Operator-provided custom resources are out of scope.
