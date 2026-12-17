# Feature Specification: OpenShift Observed Topology — opt-in Route exposure of workloads

**Feature Branch**: `099-openshift-observed-topology`

**Created**: 2026-12-17

**Status**: Shipped

**Input**: User description: "OpenShift observed topology carrier: make importer-openshift the next observed-topology carrier (ADR-136, following spec 092 Docker) behind a per-config opt-in, reporting Route → Service → workload relationships as provider-reported, fail-closed, instance-level topology claims, with the existing Component Topology tab and Product Supporting-infrastructure UI rendering them. This is the first OpenShift follow-up listed in ADR-138 and docs/roadmap.md."

## Overview

The OpenShift importer already inventories a cluster's workloads and its Routes, but the catalog cannot say which workloads a Route actually fronts. Operators see a Route component with a host and a target Service name, and a workload component with images and replicas, and must work out the connection themselves by reading Services and label selectors in the cluster.

This feature makes the OpenShift importer an observed-topology carrier (ADR-136), after Docker. Behind a per-configuration opt-in, each workload's aggregate instance reports the Routes that currently reach it: a Route names one or more Services as backends, a Service selects running pods by label, and those pods belong to a workload. The importer follows that chain exactly as the cluster defines it and reports the result as an `ATTACHED_TO` fact from the workload instance to the Route component. The existing Component **Topology** tab and Product **Supporting infrastructure** disclosure render these facts without change.

Services are used only to resolve the chain; they do not become catalog components. The feature does not infer reachability from names, ports, annotations, or traffic, does not report storage mounts or cluster placement, and does not change the observed-topology core, its read API, or its UI.

## Clarifications

### Session 2026-12-17

- Q: Should a Route's Service be resolved to workloads by matching the Service selector against live pod labels or against declared pod-template labels? → A: Live pod labels, with pods mapped to workloads through owner references; a workload scaled to zero reports an empty set.
- Q: Should a workload's Route attachment reuse the existing `ATTACHED_TO` relation or add a new relation kind? → A: Reuse `ATTACHED_TO` (workload instance → Route component); no core, API, or UI change, with an ADR-136 amendment extending the meaning to Route exposure.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Operators opt in and see which Routes front each workload (Priority: P1)

An administrator enables observed topology on one OpenShift importer configuration. After the next completed run, each workload that is currently behind a Route shows that Route in its Topology tab, and the Route component's Topology tab lists the workloads it fronts. Configurations that are not opted in are unchanged.

**Why this priority**: This is the whole user value — turning separately imported Routes and workloads into a trustworthy "what is exposed, and by what" answer — and the opt-in makes rollout safe.

**Independent Test**: Run OpenShift importer fixtures with the option off and on, covering a Route with one backend Service, a Route with multiple backends, a Service selecting several workloads, repeated runs, and a disabled configuration. Delivers correct workload-to-Route facts with per-configuration rollout control.

**Acceptance Scenarios**:

1. **Given** a configuration without the opt-in, **When** a run completes, **Then** workload instances carry no authoritative topology, no new topology writes occur, and ordinary inventory is unchanged.
2. **Given** the opt-in enabled, a Route whose backend Service selects running pods owned by one Deployment, **When** the run completes, **Then** that Deployment's aggregate instance reports exactly one attachment to that Route.
3. **Given** a Route with a primary backend and an alternate backend (two Services), each fronting a different workload, **When** the run completes, **Then** each workload reports an attachment to the Route.
4. **Given** one Service whose selector matches pods owned by two workloads, **When** the run completes, **Then** both workloads report an attachment to the Route.
5. **Given** one workload behind two Routes, **When** the run completes, **Then** its instance reports two distinguishable attachments.
6. **Given** an unchanged arrangement reported again by the same Source, **When** a later completed run finishes, **Then** the facts are re-reported so last-observed provenance refreshes without duplicate claims.
7. **Given** a Route is removed, repointed to another Service, or the Service selector changes, **When** a later completed run finishes, **Then** the affected workload reports its new complete set and the stale attachment is retired.
8. **Given** a workload that no Route reaches, **When** the opt-in run completes, **Then** its instance reports an empty authoritative set so any earlier attachment clears.
9. **Given** the opt-in is later disabled, **When** runs complete, **Then** no new writes occur and existing rows follow the core's hidden-but-preserved semantics instead of being erased.

---

### User Story 2 - Anything not explicitly resolvable is never reported (Priority: P1)

An operator inspecting a workload's topology can trust that every attachment follows the cluster's own Route → Service → pod → workload definitions, resolved entirely inside the current run. Facts the cluster does not define, or that cannot be resolved without guessing, are absent rather than inferred.

**Why this priority**: Topology credibility depends on fail-closed admission; a small accurate set beats a richer set contaminated by guesses.

