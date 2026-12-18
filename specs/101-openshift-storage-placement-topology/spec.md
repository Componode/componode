# Feature Specification: OpenShift Observed Topology — storage mounts and cluster placement

**Feature Branch**: `101-openshift-storage-placement-topology`

**Created**: 2026-12-18

**Status**: Shipped

**Input**: User description: "OpenShift storage-mount and cluster-placement observed topology: extend importer-openshift (under the existing importObservedTopology opt-in) so each workload instance reports MOUNTS to the PersistentVolumeClaim components its live pods mount (destination = container mountPath, same-run claims only) and RUNS_ON the Cluster component. Follow ADR-136 (Amendment 3) and ADR-138 (Amendment 4) semantics: presence-sensitive authority, fail-closed admission, enrichment never fails a run or retires data, no new permissions, no backend/frontend changes. This is the first remaining OpenShift follow-up listed in docs/roadmap.md (spec 101)."

## Overview

The OpenShift importer already imports a cluster's workloads, its PersistentVolumeClaims (as storage components), and the Cluster itself, and — behind the `importObservedTopology` opt-in — reports which Routes reach each workload (spec 099). It does not yet say which workloads use which storage, or that a workload runs on a given cluster. Operators must read pod specs in the cluster to learn that a database workload mounts `data-claim` at `/var/lib/data`.

This feature extends the same opt-in so each workload's aggregate instance also reports:

- **`MOUNTS`** to each PersistentVolumeClaim component that its live pods actually mount, qualified by the in-container mount path; and
- **`RUNS_ON`** the Cluster component the workload was discovered on.

The existing Component **Topology** tab and Product **Supporting infrastructure** disclosure already render all three relations, so this feature is an importer-only extension: no new option, no new permission, no backend or frontend change. As with spec 099, nothing is inferred — only what the cluster's own pod specs and ownership references state.

## Clarifications

### Session 2026-12-18

- Q: Which OpenShift follow-up does this run deliver? → A: Storage-mount and cluster-placement topology (the other follow-ups — Operators/ImageStreams/BuildConfigs, Hub-managed targets, registry credential — remain roadmap items).
- Q: Should a new config option gate this? → A: No. It reuses `importObservedTopology`; enabling it now reports all three relations.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Operators see which storage each workload mounts (Priority: P1)

An administrator with observed topology enabled opens a workload's Topology tab and sees each PersistentVolumeClaim it mounts, with the mount path. Opening the claim's Topology tab lists the workloads that mount it.

**Why this priority**: Knowing what depends on a volume is the main operational question (before resizing, migrating, or deleting storage) that the catalog cannot answer today.

**Independent Test**: Run importer fixtures with pods mounting claims — single, multiple, shared by two workloads, same claim at two paths, StatefulSet with per-pod claims — and assert the reported `MOUNTS` sets.

**Acceptance Scenarios**:

1. **Given** the opt-in on and a Deployment whose live pod mounts claim `data` at `/var/lib/data`, **When** the run completes, **Then** the Deployment's instance reports one `MOUNTS` to claim `data` with destination `/var/lib/data`.
2. **Given** a workload mounting one claim at two paths, **When** the run completes, **Then** it reports two distinguishable `MOUNTS` entries (one per destination).
3. **Given** two workloads mounting the same claim, **When** the run completes, **Then** each reports the mount and the claim's reverse view lists both.
4. **Given** a StatefulSet whose pods each mount their own claim, **When** the run completes, **Then** the workload reports the union of its live pods' claims, de-duplicated by claim and destination.
5. **Given** a claim is no longer mounted (pod spec changed), **When** a later completed run finishes, **Then** the stale mount is retired.
6. **Given** a workload with no persistent mounts, **When** the run completes, **Then** it reports no `MOUNTS` entries (only its placement).

---

### User Story 2 - Operators see which cluster a workload runs on (Priority: P1)

Each workload instance reports that it runs on the Cluster component of the Source that discovered it, so the Cluster's reverse Topology view lists every workload placed on it.

**Why this priority**: Placement is the anchor for the rest of the topology and is needed to answer "what runs on this cluster" from the catalog.

**Independent Test**: Run fixtures with several Projects and workload kinds, including a workload scaled to zero, and assert one `RUNS_ON` per workload instance targeting that run's Cluster.

**Acceptance Scenarios**:

1. **Given** the opt-in on, **When** a run completes, **Then** every workload instance of a fully-read Project reports exactly one `RUNS_ON` to the Cluster component yielded by the same run.
2. **Given** a workload scaled to zero, **When** the run completes, **Then** it still reports placement (it is defined on the cluster), with no mounts.
3. **Given** two OpenShift Sources, **When** both run, **Then** each workload targets its own Source's Cluster only.

