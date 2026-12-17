# Research: OpenShift Observed Topology

All unknowns from the Technical Context are resolved below; none remain.

## R1 — Which relation and direction express "Route reaches workload"

**Decision**: `ATTACHED_TO` from the workload aggregate instance (subject) to the Route component (target).
**Rationale**: ADR-136 fixes the relation set to `RUNS_ON`/`ATTACHED_TO`/`MOUNTS` with instance subjects and logical-Component targets, and the target validation in core and backend (`observed-topology-normalization.ts`) is category-agnostic. A Route is an existing `NETWORK` component, so the claim fits without a core change, and the shipped reverse read already shows a Route's Topology tab the workloads attached to it. Confirmed in clarification (Session 2026-12-17).
**Alternatives**: a new `EXPOSED_BY` kind (migration, API, UI, separate spec — rejected); Route instance → workload component (subject is the Route's instance, direction reads backwards for "what is exposed", and the Route's own instance would need a claim set — rejected).

## R2 — Evidence basis for Service → workload

**Decision**: match Service `spec.selector` against live pod `metadata.labels`; map pods to workloads through owner references (Pod → ReplicaSet → Deployment, Pod → ReplicationController → DeploymentConfig, Pod → Job → CronJob, direct for StatefulSet/DaemonSet).
**Rationale**: this mirrors how the cluster routes traffic and includes labels controllers inject at runtime (for example `deployment`/`deploymentconfig` on DeploymentConfig pods), which a template-label match would miss. Spec 098 already implements the owner-reference mapping and the four list calls. Confirmed in clarification.
**Alternatives**: declared pod-template labels (no pod reads, but silent false negatives — rejected); EndpointSlices (exact backing pods, but a new permission and API group for the same answer — rejected); union of both (mixes declared and observed evidence — rejected).
**Consequence**: a workload scaled to zero reports an empty set.

## R3 — Reuse of the pod read

**Decision**: extract the per-Project pod + ReplicaSet/ReplicationController/Job read from `collectProjectPodImages` into a shared function returning pods with their resolved workload key and a read outcome; the image collector becomes a thin consumer and the exposure resolver is the second consumer.
**Rationale**: FR-020 requires one read per Project when both opt-ins are on; the owner-reference logic must stay in one place. Spec 098's tests keep `collectProjectPodImages` as the public seam, so behavior and signature are preserved.
**Alternatives**: a second independent read (doubles requests and duplicates mapping — rejected).

## R4 — Failure policy

**Decision**: any non-propagating failure of the Service list or shared pod read yields an `OK/FORBIDDEN/UNAVAILABLE/ERROR` outcome; the Project's workloads omit `observedTopology` (keep prior claims) and carry `details.capabilities.observedTopology`; the Cluster carries the worst marker. 401, TLS, and abort still fail the run.
**Rationale**: ADR-138 Amendment 3 item 4 — enrichment never gates a Component, so degrading cannot retire anything, and topology presence-sensitivity (ADR-136 item 3) gives "omit = preserve" for free. Partial lists must never become authoritative (FR-004).
**Alternatives**: fail the run on Service 403 (retires nothing but blocks inventory for an opt-in feature — rejected); emit `[]` on failure (would clear real claims — rejected).

## R5 — Selector, backend, and pod rules

**Decision**:
- Service qualifies only with a non-empty selector whose values are strings and `spec.type ≠ ExternalName`; selector pairs must all equal pod labels (equality-only, which is all a Service selector supports).
- Route backends: `spec.to` plus `spec.alternateBackends[]`; `kind` must be `Service` or absent; weight `0` excluded, absent weight = 100.
- Pod qualifies when phase is not `Succeeded`/`Failed` and `deletionTimestamp` is absent; readiness is ignored.
**Rationale**: matches Kubernetes semantics exactly (an empty selector selects nothing for Services here, not everything) and keeps readiness out of topology (operational status belongs to instance status). Spec FR-009–FR-013.

## R6 — Services are not imported

**Decision**: Services are read for resolution only; no component, instance, membership, or group is created.
**Rationale**: ADR-138 item 7 excludes Services; importing them is a separate surface and unnecessary for the claim. Keeps `list services` the only new permission.

## R7 — Same-run target resolution

**Decision**: targets are Route `externalId`s built with the same identity helper the Route asset uses; Routes are yielded in the same Project loop, so the core's same-run map always contains them. A Route excluded by filters or absent because the API is not served simply never appears as a target.
**Rationale**: ADR-136 item 4; no cross-run or catalog lookup in the importer.

## R8 — Backend and frontend genericity

**Decision**: no backend or frontend source change planned; verify by task.
**Evidence**: `import-run-service.ts` computes writes from `scope.importObservedTopology === true` and iterates assets generically; `remote-run-service.ts` does the same; `OBSERVED_TOPOLOGY_CURRENTLY_VISIBLE` reads `scope ->> 'importObservedTopology'`. The importer form renders from the manifest schema; `component-topology.tsx` and `product-supporting-infrastructure.tsx` have no provider gating.

**R8 verification result (T001, 2026-12-17)**: `grep importObservedTopology` over `packages/backend/src`, `packages/agent/src`, and `packages/frontend/src` finds only `import-run-service.ts:1334` (`scope.importObservedTopology === true`), `remote-run-service.ts:1278` (same key), and `observed-topology-shared.ts:22` (`scope ->> 'importObservedTopology'`) — none gate on importer name or provider. `component-topology.tsx` and `product-supporting-infrastructure.tsx` have no provider gating. An OpenShift-shaped declaration (CONTAINER workload instance → NETWORK Route) is accepted and persisted on both the Hub and remote-agent completion paths (backend integration tests added in T013). No allowlist exists; no backend/frontend source change is required.

**T028 copy review result**: the Topology panel copy ("provider-reported placement, network attachments, and volume mounts"; reverse: "workload instances observed running on, attached to, or mounting this Component") and the Product disclosure copy read correctly for a workload attached to a Route; the Playwright run renders "attached to" with the Route link and no authoring controls. No frontend change required.

## R9 — Version and docs

**Decision**: importer and manifest version `1.2.0`; `docs/importers/openshift.md` gains the option, chain, exclusions, markers, and the `services` ClusterRole rule (comment for pods/controllers updated to "when either option is on"); `docs:importers` regenerates the field table.
**Rationale**: AGENTS.md importer-guide rule and the 098 precedent (minor bump per capability).

## R10 — Test strategy

**Decision**: Vitest unit tests for the pure resolver and mapping, importer-level tests through `validateDiscoveredAsset`, degradation and redaction tests, extended RBAC coverage; one backend integration case ingesting an OpenShift-shaped declaration on both completion paths; Playwright against the extended mock cluster covering the workload Topology tab, the Route's reverse view, the Product disclosure, the opt-off absence, and the forbidden-Services degradation.