**Independent Test**: Exercise fixtures with Services lacking selectors, `ExternalName` Services, Routes pointing at missing Services, zero-weight backends, pods owned by controllers outside the inventory, unreadable pod or Service lists, and name coincidences. Only definable facts are emitted, and a workload never gets a partial authoritative set.

**Acceptance Scenarios**:

1. **Given** a Service with no selector (or an `ExternalName` Service), **When** topology is emitted, **Then** it selects nothing and produces no attachment.
2. **Given** a Route whose backend names a Service that does not exist in the Route's Project, **When** topology is emitted, **Then** no attachment is produced and no workload's set is marked incomplete by that alone.
3. **Given** a workload and a Route or Service that merely share a name, label values, or a host fragment, **When** topology is emitted, **Then** no attachment is produced — only the selector and ownership chain counts.
4. **Given** a backend with weight zero, **When** topology is emitted, **Then** it produces no attachment because the Route sends it no traffic.
5. **Given** a Service-selected pod owned by something that is not an inventoried workload (a bare Pod, a Job without a CronJob, an unsupported controller), **When** topology is emitted, **Then** that pod contributes nothing and does not make other workloads' sets partial.
6. **Given** the pod, controller, or Service list for a Project is forbidden, unserved, or cannot be completed, **When** the opt-in run completes, **Then** the run does not fail, no inventory is retired, the affected workloads in that Project omit topology entirely (keeping prior claims) and a capability marker explains why.
7. **Given** a Route component that exists in the catalog from an earlier run or another Source but was not yielded by this run, **When** targets resolve, **Then** it is never used as a target.
8. **Given** pods that are terminated or being deleted, **When** topology is emitted, **Then** they do not by themselves create an attachment.

---

### User Story 3 - Administrators understand and control the rollout and its new access (Priority: P2)

An administrator can find the topology option when configuring an OpenShift importer, understand what it reads and reports before enabling it, grant the extra read-only access it needs, and later turn it off without confusing that with deleting inventory.

**Why this priority**: The opt-in needs read access to Services that the importer never asked for before; unclear copy would stall adoption or cause surprise permission requests.

**Independent Test**: Walk a new administrator through the configuration form and importer guide, toggle the option on and off, and run against a ServiceAccount with and without the added permission. Delivers safe adoption without reading source code or ADRs.

**Acceptance Scenarios**:

1. **Given** the OpenShift importer create/edit experience, **When** collection options are shown, **Then** observed topology appears as an explicit boolean defaulting to off with accurate help text.
2. **Given** the strict configuration schema, **When** a non-boolean value is submitted, **Then** validation rejects it rather than treating it as enabled; existing configurations remain valid and topology-off with no migration.
3. **Given** the importer guide, **When** an administrator reads the topology section, **Then** it states the default, the single relation reported and its direction, the resolution chain, the exclusions, the permission added to the documented ClusterRole, and the effect of disabling.
4. **Given** the topology option enabled without the added Service read permission, **When** the run completes, **Then** the run succeeds, inventory is unaffected, workloads omit topology and the capability marker names the missing permission without echoing cluster error bodies.
5. **Given** Hub and Import Agent execution of the same configuration, **When** the run completes, **Then** both produce equivalent topology.

---

### User Story 4 - Existing surfaces and contracts stay stable (Priority: P3)

Operators who never enable the option see no change. Component and Product topology views show OpenShift attachments through the same read and presentation paths used for Docker facts, with factual wording and honest empty, hidden, and unavailable states.

**Why this priority**: The first OpenShift emission must not weaken the observed-topology invariants or force changes to shared surfaces.

**Independent Test**: Run opt-off fixtures and non-OpenShift importer regression suites, then open a workload Component, its Route Component, and a Product depending on the workload with the option on.

**Acceptance Scenarios**:

1. **Given** configurations without the opt-in, **When** runs complete, **Then** components, instances, memberships, groups, pod-image SBOMs, and declared edges behave exactly as before.
2. **Given** an attachment from a workload instance to a Route, **When** a user opens the workload's Topology tab, **Then** the Route appears as an attachment with provenance, and **When** the user opens the Route's Topology tab, **Then** the workload appears under observed workloads.
3. **Given** a Product that depends on the workload, **When** a user expands its Supporting infrastructure disclosure, **Then** the Route appears as a distinct supporting target with the same factual copy and count rules as other attachments.
4. **Given** topology claims from OpenShift, **When** catalog dependency edges, Product hierarchy, or Product health are evaluated, **Then** none consume or reinterpret them.
5. **Given** the feature is complete, **When** a user looks for new topology authoring, graph, traversal, suppression, or alerting, **Then** none exists.

---

### Edge Cases

