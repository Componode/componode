# Feature Specification: Component Topology Inspection — read-only observed topology on Component detail

**Feature Branch**: `093-component-topology-inspection`

**Created**: 2026-12-04

**Status**: Shipped

**Input**: User description: "093-component-topology-inspection"

## Overview

Componode can now collect and read provider-reported Observed Component Topology, and Docker can emit engine placement, network attachment, and volume mount facts. Users still cannot inspect those facts in the catalog UI: the information is available only to API consumers, even though it is often the clearest answer to "where does this workload instance currently run?" or "which workload instances currently use this infrastructure Component?"

This feature adds a focused, read-only topology inspection surface to Component detail. It presents current one-hop observed facts with instance attribution, target-Component identity, mount destinations where applicable, provenance, freshness, pagination, and honest hidden/empty/error states. It does not turn observed placement into causal dependency, impact analysis, Product health, topology history, recursive traversal, suppression, or Product Supporting-infrastructure aggregation.

## Clarifications

### Session 2026-12-04

- Q: How should the Topology tab identify and link the owning workload Component for reverse rows? → A: Extend the observed-topology read contract with an explicit subject-Component reference rather than using fragile per-row client lookups.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Inspect the observed infrastructure beneath a workload Component (Priority: P1)

An operator opens a workload Component, such as a Docker container or Swarm service, and opens its Topology tab. For each current ComponentInstance with visible claims, the operator can see which compute Component it runs on, which network Components it attaches to, and which storage Components it mounts, including the exact mount destination. The operator can tell which importer Source reported each fact and when it was last observed.

**Why this priority**: This is the primary user value: it makes the topology already collected by the catalog understandable and trustworthy without requiring direct API use.

**Independent Test**: Seed or import a workload Component with multiple instances, multiple network attachments, repeated volume mounts at different destinations, and corroborating Sources. Open only the Topology tab and verify the forward inspection journey end to end. Value delivered: users can inspect current workload infrastructure facts even if reverse inspection is absent.

**Acceptance Scenarios**:

1. **Given** a workload Component whose instances have visible placement, attachment, and mount claims, **When** the user opens the Component's Topology tab, **Then** the forward view shows those facts grouped or labeled by their factual relation meanings without using dependency wording.
2. **Given** two instances of the same Component with different topology, **When** the forward view renders, **Then** each fact remains attributed to its specific subject instance, including environment and operational status.
3. **Given** one instance mounts the same storage Component at two destinations, **When** the forward view renders, **Then** the two mount facts remain distinguishable by destination.
4. **Given** two independent Sources report exact corroborating topology for the same subject, relation, target, and qualifier, **When** the claim is displayed, **Then** the user can inspect every independent provenance entry rather than seeing only the first reporter.
5. **Given** a visible target Component, **When** the user activates its identity in the topology view, **Then** the user can navigate to that target Component's detail page.
6. **Given** the topology view is visible, **When** the user inspects available actions, **Then** there are no controls to edit, suppress, infer, or author topology.

---

### User Story 2 - Inspect which workload instances target an infrastructure Component (Priority: P1)

An operator opens an infrastructure Component such as a Docker engine, network, or volume and switches the Topology tab to the reverse direction. The operator sees a bounded list of workload instances currently observed as running on, attaching to, or mounting that Component. The presentation makes clear that these are current provider-reported observations, not proof of causal dependency or failure impact.

**Why this priority**: Reverse inspection is the operational investigation path for shared infrastructure. Without it, users can see where one workload is hosted but cannot answer which workloads currently target one engine, network, or volume.

**Independent Test**: Seed an infrastructure Component targeted by multiple subject instances, including enough rows to paginate. Open the infrastructure Component's Topology tab, switch to the reverse direction, inspect row meaning and pagination. Value delivered: users can investigate shared-infrastructure observations even if forward workload inspection is absent.

**Acceptance Scenarios**:

1. **Given** visible reverse claims targeting an infrastructure Component, **When** the user chooses the reverse direction, **Then** each row identifies the subject ComponentInstance, its owning Component, the factual relation, and the relevant target context.
2. **Given** more reverse claims than fit on one page, **When** the user inspects the reverse view, **Then** totals and pagination controls are visible and no results are silently truncated.
3. **Given** a high-fan-out network or volume, **When** the user pages through reverse results, **Then** ordering remains stable and the user can continue through the bounded result set.
4. **Given** reverse topology is displayed, **When** the user reads the explanatory copy, **Then** it is framed as observed evidence and does not claim causality, impact, dependency, or Product-health meaning.
5. **Given** a subject Component in a reverse row, **When** the user activates its identity, **Then** the user can navigate to that Component's detail page.

