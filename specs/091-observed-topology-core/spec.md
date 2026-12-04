# Feature Specification: Observed Topology Core — instance-scoped factual topology contract, persistence, reconciliation, and reads

**Feature Branch**: `091-observed-topology-core`

**Created**: 2026-12-04

**Status**: Shipped

**Input**: User description: "Observed Topology Core — discard the prior monolithic observed-topology work and implement only the first planned slice: the importer contract, persistence, reconciliation, visibility, and bounded read API for Observed Component Topology. Docker emission, Docker configuration UX, Component-detail inspection UI, and Product Supporting-infrastructure UI are later specs. The ratified model is provider-reported, instance-scoped factual topology distinct from causal dependencies, Product hierarchy, and Product health. Initial relations are RUNS_ON, ATTACHED_TO, and MOUNTS. Claims carry Source/run provenance, reconcile per subject instance, refresh current observations, deduplicate only exact corroboration, remain hidden but preserved when the Source's currently bound config does not enable importObservedTopology, and are still removed when the subject disappears from an authoritative inventory."

## Overview

Componode can inventory workload instances and infrastructure components, but it has no trustworthy core representation for provider-observed placement, network attachment, or storage mount facts. Those facts are operational evidence about specific instances, not logical dependencies between Components and not inputs to Product health.

This feature establishes the core domain capability: an optional importer contract for instance-scoped observed topology, typed current-state persistence with provenance, authoritative per-instance reconciliation, reversible visibility governed by the reporting Source's bound configuration, and a bounded read contract that later Docker carrier and user-interface specs can build on. No production importer becomes a topology carrier in this slice, and no user-interface topology surface ships here.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The catalog accepts precise instance-scoped topology facts (Priority: P1)

A topology-capable importer reports that a particular workload instance runs on an engine or host Component, attaches to a network Component, or mounts a storage Component. The catalog validates those declarations, resolves their targets only within the same run and reporting Source, and records each supported fact as a current observed-topology claim without confusing it with a curated dependency.

**Why this priority**: This is the foundation of the entire topology program. If the core cannot admit precise facts while rejecting weak, malformed, duplicated, or cross-run references, every later carrier and user interface would amplify untrustworthy data.

**Independent Test**: Exercise the importer contract and ingestion path with synthetic topology-capable assets representing engine placement, network attachment, volume mounts, empty topology, malformed declarations, duplicates, self-references, and unresolved targets. Value delivered: correct claims exist with provenance even before any production importer or UI uses them.

**Acceptance Scenarios**:

1. **Given** a workload instance whose authoritative topology reports one engine placement, one network attachment, and one volume mount with a destination, **When** a completed run is processed, **Then** three distinct claims are recorded against that subject instance with the correct targets, relation meanings, Source, run, and mount destination.
2. **Given** a workload instance with prior claims whose current authoritative topology is empty, **When** it reports an empty topology set in a completed run, **Then** the system treats the empty set as authoritative and removes those prior claims for that reporting Source.
3. **Given** topology declarations containing exact duplicates or a target equal to the subject instance's own Component, **When** the run is processed, **Then** duplicates collapse to one claim and self-references are dropped without failing the run.
4. **Given** a topology declaration whose target cannot resolve to an asset yielded by the same run and Source, **When** the run is processed, **Then** that instance contributes no partial replacement set and its prior claims are preserved.
5. **Given** a target that exists in catalog data but was not yielded by the same run and Source, **When** resolution occurs, **Then** it is treated as unresolved.
6. **Given** inferred traffic, name-only guesses, or other weak evidence, **When** topology is reported, **Then** no claim is admitted.

---

### User Story 2 - Current topology survives failure honestly and reconciles authoritative change (Priority: P1)

An operator changes the external infrastructure over time: instances move, networks or volumes change, containers are recreated, or inventory collection fails partway through. The catalog keeps current topology truthful by refreshing unchanged claims, replacing only authoritative instance sets, preserving prior claims during degraded or failed collection, and deleting claims whose subject instance disappears from a completed inventory.

**Why this priority**: Operational topology is useful only when users can trust its freshness semantics. A failed collection must not erase good evidence, while an authoritative disappearance must not freeze impossible claims forever.