- A Service's selector matches pods in the Project owned by both an old and a new controller during a rollout; both resolve to the same workload and collapse to one attachment.
- A DeploymentConfig and a Deployment with the same app label both back a Service during migration; both workloads report the attachment.
- A workload scaled to zero has no running pods; with the opt-in it reports an empty set (nothing currently backs the Route through it), not a stale attachment.
- A Route's Project is excluded by the Project filters; neither it nor its workloads are in the run, so nothing is reported and nothing is guessed.
- A Route with `to.kind` other than `Service` is not resolved.
- A Service selecting pods from a StatefulSet and a DaemonSet in the same Project reports both.
- A pod is selected by several Services each fronted by different Routes; the workload reports every Route reached.
- A cluster without the Route API (not served) yields no Routes and therefore no attachments; the existing availability marker remains.
- A workload instance disappears from the authoritative inventory; its claims delete per the core contract regardless of visibility or the option.
- A Route is hidden by Project filters in one Source but the same logical Route exists under another Source; provenance stays Source-independent under the core claim model.
- Enabling the option must not cause the importer to read Secrets, ConfigMaps, pod environment, annotations, Service cluster IPs or endpoints, Route TLS key material or certificates, or any write or watch verb.

## Requirements *(mandatory)*

### Functional Requirements

#### Configuration and rollout

- **FR-001**: The OpenShift importer configuration MUST include an optional `importObservedTopology` boolean defaulting to `false`, accepted by the strict schema without weakening rejection of unknown fields.
- **FR-002**: When the option is absent or false, workload instances MUST omit `observedTopology` entirely and the importer MUST NOT read the additional resources this feature requires; no new topology writes occur.
- **FR-003**: When the option is true, each workload aggregate instance MUST report `observedTopology` as an authoritative complete set whenever the full resolution chain for that workload's Project could be read; an empty set is authoritative and clears prior claims.
- **FR-004**: When any resource required to resolve a Project's chain cannot be read completely, every workload instance in that Project MUST omit `observedTopology` entirely rather than report a partial set, so prior claims are preserved.
- **FR-005**: Existing configurations MUST remain valid without migration and default to topology-off.
- **FR-006**: The ordinary OpenShift importer create/edit experience MUST expose the option as a boolean control with accurate help text, defaulting to off.
- **FR-007**: Hub and Import Agent execution MUST apply identical emission rules and produce equivalent topology for equivalent cluster state.

#### Emission

- **FR-008**: The only relation reported MUST be `ATTACHED_TO`, from a workload aggregate instance to the Route component that reaches it. No `RUNS_ON` or `MOUNTS` entries are emitted by this feature.
- **FR-009**: A workload MUST be reported as attached to a Route only when all of the following hold in the same run: the Route names a Service in its own Project as a backend; that Service has a non-empty label selector; at least one live pod in that Project matches the selector; and that pod is owned, through the same ownership chain used for pod-image mapping, by that workload.
- **FR-010**: Primary and alternate Route backends MUST all be considered, except a backend with weight zero, which receives no traffic and MUST NOT be reported.
- **FR-011**: Services with no selector, `ExternalName` Services, and Route backends whose kind is not `Service` MUST resolve to nothing.
- **FR-012**: Pods that are terminated (finished) or being deleted MUST NOT create an attachment; readiness MUST NOT gate the fact (readiness is operational status, not topology).
- **FR-013**: Pods whose ownership does not resolve to an inventoried workload MUST contribute nothing and MUST NOT make any workload's set partial.
- **FR-014**: Targets MUST resolve only against Route assets yielded by the same run and Source. Cross-run, cross-Source, catalog-existing-but-not-yielded, and manually created targets MUST NOT be used.
- **FR-015**: Matching MUST use exact Kubernetes label-selector semantics and exact provider-native references; matching by name, host, annotation, port, or traffic MUST NOT be used.
- **FR-016**: Duplicates (the same Route reached through several Services or pods) MUST collapse to one entry; the importer MUST NOT rely on duplicates for meaning.
- **FR-017**: Services MUST NOT become catalog components, instances, memberships, or group members as part of this feature.

#### Access, failure policy, and minimization

- **FR-018**: The additional read access required MUST be limited to read-only `list` on Services (plus the pod and controller reads already defined for pod-image mapping), requested only when the option is on, with nothing on `secrets` or `configmaps` and no write or `watch` verb.
- **FR-019**: A forbidden, unserved, or incomplete read of Services, pods, or controllers MUST NOT fail the run or retire any inventory; it MUST degrade to a capability marker per ADR-138 Amendment 3's enrichment policy and FR-004. Authentication and TLS failures continue to fail the run.
- **FR-020**: When pod-image SBOM collection and observed topology are both enabled, pod and controller data MUST be read once per run and shared.
- **FR-021**: Emission MUST NOT read, store, or emit pod environment, pod IPs, Service cluster IPs or endpoint addresses, annotations, Route TLS certificates or keys, or any Secret or ConfigMap content; capability markers and errors MUST NOT echo cluster error bodies or tokens.
- **FR-022**: The additional reads MUST be bounded to the Projects the inventory already selected and run within the importer's existing request, pagination, and concurrency limits.