---

### User Story 3 - Understand empty, hidden, gone, and unavailable topology honestly (Priority: P1)

A user opens topology for Components in different states: no topology-capable importer, topology disabled after facts were previously collected, no current claims, gone subject instances, or a failed read. The interface distinguishes what is visible, what is hidden by current Source configuration, what is merely absent, and what could not be loaded, without overstating certainty.

**Why this priority**: Observed topology is operational evidence. Misleading empty states or silent hiding would make users believe infrastructure facts do not exist when collection is disabled, degraded, or simply unavailable.

**Independent Test**: Exercise visible-empty, hidden-claims, include-gone, loading, error, forbidden, and not-found states directly against the Topology tab. Value delivered: users can trust state semantics independently of either direction's data rendering.

**Acceptance Scenarios**:

1. **Given** a Component with zero visible claims and zero hidden claims, **When** the topology view loads successfully, **Then** the user sees an empty state saying no visible observed topology was reported rather than an error or a claim that no topology exists in reality.
2. **Given** persisted claims hidden because their reporting Source is retired, unbound, or currently not opted in, **When** the topology view loads, **Then** a factual hidden-claims notice communicates the count without exposing hidden rows.
3. **Given** both visible and hidden claims exist, **When** the topology view renders, **Then** visible rows remain available while the hidden count remains disclosed.
4. **Given** gone subject instances exist, **When** the topology view first renders, **Then** they are excluded by default; when the user explicitly chooses to include them, they appear clearly labeled as `GONE` with their provenance context.
5. **Given** the topology read fails, **When** the error is displayed, **Then** the user sees a standard inline error with retry rather than a partial or silently empty topology.
6. **Given** a user without permission or a missing Component, **When** the topology read returns the corresponding access result, **Then** the interface uses the standard forbidden or not-found state and does not fabricate topology.

---

### User Story 4 - Return to and share a focused topology view (Priority: P2)

A user investigating topology can copy or reopen a Component detail URL that selects the Topology tab directly. The tab behaves as a first-class part of the detail page while preserving the existing Overview, Relationships, and Packages journeys.

**Why this priority**: Deep-linking and tab continuity make inspection usable during incident review and collaboration, but they are secondary to correct topology content and state semantics.

**Independent Test**: Open a Component detail URL with the topology tab selected, switch tabs away and back, and verify the existing detail journeys still work. Value delivered: shareable access to the inspection surface without regressing other Component detail tabs.

**Acceptance Scenarios**:

1. **Given** a valid Component detail URL selecting the Topology tab, **When** the page opens, **Then** the Topology tab is active and loads its own data.
2. **Given** an unknown or retired tab value, **When** the page opens, **Then** the detail page falls back using the standard validated-tab behavior rather than rendering a blank panel.
3. **Given** the Topology tab is added, **When** the user uses keyboard navigation and assistive technology, **Then** the tab, direction selector, pagination, expansion, and navigation controls remain operable with accessible names.
4. **Given** the feature is complete, **When** existing Overview, Relationships, Packages, and Product detail surfaces are inspected, **Then** their content and behavior are unchanged except for the added Component Topology tab.

---

### Edge Cases

- A manually created Component or Component with no instances has no forward claims; this must render as an honest empty state rather than a broken table.
- A workload Component may have several instances with different topology, including some instances with no visible claims.
- A subject may attach to multiple networks or mount multiple volumes; no rows may be flattened away.
- The same target may be mounted at multiple destinations; destination is part of the user-visible meaning.
- Exact corroboration from independent Sources should not duplicate the logical fact, but every provenance entry must remain inspectable.
- A Component can theoretically appear in both directions; the direction choice must make the active meaning explicit rather than blending rows.
- A high-fan-out infrastructure Component exceeds one page of reverse results; totals and continuation remain visible.
- A gone subject is included only by explicit choice and must never be visually blended into current observations.
- Hidden claims and zero visible claims can coexist; hidden evidence must not be exposed merely to make the view look complete.
- The core read cannot distinguish "topology collection unsupported or disabled" from "an authoritative empty set" when no rows exist; UI copy must therefore say no visible topology was reported, not that no topology exists.
- Retired targets remain excluded by the underlying read; the UI must not reintroduce them through another query or inference.
- A read or provenance link target may be missing or inaccessible; the primary topology row must still render its factual text safely.
- Narrow desktop viewports must remain usable without horizontal page overflow; dense tables may scroll internally where that is the established pattern.