---

### User Story 3 - Anything not definitively resolvable is never reported (Priority: P1)

Operators can trust every reported fact. Volumes that are not persistent claims, mounts that cannot be tied to an imported claim, and unreadable pod data never produce guessed or partial results.

**Why this priority**: Topology credibility depends on fail-closed admission (ADR-136).

**Independent Test**: Fixtures with emptyDir, configMap, secret, projected, hostPath and ephemeral volumes; a mounted claim missing from the run; a volume never mounted by any container; a forbidden pod list.

**Acceptance Scenarios**:

1. **Given** volumes of type emptyDir, configMap, secret, projected, downward API, hostPath, or generic ephemeral, **When** topology is emitted, **Then** none produces a `MOUNTS` entry and their contents are never read or reported.
2. **Given** a pod volume referencing a claim but no container mounts it, **When** topology is emitted, **Then** it produces no entry.
3. **Given** a live pod mounting a claim that is not among the claims yielded in this run (for example a claim deleted while its pod still runs, or created after the claims were listed), **When** topology is emitted, **Then** that workload omits `observedTopology` entirely (prior claims preserved) and carries an `observedTopology` capability marker; other workloads are unaffected.
4. **Given** pods that are finished or being deleted, **When** topology is emitted, **Then** their mounts do not count.
5. **Given** the pod, controller, or Service read for a Project cannot complete, **When** the run completes, **Then** the run does not fail, nothing is retired, that Project's workloads omit `observedTopology` (prior claims preserved) and the capability marker explains why — including `RUNS_ON` and `MOUNTS`, so one authoritative set is never partially replaced.
6. **Given** a pod that does not resolve to an inventoried workload, **When** topology is emitted, **Then** it contributes nothing and does not make other workloads partial.
7. **Given** a claim in the catalog from an earlier run or another Source but not yielded this run, **When** targets resolve, **Then** it is never used.

---

### User Story 4 - Rollout, documentation and existing surfaces stay stable (Priority: P2)

Administrators learn from the importer guide that enabling topology now also reports mounts and placement, with no extra permission. Configurations that never enabled the option are unchanged, and the existing topology surfaces display the new facts unchanged.

**Why this priority**: Enabling an existing option changes what it reports; the change must be documented and safe.

**Independent Test**: Read the guide as a new administrator; run opt-off fixtures and regression suites; view workload, claim, Cluster and Product topology in the UI with the option on.

**Acceptance Scenarios**:

1. **Given** the option off, **When** runs complete, **Then** behavior is exactly as before, with no topology fields and no added reads.
2. **Given** the importer guide, **When** an administrator reads the topology section, **Then** it states that three relations are reported, the exact evidence for each, exclusions, that no new permission is needed, and the effect of disabling.
3. **Given** the ClusterRole in the guide, **When** the option is on, **Then** every request the importer makes is still covered by it, with nothing on secrets or configmaps.
4. **Given** facts from this feature, **When** catalog dependency edges, Product hierarchy or Product health are evaluated, **Then** none consume them.
5. **Given** Hub and Import Agent execution of the same configuration, **When** the run completes, **Then** both produce equivalent topology.

### Edge Cases