#### Compatibility and non-goals

- **FR-023**: The feature MUST NOT change the observed-topology persistence model, visibility rules, reconciliation semantics, read API, Component relationships payload, Product hierarchy or health, BOM behavior, declared-edge behavior, source lifecycle, or auto-grouping.
- **FR-024**: Existing Component Topology and Product Supporting-infrastructure surfaces MUST present OpenShift attachments through their current read paths with factual wording; no new UI surface, authoring, suppression, history, traversal, alerting, or security scanning is added.
- **FR-025**: The durable decision records MUST be amended in the same change (the OpenShift importer ADR and the observed-topology ADR, including the carrier list and the meaning of an attachment to a Route) so the opt-in, the resolution chain, the failure policy, and the added permission do not live only in the spec.
- **FR-026**: The OpenShift importer guide and its generated contract region MUST document the option, resolution chain, exclusions, failure markers, and the added ClusterRole permission, and a test MUST verify every request the importer makes with the option on is covered by the documented ClusterRole.
- **FR-027**: Tests MUST exercise the enforceable importer contract for every topology-carrying asset, cover Hub and remote-agent ingestion where behavior could diverge, and include end-to-end coverage of the Topology tab and Product disclosure for the changed surface.

### Key Entities *(include if feature involves data)*

- **OpenShift importer configuration**: carries the `importObservedTopology` opt-in; controls emission and visibility, and is not itself a topology entity.
- **Workload aggregate instance**: the topology subject (Deployment, DeploymentConfig, StatefulSet, DaemonSet, CronJob), already one instance per workload.
- **Route component**: the topology target, an existing same-run network component.
- **Service (resolution only)**: a cluster object read to connect a Route to pods; never a catalog entity.
- **Topology claim**: the core-persisted current observed fact created from a valid declaration; unchanged by this feature.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In representative opt-in runs, 100% of reported workload-to-Route attachments follow Route backend → Service selector → live pod → owning workload as defined by the cluster, and zero attachments come from names, labels coincidence, annotations, ports, or traffic.
- **SC-002**: In representative opt-off runs, 100% of OpenShift workload instances omit topology, the importer makes no additional cluster reads, and inventory outcomes are identical to before.
- **SC-003**: In fixtures with selector-less Services, missing Services, zero-weight backends, unowned pods, and unreadable Service/pod/controller lists, zero unsupported attachments are emitted and zero workloads receive a partial authoritative set.
- **SC-004**: A failure to read Services, pods, or controllers never fails a run or retires inventory, and always leaves a capability marker an administrator can act on.
- **SC-005**: An administrator can locate the option, its reported relation, its extra permission, and its disable behavior in the form help and guide on the first attempt without reading source code.
- **SC-006**: Hub and Import Agent executions of equivalent opt-in fixtures produce equivalent topology in 100% of tested cases.
- **SC-007**: A user opening a workload or Route Component and a dependent Product's Supporting infrastructure sees the attachment, its provenance, and honest empty/hidden states with no UI changes to those surfaces.

## Assumptions

- The relation is `ATTACHED_TO` from the workload instance to the Route component: the core's attachment relation applies to any network-category component, and Route is the importer's network component. This extends the meaning of "attaches to a network" in ADR-136 to cover Route exposure and is ratified by amendment in this change. Confirmed in clarification (Session 2026-12-17): no new relation kind.
- The evidence basis is the cluster's observed state — a Service's selector matched against live pod labels, with pods mapped to workloads through owner references — rather than a Service selector matched against the workload's declared pod-template labels. Declared template labels miss labels the cluster injects at runtime (for example DeploymentConfig and Deployment controller labels), which would silently drop real attachments. A consequence is that a workload scaled to zero reports an empty set. Confirmed in clarification (Session 2026-12-17).
- Pod ownership mapping and the read-only permissions for pods, ReplicationControllers, ReplicaSets, and Jobs are those defined in spec 098; this feature adds only Service reads.
- Pod readiness is operational status, not topology: a selected but not-ready pod still counts, matching how Docker reports a stopped container's placement.
- Persistent volume mounts (`MOUNTS` to claims) and workload placement on the cluster (`RUNS_ON`) are plausible later carriers but are out of scope; this feature delivers only the Route-exposure slice named on the roadmap.
- Service ports, target ports, and Route path or host details are not part of the claim; the attachment says only that the Route reaches the workload.
- No new API endpoint, database migration, or frontend change is expected; the shipped topology core, read API, and UI provide the seams. The importer form is schema-driven, so the boolean appears automatically.
- A Route whose Project is excluded by the Project filters is not in the run and therefore never a target.