## Requirements *(mandatory)*

### Functional Requirements

#### Inspection surface and navigation

- **FR-001**: Component detail MUST include a dedicated read-only **Topology** tab as a first-class validated tab with a shareable `?tab=topology` deep link.
- **FR-002**: The Topology tab MUST preserve the existing Component detail header, Overview, Relationships, and Packages behavior and MUST NOT move typed curated relationships into the topology surface.
- **FR-003**: The Topology tab MUST load topology data only for the active Component and MUST use the standard loading, error, forbidden, not-found, empty, pagination, and refetch conventions for asynchronous regions.
- **FR-004**: The topology surface MUST be read-only. It MUST NOT create, edit, suppress, infer, curate, or delete topology, dependency, Product, or health data.

#### Forward and reverse meaning

- **FR-005**: The Topology tab MUST provide an explicit direction choice between claims whose subject instances belong to the focused Component and claims that target the focused Component. The active direction's meaning MUST be visible in user-facing copy, and the two directions MUST NOT be blended into one undifferentiated list.
- **FR-006**: The forward direction MUST present current one-hop topology of the focused Component's instances: placement (`RUNS_ON`), network attachment (`ATTACHED_TO`), and storage mount (`MOUNTS`) facts.
- **FR-007**: The reverse direction MUST present current one-hop workload instances targeting the focused infrastructure Component, with bounded pagination and visible totals.
- **FR-008**: Relation meanings MUST be rendered as factual phrases such as "runs on", "attached to", or "mounts" rather than bare enum values or causal dependency wording.
- **FR-009**: The surface MUST NOT recursively traverse topology, render a multi-hop graph, infer missing links, or imply that placement/attachment/mount evidence proves impact or failure dependency.

#### Row content, identity, and provenance

- **FR-010**: Every displayed claim MUST preserve subject-instance attribution, including instance identity, environment, effective environment when different, external identity, and operational status.
- **FR-011**: Every displayed claim MUST identify the target Component with its name, category, provider, resource type, lifecycle where relevant, and navigation to its Component detail page when a valid target link exists.
- **FR-012**: Reverse rows MUST additionally identify and link the subject instance's owning Component so users can navigate from shared infrastructure to the workload. The read contract MUST carry that owning-Component identity explicitly rather than requiring fragile per-row client lookups.
- **FR-013**: `MOUNTS` claims MUST display the exact destination qualifier whenever present; mount rows with different destinations MUST remain distinguishable.
- **FR-014**: Every displayed claim MUST expose factual provenance: reporting importer or Source label, Source external identity where useful, latest run reference, creation time, and last-observed time. Provenance MUST be inspectable without raw UUID-only presentation where a readable label or link exists.
- **FR-015**: Exact visible corroboration MAY be presented as one logical claim only when every independent provenance entry remains available to the user; otherwise corroborating rows MUST remain distinguishable.
- **FR-016**: The UI MUST NOT add fixed stale thresholds, health interpretation, alerting, security wording, or causal analysis to factual provenance.

#### State, visibility, and scale semantics

- **FR-017**: Gone subject instances MUST be excluded by default. The Topology tab MUST provide an explicit include-gone control, and included gone subjects MUST be clearly labeled with operational status and factual last-observed context.
- **FR-018**: When the read reports hidden claims, the surface MUST disclose the hidden count factually while keeping hidden rows undisclosed. The notice MUST explain that visibility follows the reporting Source's current lifecycle and bound topology-enabled configuration without requiring the user to know internal configuration keys.
- **FR-019**: When no visible rows exist, the empty state MUST say that no visible observed topology was reported for the active direction. It MUST NOT claim that no topology exists, that collection definitely ran, or that an external system is healthy or unhealthy.
- **FR-020**: Loading, empty, hidden, error, forbidden, and not-found states MUST be visually and semantically distinguishable.
- **FR-021**: Paginated reads MUST expose total counts and stable continuation; the UI MUST NOT silently truncate high-fan-out topology or issue unbounded client-side accumulation as the primary inspection path.
- **FR-022**: Direction or include-gone changes MUST reset or reframe pagination so users cannot land on a misleading page of the newly selected result set.
- **FR-023**: The topology surface MUST remain keyboard operable and screen-reader understandable, with accessible direction, expansion, provenance, pagination, and navigation controls; meaning must not depend on color alone.
- **FR-024**: The topology surface MUST remain usable at the repository's supported desktop widths without introducing page-level horizontal overflow.