- A claim mounted by a pod in a different Project than the claim cannot occur (claims are namespaced); only same-Project claims are resolved.
- A workload mid-rollout has pods from old and new controllers resolving to it; mounts are unioned and de-duplicated.
- The PersistentVolumeClaim list is inventory, not enrichment (ADR-138 Amendment 1): if it is forbidden or fails, the run fails and nothing is retired or replaced, so no partial claim set can ever be used to resolve mounts.
- Init containers mounting a claim: treated like containers (they are part of the pod spec's mounts).
- A mount path that is empty or missing makes that mount unusable; it is treated as unresolved (workload omits topology), never invented.
- A subPath mount of a claim is reported as a mount of the claim at the container mount path; the subPath itself is not reported.
- A workload disappearing from the inventory has its claims deleted per the core contract.

## Requirements *(mandatory)*

### Functional Requirements

#### Configuration and rollout

- **FR-001**: This feature MUST NOT add a configuration key; it extends the existing `importObservedTopology` opt-in (default `false`). Existing configurations remain valid without migration.
- **FR-002**: When the option is off, workload instances MUST omit `observedTopology` and the importer MUST NOT perform any read it would not have performed before.
- **FR-003**: When the option is on and the Project's pod, controller, Service and claim reads completed, each workload aggregate instance MUST report `observedTopology` as one authoritative set containing its `ATTACHED_TO` (spec 099), `MOUNTS`, and `RUNS_ON` entries. Because `RUNS_ON` is always present, the set is never empty, so a workload that stops being attached or mounted has those claims retired while its placement persists.
- **FR-004**: When any read required for a Project cannot complete, every workload in that Project MUST omit `observedTopology` and carry the `observedTopology` capability marker; the run MUST NOT fail and nothing MUST be retired.
- **FR-005**: Hub and Import Agent execution MUST produce equivalent output.

#### Emission

- **FR-006**: `RUNS_ON` MUST target the Cluster asset yielded by the same run, with exactly one entry per workload instance.
- **FR-007**: `MOUNTS` MUST be reported for a persistent-volume-claim volume that a container or init container of a live pod, owned by the workload through the ownership chain used for pod-image mapping, mounts; the destination MUST be that container's mount path.
- **FR-008**: Entries MUST be de-duplicated by (relation, target, destination); two paths for one claim yield two entries.
- **FR-009**: Targets MUST resolve only against PersistentVolumeClaim assets yielded in the same run and Source, using the identity the importer already assigns claims. A mounted claim that does not resolve MUST make that workload's `observedTopology` absent with the capability marker (ADR-136 fail-closed), not partial.
- **FR-010**: Volumes other than persistent volume claims, and volumes not mounted by any container, MUST produce nothing; no volume contents, secret or configmap names, host paths, or subPaths are read into topology.
- **FR-011**: Finished (`Succeeded`/`Failed`) and terminating pods MUST NOT contribute mounts; readiness MUST NOT gate the fact.
- **FR-012**: Pods that do not resolve to an inventoried workload MUST contribute nothing and MUST NOT make other workloads partial.
- **FR-013**: Nothing is inferred from names, labels, annotations, storage class or capacity.

#### Access, surfaces, and documentation

- **FR-014**: No new permission is requested; the documented ClusterRole is unchanged and the coverage test MUST still confirm every request is covered, with nothing on `secrets` or `configmaps`, and no write or `watch` verb.
- **FR-015**: No backend, frontend or core contract change; the existing Topology tab and Product Supporting-infrastructure disclosure render the new facts.
- **FR-016**: The importer's manifest/importer version advances, and the importer guide, generated importer docs, ADR-136, ADR-138, and the roadmap are updated in the same change.
- **FR-017**: Observed topology MUST NOT feed dependency edges, impact analysis, Product composition or Product health.

### Key Entities

- **Workload aggregate instance**: the subject of all three relations (existing).
- **Cluster component**: target of `RUNS_ON` (existing; yielded last in each run).
- **PersistentVolumeClaim component**: target of `MOUNTS` (existing), qualified by the container mount path.
- **Observed topology claim**: provider-reported, instance-scoped fact with Source provenance (existing, ADR-136).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With the option on, 100% of workload instances in fully-read Projects report placement on their cluster, and 100% of persistent-claim mounts held by live pods appear with the correct mount path.
- **SC-002**: Zero guessed facts: across fixtures covering non-claim volumes, unmounted volumes, unresolved claims and unresolved owners, no entry is reported that the cluster's pod specs do not state.
- **SC-003**: Zero run failures or retired components caused by an unreadable pod, controller, Service or claim list; affected workloads keep their prior topology. (A failed claim list is inventory and fails the run per ADR-138 Amendment 1; nothing is retired.)
- **SC-004**: An administrator can find what the option now reports and that no new permission is required from the guide alone, without reading source or ADRs.
- **SC-005**: With the option off, output is byte-for-byte unchanged from before.
- **SC-006**: An operator can answer "which workloads mount this claim?" and "what runs on this cluster?" from the catalog in a single Topology tab view each.

## Assumptions

- Spec 099's Route `ATTACHED_TO` behavior, owner-reference resolution, and failure policy are retained; this feature merges its entries with the new ones into one authoritative set per instance.
- Placement is cluster-level only: nodes are not imported, so no node-level `RUNS_ON` exists.
- `RUNS_ON` is emitted for every workload of a fully-read Project, including one scaled to zero, because placement describes where the workload is defined, not whether pods are running. Mounts follow live pods, so a scaled-to-zero workload reports no mounts.
- A mounted claim that is not yielded in the same run makes only that workload's set absent (not the whole Project's), per ADR-136 §4.
- CronJob, DaemonSet, and Job-owned pods follow the same live-pod rules as other workloads.
- Workload topology is reported for the Projects the existing filters select; excluded Projects are neither read nor guessed.
- The other OpenShift follow-ups remain on the roadmap and out of scope.
