# Feature Specification: Product Supporting Infrastructure UI — progressive observed topology on Product detail

**Feature Branch**: `094-product-supporting-infrastructure-ui`

**Created**: 2026-12-04

**Status**: Shipped

**Input**: User description: "094-product-supporting-infrastructure-ui"

## Overview

Componode users curate Products around the workload Components they understand, but the operational infrastructure underneath those workloads is often imported rather than manually modeled. Observed Component Topology now captures current provider-reported placement, network attachment, and storage mount facts, and Component detail can inspect them one Component at a time. Product detail still cannot answer the incident-review question: "which infrastructure currently supports the Components that make up this Product?"

This feature adds a read-only **Supporting infrastructure** progressive-disclosure surface to Product detail. It starts from the same reachable Component set already shown on the Product's Components tab and reveals current one-hop observed topology beneath each relevant workload Component. The presentation preserves instance attribution, factual relation wording, mount destinations, target identity, provenance, freshness, hidden/empty/gone semantics, bounded high-fan-out behavior, and reachability attribution. It does not turn observed placement into curated dependency, causal impact, Product health, Product composition, recursive topology, or reverse blast-radius analysis.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Inspect the infrastructure supporting a Product Component (Priority: P1)

A product owner or operator opens a Product's Components tab and expands a Component row that has reported support facts. They see a concise set of infrastructure targets currently observed beneath that Component — for example, which compute Component its instances run on, which networks they attach to, and which storage they mount — while still being able to drill into the exact contributing instances and provenance.

**Why this priority**: This is the core user value: the Product owner can understand operational infrastructure without manually wiring every host, network, or volume as a curated Product dependency.

**Independent Test**: Seed a Product with direct, group-mediated, and inherited reachable Components whose instances report placement, attachment, and multi-destination mount facts. Open only the Product Components tab and verify the expansion journey end to end. Value delivered: users can inspect supporting infrastructure even if no aggregate summary or additional navigation enhancements exist.

**Acceptance Scenarios**:

1. **Given** a reachable Component whose instances have visible placement, attachment, and mount claims, **When** the user expands its Supporting infrastructure section, **Then** the section shows those facts using factual wording such as "runs on", "attached to", and "mounts" rather than dependency or impact wording.
2. **Given** several instances of the same reachable Component report topology, **When** the expansion renders, **Then** infrastructure rows remain traceable to the exact contributing ComponentInstances, including environment and operational status.
3. **Given** one instance mounts the same storage Component at two destinations, **When** the expansion renders, **Then** the two facts remain distinguishable by destination.
4. **Given** two independent Sources report exact corroborating topology, **When** the user inspects provenance, **Then** every independent Source/run observation remains available rather than only the first reporter.
5. **Given** a visible infrastructure target, **When** the user activates its identity, **Then** the user can navigate to that target Component's detail page.
6. **Given** the surface is visible, **When** the user inspects available actions, **Then** there are no controls to author, edit, suppress, infer, or delete topology or Product dependency data.

---

### User Story 2 - Understand which Product Components contribute supporting infrastructure (Priority: P1)

A user reviewing a Product with direct Component dependencies, ComponentGroup dependencies, and composed child Products can tell which reachable Components have visible supporting infrastructure and why each Component belongs to the Product scope. Inherited support context is attributed to the composed child Product rather than being mistaken for the focused Product's own direct dependency, while platform consumption relationships are not silently expanded.

**Why this priority**: Product scope determines trustworthiness. Without clear reachability attribution, users could mistake inherited or group-mediated infrastructure for direct operational dependencies or miss that a composed child contributes the workload.

**Independent Test**: Seed direct, group-expanded, multiply reachable, and composed-child-inherited Components, plus a `CONSUMES_FROM` platform with its own dependencies. Verify the Product Components tab scope, attribution, counts, and non-expansion of consumed-platform internals. Value delivered: users can trust the Product boundary independently of row-level topology details.

**Acceptance Scenarios**:

1. **Given** a Component reachable through a direct Product dependency, **When** its Supporting infrastructure affordance renders, **Then** the context identifies it as a direct dependency.
2. **Given** a Component reachable through a ComponentGroup dependency, **When** its Supporting infrastructure context renders, **Then** the contributing group is identified rather than presenting membership itself as dependency evidence.
3. **Given** a Component reachable only through a composed child Product, **When** its Supporting infrastructure context renders, **Then** the child Product through which it is inherited is identified.
4. **Given** a Component reachable through multiple paths, **When** the Product surface renders, **Then** the Component and its supporting infrastructure appear once, with declared reachability preferred over inherited attribution.
5. **Given** the focused Product consumes a Platform Product, **When** the supporting-infrastructure scope is evaluated, **Then** the platform's internal Components are not cloned into the consumer's support surface merely because of that consumption relationship.
6. **Given** the Components tab renders, **When** support information is available, **Then** the user can distinguish how many reachable Components have visible support facts from those with no visible reported support.