**Independent Test**: Drive repeated synthetic runs through stable, changed, degraded, failed, empty-inventory, and recreated-instance scenarios and inspect the resulting claim state. Value delivered: reliable current-state topology semantics independent of any carrier or presentation layer.

**Acceptance Scenarios**:

1. **Given** an unchanged claim reported again by the same Source in a later completed authoritative run, **When** reconciliation completes, **Then** the existing claim retains its creation provenance and refreshes its latest run and last-observed time.
2. **Given** a carrier instance that reports a new authoritative topology set, **When** a completed run finishes, **Then** exactly that instance's prior claims for the reporting Source are replaced by the new set.
3. **Given** a carrier instance whose topology field is absent because collection was disabled, not attempted, degraded, or incomplete, **When** a completed run finishes, **Then** that instance's prior claims are preserved.
4. **Given** a previously reported carrier instance omitted from a completed authoritative inventory, **When** reconciliation finishes, **Then** that instance's claims are removed even if topology import is currently disabled or the claims are hidden.
5. **Given** a completed authoritative inventory containing no workload carrier instances for a Source, **When** reconciliation finishes, **Then** prior claims for that Source's disappeared carriers are removed even though no carrier remains to report an empty set.
6. **Given** a failed, cancelled, interrupted, or otherwise partial run, **When** it ends, **Then** it writes no new claims and retires no existing claims.
7. **Given** a workload instance recreated with a new instance identity, **When** a completed run finishes, **Then** claims attached to the old instance are removed and claims for the new instance are recorded independently.
8. **Given** multiple topology writes in one run, **When** they are inserted, refreshed, or retired, **Then** no human-oriented activity-feed entries are created; run history and claim provenance remain the audit trail.

---

### User Story 3 - Topology visibility follows the Source's current enablement without destroying reproducible facts (Priority: P1)

An operator can turn observed topology off for a Source, delete or replace the bound configuration, and later turn it back on. While the Source lacks a currently bound topology-enabled configuration, or while the Source is retired, its claims are hidden from reads. The rows are preserved for reversible rollout unless authoritative subject reconciliation later removes them. Re-enablement exposes the preserved claims with honest last-observed provenance rather than pretending they are newly observed.

**Why this priority**: The rollout must be reversible without creating a second suppression system or corrupting inventory truth. Visibility and persistence are related but distinct concerns.

**Independent Test**: Toggle a synthetic Source through enabled, disabled, unbound, re-enabled, and retired states while reading topology and reconciling disappeared subjects. Value delivered: safe feature rollout semantics before any production carrier exposes the switch.

**Acceptance Scenarios**:

1. **Given** existing visible claims, **When** the bound configuration disables `importObservedTopology`, **Then** subsequent reads hide those claims but do not immediately erase them.
2. **Given** a Source whose configuration is deleted or otherwise unbound, **When** topology is read, **Then** that Source's claims are hidden even though ordinary inventory membership behavior remains unchanged.
3. **Given** hidden preserved claims and a topology-enabled configuration bound to the same Source, **When** topology is read before another refresh, **Then** the claims become visible with their original last-observed provenance.
4. **Given** a retired Source, **When** topology is read, **Then** its claims remain hidden regardless of stale binding information.
5. **Given** hidden persisted claim rows for a subject instance that disappears from a later completed inventory, **When** reconciliation finishes, **Then** those claims are deleted rather than preserved forever.
6. **Given** factual topology claims, **When** a user looks for a per-claim suppression or dismissal control in the core contract, **Then** none exists in this feature.

---

### User Story 4 - API consumers can inspect bounded forward and reverse topology (Priority: P2)

An API consumer inspecting a workload Component can retrieve the observed infrastructure its instances use. An API consumer inspecting an engine, network, or storage Component can retrieve the workload instances observed using it. Both reads preserve instance attribution, expose direct one-hop claims only, exclude retired targets and gone subjects by default, and bound or paginate reverse fan-out with visible totals.

**Why this priority**: The read contract is part of the core slice because carrier and UI specs need a stable seam. It is P2 because it depends on the ingestion, reconciliation, and visibility semantics established by the earlier stories.

**Independent Test**: Seed topology for workload and infrastructure Components, then call the dedicated read in forward and reverse directions under default, explicitly included-gone, hidden, empty, and high-fan-out conditions. Value delivered: a stable bounded API contract without implementing either later UI.

**Acceptance Scenarios**:

1. **Given** a workload Component with several instances carrying topology, **When** its forward topology is read, **Then** each visible claim preserves the subject instance, relation, target Component, mount destination where applicable, Source, run, and last-observed time.
2. **Given** an infrastructure Component used by many subject instances, **When** its reverse topology is read, **Then** results are bounded or paginated, include visible totals, and never silently truncate.
3. **Given** a shared network or volume used by several instances of the same logical workload, **When** reverse topology is read, **Then** the distinct instance claims remain distinguishable and are not merged merely because their parent Component is shared.
4. **Given** identical claims independently reported by multiple Sources, **When** they are read, **Then** exact corroboration may be deduplicated only when all independent Source provenance remains available.
5. **Given** retired target Components or gone subject instances, **When** topology is read by default, **Then** they are excluded.
6. **Given** an explicit request to include gone subjects, **When** the read supports that mode, **Then** gone subjects are clearly labeled with lifecycle and last-observed context.
7. **Given** any topology read, **When** results are returned, **Then** only direct one-hop claims are included and no recursive traversal occurs.
8. **Given** the existing typed Component relationships read, **When** topology claims exist, **Then** that existing payload remains unchanged and does not silently gain topology data.

---

### User Story 5 - Non-adopting importers and existing catalog behavior remain unchanged (Priority: P3)

Existing importers that do not report observed topology continue to import and reconcile exactly as before. Existing Components, instances, relationships, Product hierarchy, and Product health are unaffected by the new claim model.

**Why this priority**: This is a compatibility boundary rather than new capability, but it bounds the blast radius of introducing a new importer-contract field and persistence family.

**Independent Test**: Run representative non-adopting importer fixtures and existing catalog regression tests before and after the core change. Value delivered: the new seam is additive and does not disturb current catalog behavior.

**Acceptance Scenarios**:

1. **Given** an importer that never emits topology, **When** it completes a run, **Then** its component, instance, membership, reconciliation, and declared-edge outcomes are unchanged.
2. **Given** existing Product dependencies and health inputs, **When** topology claims exist, **Then** Product health and hierarchy calculations produce unchanged results.
3. **Given** existing curated or importer-declared Component relationships, **When** topology claims exist, **Then** those relationships retain their current semantics, provenance, suppression behavior, and read payloads.

---

### Edge Cases

- A workload instance attaches to multiple networks or mounts multiple volumes.
- A workload instance mounts the same volume at multiple destinations; each destination is distinguishable.
- Multiple scaled instances share a network or volume but remain separate subject instances.
- The same logical workload is reported by two independent Sources; their instance topology is corroboration only when the subject instance, relation, target, and qualifier match exactly and must otherwise remain distinct.
- A target infrastructure asset is present in the run but reported by a different Source; cross-Source resolution is not allowed in this feature.
- A target exists from an earlier run but is absent from the current run; cross-run resolution is not allowed in this feature.
- An instance reports topology for a target that is itself retired; default reads exclude it without deleting the claim solely for that reason.
- A gone subject instance is explicitly included in a Component-level read; it must be labeled rather than blended into current topology.
- A high-fan-out infrastructure Component, such as a shared default network, exceeds one page of reverse results; totals and continuation behavior remain visible.
- A run writes many claims; importer-written insertion, refresh, and retirement must not overwhelm the human activity feed.
- A Source is unmonitored because its configuration is deleted; ordinary inventory preservation rules continue, but topology is hidden because no active opted-in binding exists.
- A Source is retired and later reactivated; visibility follows the current lifecycle and current binding rather than assuming preserved claims are current.
- Empty topology, hidden topology, no reported topology, and degraded/unavailable reads are distinguishable states for downstream consumers.

## Requirements *(mandatory)*

### Functional Requirements

#### Contract and admission