#### Boundaries, compatibility, and documentation

- **FR-025**: The feature MUST consume the observed-topology read contract with only an additive owning-Component reference extension for reverse-row identification. It MUST NOT require a new database migration, importer-contract change, topology write path, or production importer behavior change.
- **FR-026**: The feature MUST NOT change the existing typed Component Relationships payload, BOM surfaces, Product detail, Product Supporting-infrastructure surfaces, Product hierarchy, Product health, attention dashboard, importer behavior, or topology persistence/reconciliation semantics.
- **FR-027**: Product Supporting-infrastructure aggregation remains out of scope; this feature MUST NOT add a Product-level topology section or rollout.
- **FR-028**: User-facing catalog documentation MUST be updated in the same change to explain the Topology tab, forward/reverse meanings, empty/hidden/gone semantics, provenance, and the distinction from curated relationships.
- **FR-029**: The durable observed-topology decision record MUST be amended or back-referenced in the same change so the adopted Component inspection UX and its boundaries do not live only in this spec.
- **FR-030**: If implementation reveals that any API contract or documentation-generated surface must change, the corresponding controlled API documentation and documentation checks MUST be updated in the same change.
- **FR-031**: The feature MUST ship browser coverage for the topology inspection journeys it changes, including forward content, reverse pagination or high-fan-out behavior, hidden/empty states, include-gone behavior, deep-linking, and preservation of non-topology surfaces.

### Key Entities *(include if feature involves data)*

- **Component**: The focused catalog entity being inspected. It may be a workload whose instances report topology, an infrastructure target of topology, both, or neither.
- **ComponentInstance**: The instance-scoped subject of an observed-topology claim. Its environment and operational status are essential context.
- **Topology claim**: A current one-hop provider-reported fact with relation, subject instance, target Component, optional mount destination, and independent Source/run provenance.
- **Target Component**: The logical infrastructure Component targeted by a claim, such as compute, network, or storage inventory.
- **Reporting Source**: The provenance and visibility boundary for claims; current Source lifecycle and bound configuration determine whether rows are visible or hidden.
- **Direction**: The user's selected inspection meaning — forward from the focused Component's instances or reverse toward the focused Component as target.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In representative browser and component tests, 100% of visible placement, attachment, and mount fixtures render in the correct direction with correct subject-instance attribution, target identity, factual relation wording, and mount destination.
- **SC-002**: In corroboration fixtures, users can inspect 100% of independent provenance entries associated with a grouped logical claim.
- **SC-003**: In high-fan-out reverse fixtures, 100% of results remain reachable through visible pagination with accurate totals and no silent truncation.
- **SC-004**: In state fixtures, hidden, visible-empty, load-error, forbidden, not-found, default-gone-excluded, and explicitly included-gone presentations are distinguishable in 100% of tested cases.
- **SC-005**: Keyboard-only users can activate the Topology tab, change direction, inspect provenance, page results, and navigate to linked Components without a pointer in 100% of tested critical paths.
- **SC-006**: Regression coverage shows zero behavior changes to curated Component relationships, BOM, Product detail, Product hierarchy, Product health, importer execution, and topology persistence or reconciliation.
- **SC-007**: Documentation and decision-record updates ship in the same change, and all required documentation consistency checks pass.

## Assumptions

- The observed-topology core read contract shipped in spec 091 is sufficient except for one additive response enrichment: reverse rows need explicit owning-Component identity so the UI can identify and link the workload without fragile per-row lookups.
- Docker is currently the only production topology carrier, but the inspection surface must remain provider-neutral and must not hard-code Docker-specific relation meaning beyond the shared `RUNS_ON`/`ATTACHED_TO`/`MOUNTS` vocabulary.
- The default direction may be a predictable product decision as long as the user can explicitly switch directions and the active meaning is clear; implementation should avoid pretending that one direction is universally meaningful for every Component category.
- Provenance links may use existing Source and import-run detail surfaces where available, but this feature does not require new Source or run-detail capabilities.
- Hidden-claim counts are factual counts supplied by the read contract. The UI is not expected to infer why each hidden row is hidden beyond the supported current-binding explanation.
- Product Supporting-infrastructure UI is the next separate roadmap item and is intentionally excluded here.
- Exact visual arrangement — lanes, grouped cards, or tables — is a plan-stage UX decision within `docs/ux.md`, provided all content, state, accessibility, and scale requirements are met.