---

### User Story 3 - Read empty, hidden, gone, and unavailable support states honestly (Priority: P1)

A user opens Products whose reachable Components have no topology-capable importer, no current visible claims, claims hidden by Source configuration or lifecycle, gone subject instances, or a failed read. The interface distinguishes those cases and never presents missing or hidden evidence as proof that infrastructure does not exist.

**Why this priority**: Supporting infrastructure is operational evidence. Misreading absence, hidden visibility, staleness, or errors can cause incorrect incident decisions.

**Independent Test**: Exercise no-dependency, no-visible-support, hidden-claims, include-gone, loading, error, forbidden, and not-found states against Product detail. Value delivered: users can trust state semantics independently of successful data rendering.

**Acceptance Scenarios**:

1. **Given** a Product with no reachable Components, **When** the Components tab renders, **Then** the existing no-dependencies state remains distinct from any support-infrastructure empty state.
2. **Given** a reachable Component with zero visible claims and zero hidden claims, **When** its support section loads successfully, **Then** it says no visible supporting infrastructure was reported rather than claiming no infrastructure exists.
3. **Given** persisted claims hidden because their reporting Source is retired, unbound, or currently not opted in, **When** support information renders, **Then** the user sees a factual hidden-count notice without hidden rows being exposed.
4. **Given** gone subject instances exist, **When** the surface first renders, **Then** they are excluded by default; when the user explicitly chooses to include them, they appear clearly labeled as `GONE` with last-observed context.
5. **Given** a support read for one expandable Component fails, **When** the error is displayed, **Then** the user sees an inline retry state for that section and other Component rows do not fabricate empty support.
6. **Given** hidden claims and visible claims coexist, **When** the surface renders, **Then** visible rows remain available while hidden evidence is represented only by count.
7. **Given** support data is absent or incomplete, **When** copy is displayed, **Then** it does not claim external-system health, causality, impact, or proof of absence.

---

### User Story 4 - Use the surface at operational scale without regressing Product detail (Priority: P2)

An operator can use Supporting infrastructure on a Product with many reachable Components and high-fan-out infrastructure targets. Expansion, pagination, keyboard operation, and existing Product detail tabs remain predictable at supported desktop widths.

**Why this priority**: Scale and accessibility make the feature dependable in real catalogs, but they build on the primary inspection value rather than replacing it.

**Independent Test**: Seed enough reachable Components and support rows to require bounded continuation, then exercise expansion, pagination, keyboard operation, narrow desktop layout, and the existing Overview, Map, Components, Packages, Dependencies, and Activity tabs. Value delivered: the surface remains usable in production-shaped catalogs without regressing existing Product detail behavior.

**Acceptance Scenarios**:

1. **Given** more visible support rows for a Component than fit in one bounded page, **When** the user expands it, **Then** totals and continuation controls are visible and no rows are silently truncated.
2. **Given** expansion, include-gone, or pagination state changes, **When** a new result scope is selected, **Then** pagination resets or reframes so the user cannot land on a misleading page.
3. **Given** keyboard or assistive-technology use, **When** the user interacts with the surface, **Then** expansion, provenance, pagination, include-gone, and navigation controls have accessible names and meaning does not depend on color alone.
4. **Given** a supported narrow desktop viewport, **When** the Components tab renders expanded support content, **Then** the page remains usable without introducing page-level horizontal overflow.
5. **Given** the feature is complete, **When** existing Product Map, dependency authoring, package roll-up, activity, and Component Topology surfaces are inspected, **Then** their semantics and behavior are unchanged except for the added Supporting infrastructure presentation on Product detail.

---

### Edge Cases

- A Product has no reachable Components; this is different from reachable Components merely lacking visible support facts.
- A Component reachable through multiple paths must not duplicate support rows or double-count infrastructure.
- A ComponentGroup may contain many members; group membership itself is not dependency evidence, but each member's own observed topology can contribute.
- A composed child Product may contribute Components; the child attribution must remain visible.
- A consumed Platform Product's internal Components are not part of the consumer's support scope unless separately reachable through the consumer's own dependency or composition scope.
- Multiple instances of the same Component can report different topology across environments or operational states.
- Several instances can share the same infrastructure target; aggregation must retain every contributing instance without repeating identical logical rows unnecessarily.
- The same storage target can be mounted at multiple destinations; destination is part of meaning.
- Exact corroboration from independent Sources may be consolidated only when all provenance entries remain inspectable.
- High-fan-out infrastructure or many reachable Components must be bounded with visible totals rather than silently truncated.
- Hidden claims and zero visible claims can coexist; hidden rows remain undisclosed.
- Gone subjects are excluded by default and clearly labeled when explicitly included.
- Retired infrastructure targets remain excluded by the underlying observed-topology read; the Product surface must not reintroduce them by inference.
- The read cannot prove absence of infrastructure when no rows exist, when collection is disabled, or when a Source is degraded.
- Narrow desktop viewports must remain usable; dense regions may use established internal scrolling patterns.