- **FR-001**: The observed-topology vocabulary MUST contain exactly three initial relation meanings: `RUNS_ON` for provider-reported compute placement or execution binding, `ATTACHED_TO` for provider-reported network attachment binding, and `MOUNTS` for provider-reported volume or storage mount.
- **FR-002**: Every claim MUST be instance-subject and Component-target: the subject is one specific `ComponentInstance`, and the target is a logical infrastructure `Component` such as an engine, host, network, or storage system.
- **FR-003**: The importer contract MUST allow each discovered instance to carry optional `observedTopology` entries containing a relation type, target external identity, and, for `MOUNTS`, a destination. Presence — including an empty set — MUST mean topology collection for that instance is authoritative; absence MUST mean collection was disabled, not attempted, degraded, or incomplete.
- **FR-004**: Only workload-bearing carrier instances MAY declare topology. Non-carrier assets and instances MUST omit the field and MUST NOT affect topology authority.
- **FR-005**: Automatic admission MUST require explicit provider-reported configuration or state with stable provider-native target identity. Inferred traffic, weak evidence, and name-only guessing MUST NOT create claims.
- **FR-006**: Initial target resolution MUST be same-run and same-Source only. A target external identity that does not resolve to an asset yielded by that run MUST be unresolved, even if a matching catalog row exists from another run or Source.
- **FR-007**: If any genuine authoritative target reference in an instance's topology set cannot resolve, the system MUST treat that instance's topology as incomplete and MUST NOT write a partial replacement set for it.
- **FR-008**: Structurally malformed, duplicate, or self-referential declarations MUST be rejected by validation, deduplicated, or dropped without failing the whole run; no invalid declaration may become a claim.
- **FR-009**: There MUST be no confidence score or weak-evidence class in v1; evidence either meets the explicit-provider-fact threshold or produces no automatic claim.

#### Persistence, provenance, and reconciliation

- **FR-010**: Topology persistence MUST use typed per-relation claim records keyed by subject instance, target Component, reporting Source, and relation-specific qualifier where applicable. It MUST NOT reuse the curated or importer-declared Component-edge junctions and MUST NOT introduce a polymorphic edge table.
- **FR-011**: A mount destination MUST participate in mount-claim identity when reported, so mounting the same target at two destinations creates two distinguishable claims.
- **FR-012**: Every claim MUST retain reporting Source, latest run provenance, creation time, and last-observed time.
- **FR-013**: Independent Sources MUST be able to report the same logical claim without first-writer loss. Reads MAY deduplicate exact corroboration only when all independent provenance remains available.
- **FR-014**: Topology persistence MUST represent current observations only, not a historical time series of moves, restarts, or recreations.
- **FR-015**: On a completed run, a yielded carrier instance with topology present MUST replace exactly that subject instance's prior claims for the reporting Source.
- **FR-016**: On a completed run, a yielded carrier instance with topology absent MUST preserve that subject instance's prior claims.
- **FR-017**: A previously reported carrier instance absent from a completed authoritative inventory MUST lose its claims because the subject itself is no longer reported, even when the feature is disabled or the claims are hidden.
- **FR-018**: An authoritative empty workload inventory MUST retire prior topology for disappeared carriers even though no carrier remains to report an empty set.
- **FR-019**: Failed, cancelled, interrupted, or partial runs MUST neither write nor retire topology claims.
- **FR-020**: Re-reporting an unchanged claim in a later authoritative run MUST refresh latest-run and last-observed provenance while retaining creation provenance.
- **FR-021**: Topology MUST NOT receive cycle validation because placement, attachment, and mount observations are not causal composition edges.
- **FR-022**: Importer-written topology insertion, refresh, and retirement MUST NOT create human-oriented activity-feed entries; run history and claim provenance are the audit trail.

#### Visibility and lifecycle

- **FR-023**: A Source's topology claims MUST be visible only while that Source is not retired and its currently bound configuration enables `importObservedTopology`. Authoritative insert, refresh, and replacement writes MUST apply only when the running configuration enables `importObservedTopology`; subject-disappearance reconciliation MUST apply even when the key is disabled.
- **FR-024**: Disabling `importObservedTopology`, unbinding the Source, or leaving it unbound MUST hide that Source's claims while preserving their rows unless subject reconciliation later retires them.
- **FR-025**: Re-enabling topology on the currently bound configuration MUST make preserved claims visible again with factual last-observed provenance until a later authoritative run refreshes them.
- **FR-026**: A retired Source's claims MUST remain hidden regardless of stale binding information.
- **FR-027**: Users MUST NOT be able to suppress individual factual topology claims in this feature.
- **FR-028**: Freshness exposed by the core read MUST be factual provenance only — reporting Source, run, and last-observed time — with no fixed stale threshold, attention-dashboard effect, or alerts.

#### Bounded reads and boundary preservation

- **FR-029**: The system MUST expose a dedicated bounded Component observed-topology read instead of expanding the existing typed Component relationships payload.
- **FR-030**: The topology read MUST support forward claims for workload Components and reverse claims for infrastructure Components while preserving instance attribution.
- **FR-031**: The topology read MUST expose direct one-hop claims only and MUST NOT recursively traverse topology.
- **FR-032**: Reverse reads MUST be bounded or paginated with visible totals; silent truncation and unbounded responses are prohibited.
- **FR-033**: Retired target Components and gone subject instances MUST be excluded by default. The read MAY support an explicit include-gone mode only when gone subjects are clearly labeled with lifecycle and last-observed context.
- **FR-034**: Topology MUST NOT affect Product health, Product hierarchy, Product dependencies, curated Component dependency semantics, impact analysis, the attention dashboard, or the existing typed Component relationships payload.
- **FR-035**: The implementation MUST NOT include Docker emission semantics, Docker configuration UI, Component-detail topology UI, or Product Supporting-infrastructure UI; those are separate planned specs.
- **FR-036**: Non-adopting importers and pre-existing catalog records MUST continue unchanged; the system MUST NOT infer topology for them or rekey existing inventory.
- **FR-037**: Any new endpoint, error code, permission, contract field, or persistence surface introduced by this feature MUST follow the repository's authenticated API, validation, error-shape, OpenAPI, migration, and ADR-fidelity rules.

### Key Entities *(include if feature involves data)*

- **Observed Component Topology claim**: A current provider-reported assertion that one workload instance has a placement, attachment, or mount relation to a target Component, with Source/run provenance and optional mount destination.
- **Carrier instance**: A workload-bearing imported instance authorized to report topology. This core spec defines the contract generically; Docker's exact carrier matrix is a later spec.
- **Topology target Component**: A first-class infrastructure Component, such as an engine, host, network, or storage system, participating as the target of a claim.
- **Reporting Source and bound configuration**: The provenance and visibility boundary for claims.
- **Import run**: The authoritative inventory event whose completion state determines whether claims may be written, refreshed, preserved, or retired.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In contract and ingestion tests, 100% of valid placement, attachment, and mount fixtures produce claims with the correct subject instance, target Component, relation, provenance, and mount destination where applicable.
- **SC-002**: In negative admission tests, 100% of malformed, duplicate, self-referential, cross-run, cross-Source, weak-evidence, and unresolved-target inputs produce no incorrect claim and no partial replacement set.
- **SC-003**: In reconciliation tests, 100% of authoritative replacement, authoritative empty, degraded/absent-field, failed-run, empty-inventory, recreated-instance, and unchanged-refresh scenarios produce the specified claim outcome.
- **SC-004**: In visibility tests, 100% of enabled, disabled, unbound, re-enabled, retired-source, and hidden-subject-reconciliation scenarios produce the specified visibility or deletion outcome.
- **SC-005**: Forward and reverse read tests prove that direct one-hop claims preserve instance attribution, high-fan-out responses are never unbounded or silently truncated, and default reads exclude 100% of retired targets and gone subjects.
- **SC-006**: Regression tests show zero behavior changes for non-adopting importers, Product hierarchy, Product health, and existing typed Component relationships.
- **SC-007**: Lint, typecheck, tests, and build are green across all changed packages; API documentation and generated documentation checks remain synchronized.

## Assumptions

- ADR-136 is the governing architecture decision for Observed Component Topology. Because the prior monolithic branch and draft are discarded, this feature re-records the ratified decision and only implements the core slice described here.
- No production importer adopts topology emission in this feature. The contract and backend behavior are exercised through validation fixtures, test carriers, and integration tests; Docker becomes the first production carrier in the next planned spec.
- The standardized opt-in key for topology visibility is `importObservedTopology`. This core slice implements the visibility semantics against bound configuration data; the Docker importer's user-facing schema, form behavior, emission logic, and importer guide updates are explicitly deferred.
- Exact endpoint paths, query parameters, response shapes, error-code names, pagination tokens, and permission names are plan-stage decisions within existing API conventions and must be ratified where they extend controlled contract surfaces.
- Cross-run or cross-Source target federation, topology history, user suppression, recursive traversal, alerting, stale thresholds, Product-health integration, traffic inference, multi-provider carrier matrices, and user-interface presentation are out of scope for this feature.