## Requirements *(mandatory)*

### Functional Requirements

#### Product scope and presentation

- **FR-001**: Product detail MUST present a read-only **Supporting infrastructure** progressive-disclosure surface within the existing Components tab, collapsed by default and clearly separate from curated Product dependencies and Product composition.
- **FR-002**: The surface MUST use the same reachable Component scope as the Product Components tab: the Product's direct Component dependencies, current members of depended ComponentGroups, and Components inherited through composed child Products, deduplicated across paths.
- **FR-003**: The surface MUST preserve reachability attribution for every contributing Component: direct dependency, named ComponentGroup membership, or inheritance through a named composed child Product. Declared reachability MUST be preferred when a Component is reachable through multiple paths.
- **FR-004**: `CONSUMES_FROM` relationships MUST NOT cause a consumed Platform Product's internal Components or infrastructure to be cloned into the consumer's Supporting infrastructure surface.
- **FR-005**: The surface MUST NOT insert supporting infrastructure into the Product `COMPOSES` hierarchy, dependency-authoring model, Product Map topology, or Product health inputs.
- **FR-006**: Each reachable Component with visible support facts MUST expose a compact affordance showing how much visible supporting infrastructure it has; the count MUST represent distinct visible infrastructure target Components rather than raw provenance rows.
- **FR-007**: The Components tab MUST provide a factual scope-level indication of how many reachable Components have visible reported support versus no visible reported support, without turning absence into a health or confidence score.
- **FR-008**: The existing Product detail header, Component rows, and other tabs MUST remain intact; Supporting infrastructure is additive progressive disclosure rather than a replacement for the Components inventory.

#### Observed-support content

- **FR-009**: Expanding a reachable Component MUST reveal current one-hop observed topology whose subject instances belong to that Component: placement (`RUNS_ON`), network attachment (`ATTACHED_TO`), and storage mount (`MOUNTS`) facts.
- **FR-010**: The surface MUST aggregate repeated visible facts only to the extent needed for a concise infrastructure-target view; every contributing subject instance, destination qualifier, and independent provenance entry MUST remain inspectable.
- **FR-011**: Infrastructure rows MUST identify the target Component by name, category, provider, resource type, lifecycle where relevant, and navigation to target Component detail when a valid link exists.
- **FR-012**: Relation meanings MUST use factual phrases such as "runs on", "attached to", or "mounts" rather than bare enum values, curated dependency wording, causal-impact wording, or Product-health wording.
- **FR-013**: Every expanded fact MUST preserve subject-instance attribution, including instance identity, environment, effective environment when different, external identity, operational status, and owning reachable Component context.
- **FR-014**: `MOUNTS` facts MUST display the exact destination qualifier whenever present; facts with different destinations MUST remain distinguishable.
- **FR-015**: Every displayed fact MUST expose factual provenance: reporting importer or Source label, Source external identity where useful, latest run reference, creation time, and last-observed time. Exact corroboration MAY be consolidated only when every independent provenance entry remains available.
- **FR-016**: The surface MUST NOT recursively traverse topology, infer missing links, render a multi-hop support graph, compute blast radius, or claim that observed placement/attachment/mount evidence proves failure dependency or impact.

#### State, visibility, and scale semantics

- **FR-017**: Gone subject instances MUST be excluded by default. The Product surface MUST provide an explicit include-gone control for supporting infrastructure, and included gone subjects MUST be clearly labeled with operational status and factual last-observed context.
- **FR-018**: Hidden claims MUST be disclosed only as factual counts, both where they affect an individual Component's support section and in any scope-level summary. Hidden rows MUST NOT be exposed.
- **FR-019**: Empty states MUST distinguish at least: the Product has no reachable Components; reachable Components have no visible supporting infrastructure reported; support data is hidden by current Source visibility; and support data could not be loaded.
- **FR-020**: Loading, empty, hidden, error, forbidden, and not-found states MUST be visually and semantically distinguishable and use standard asynchronous-state recovery patterns.
- **FR-021**: High-fan-out support rows MUST be bounded with visible totals and stable continuation. The UI MUST NOT silently truncate results or require unbounded client-side accumulation as the primary inspection path.
- **FR-022**: Expansion, include-gone, or pagination changes MUST reset or reframe pagination so users cannot land on a misleading page of the newly selected result set.
- **FR-023**: Support expansion MUST be loaded or otherwise bounded in a way that does not make initial Product detail rendering depend on fanning out unbounded per-row topology reads.
- **FR-024**: The surface MUST remain keyboard operable and screen-reader understandable, with accessible expansion, provenance, pagination, include-gone, and navigation controls; meaning must not depend on color alone.
- **FR-025**: The surface MUST remain usable at supported desktop widths without introducing page-level horizontal overflow.

#### Boundaries, compatibility, and documentation

- **FR-026**: The implementation MUST use the observed-topology visibility semantics already ratified for Component topology: visible current claims only, `RETIRED` targets excluded, hidden claims preserved but undisclosed, and no topology write path exposed through this UI.
- **FR-027**: The feature MUST NOT require a database migration, importer-contract change, production importer behavior change, topology persistence/reconciliation change, or recursive topology read model.
- **FR-028**: The feature MUST NOT change curated or importer-declared Component relationships, Product dependency semantics, Product health, attention dashboard behavior, Product Map semantics, Component Topology tab semantics, BOM surfaces, or importer behavior.
- **FR-029**: User-facing catalog and UX documentation MUST be updated in the same change to explain Supporting infrastructure, Product scope and attribution, one-hop observed meaning, empty/hidden/gone semantics, freshness/provenance, and the distinction from curated dependencies and Product health.
- **FR-030**: The durable observed-topology decision record MUST be amended or back-referenced in the same change so the adopted Product Supporting-infrastructure UX and its boundaries do not live only in this spec.
- **FR-031**: If implementation adds or changes any API contract, the controlled API documentation and documentation checks MUST be updated in the same change.
- **FR-032**: The feature MUST ship browser coverage for the Product Supporting-infrastructure journeys it changes, including expansion content, group/inherited attribution, empty/hidden states, include-gone behavior, bounded high-fan-out behavior, and preservation of non-support Product surfaces.

### Key Entities *(include if feature involves data)*

- **DigitalProduct**: The focused product whose reachable Components define the inspection scope.
- **Reachable Component**: A Component in the Product's existing direct, group-expanded, or composed-child-inherited dependency scope. Its reachability attribution is part of user meaning.
- **ComponentInstance**: The instance-scoped subject of observed support facts. Environment and operational status are essential context.
- **Supporting infrastructure target**: The logical infrastructure Component targeted by a current observed placement, attachment, or mount fact.
- **Observed topology fact**: A current one-hop provider-reported relation with subject instance, target Component, optional mount destination, and independent Source/run provenance.
- **Reporting Source**: The provenance and visibility boundary for observed facts; current Source lifecycle and bound configuration determine visibility.
- **Reachability attribution**: The direct, group-mediated, or composed-child-inherited reason a Component belongs to the focused Product's scope.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user can answer "which visible infrastructure currently supports this Product Component?" in under 30 seconds for a representative Product without opening each Component detail page manually.
- **SC-002**: 100% of displayed support facts preserve their factual relation, mount destination when present, subject-instance attribution, and at least one inspectable Source/run provenance entry.
- **SC-003**: For a Product containing direct, group-mediated, and composed-child-inherited Components, users can correctly distinguish all three reachability kinds in browser testing without ambiguous wording.
- **SC-004**: High-fan-out support sections expose accurate totals and continuation for 100% of visible rows beyond the first bounded page; no rows are silently truncated.
- **SC-005**: Users can distinguish "no visible supporting infrastructure reported" from hidden evidence, gone-subject exclusion, load failure, and absence of Product dependencies on first read of the relevant state.
- **SC-006**: Product health, Product hierarchy, curated dependency semantics, and Component Topology behavior remain unchanged in regression coverage after the feature ships.
- **SC-007**: Every acceptance scenario above is exercised by the spec's browser workload coverage, per the repository's end-to-end policy.

## Assumptions

- The same reachable Component set used by the Product Components tab is the correct Product scope. This includes direct and group-expanded dependencies plus Components inherited through composed child Products; it excludes platform internals reached only through `CONSUMES_FROM`.
- Supporting infrastructure is collapsed by default beneath each reachable Component rather than added as another top-level Product tab or as nodes in the Product Map.
- The initial implementation is one-hop only because recursive observed-topology traversal is explicitly outside the ratified topology model.
- The compact count means distinct visible infrastructure target Components, not raw claims, instances, or provenance rows.
- Docker is currently the only production topology carrier, but the surface must remain provider-neutral and use the shared `RUNS_ON`/`ATTACHED_TO`/`MOUNTS` vocabulary.
- Exact endpoint shape, pagination parameter names, response fields, and whether summary/detail reads are separate are plan-stage decisions within existing API conventions.
- Provenance links may use existing Source and import-run detail surfaces where available, but this feature does not require new Source or run-detail capabilities.
- Hidden-claim counts are factual visibility metadata. The UI is not expected to explain the specific configuration key beyond user-meaningful wording.
- No new persistence, importer emission, topology history, suppression, alerting, reverse impact analysis, or Product-health integration is required for this feature.
