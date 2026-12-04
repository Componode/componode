# Research: Component Topology Inspection

## Decision 1: Reverse-row owning-Component identity

**Decision**: Extend the observed-topology read response additively with a required `subjectComponent` reference on every claim item. Populate it in the backend's existing bounded query rather than making the frontend resolve `subjectInstance.componentId` through additional reads.

**Rationale**: Reverse rows must identify and link the workload Component. The existing response exposes only the owning Component id, while frontend detail routes are slug-based. Per-row detail reads would be N+1 traffic and list-search slug resolution would be fragile. A single join in the existing read preserves bounded behavior and makes ownership explicit for both directions.

**Alternatives considered**: keeping instance-only identity (fails the reverse inspection requirement), per-row `GET /components/:id` lookups (N+1 and still route-awkward), list-search resolution (ambiguous and unbounded), and a separate batch endpoint (more interface for less leverage).

## Decision 2: Read contract scope

**Decision**: Make the additive `subjectComponent` object required for every claim item, not reverse-only or optional.

**Rationale**: The subject instance always has an owning Component through the existing data model. A uniform required shape keeps the interface small and avoids direction-dependent parsing. Forward rendering can ignore redundant fields when they duplicate the focused Component, while reverse rendering uses them fully.

**Alternatives considered**: reverse-only population (direction-dependent contract), optional field (forces all clients to handle absence that cannot meaningfully occur), and embedding only `slug`/`name` (weaker than the existing Component reference shape).

## Decision 3: Presentation model

**Decision**: Use a dense server-paginated table inside a card, with expandable provenance rows, rather than a node-edge graph canvas.

**Rationale**: Observed topology here is one-hop, row-oriented evidence whose primary complexity is attribution, destination qualifiers, pagination, and provenance. A table matches the repository's data-heavy internal-tool UX, makes pagination and screen-reader order explicit, and avoids implying traversal or causal graph semantics. Existing graph canvases are reserved for curated one-hop relationship lanes where node position carries lane meaning.

**Alternatives considered**: reusing the Relationships graph (visually appealing but weak for paginated high fan-out and provenance), nested tree per instance (duplicates targets and complicates server pagination), and separate relation tables (fragments one paginated result set and creates repetitive empty regions).

## Decision 4: Direction labels and initial direction

**Decision**: Label forward mode **Instance topology** and reverse mode **Observed workloads**. Always start in forward mode when the tab opens.

**Rationale**: Forward mode is the focused Component's own instance evidence and is the least surprising default independent of category heuristics. The labels describe evidence direction without dependency wording. Direction-specific explanatory copy and empty states point infrastructure investigators to **Observed workloads**. Category-based or data-aware auto-selection would be non-deterministic, require extra queries, or encode carrier-specific assumptions into a provider-neutral surface.

**Alternatives considered**: reverse default for infrastructure categories (COMPUTE can be either workload or target), querying both directions to auto-select (extra requests and possible layout flip), technical `forward`/`reverse` labels (precise but poor user copy), and no default (adds a click before any value).

## Decision 5: Provenance presentation

**Decision**: Keep one logical claim per backend group and render a provenance count plus expandable per-Source details. The row-level freshness value is the latest `lastObservedAt` across visible provenance; expansion shows each entry's created and last-observed times, readable Source/importer identity, and links to Source/import-run detail when identifiers exist.

**Rationale**: This preserves exact corroboration without duplicate rows while keeping independent evidence inspectable. It also avoids pretending independent Sources observed at exactly the same time.

**Alternatives considered**: one row per provenance record (duplicates the logical fact), showing only the first provenance entry (loses evidence), and exposing raw UUIDs as primary text (fails readable-copy expectations).

## Decision 6: Hidden, empty, and gone semantics

**Decision**: Render hidden-count feedback as an informational notice independent of row rendering. Use direction-specific empty copy that says no visible observed topology was reported. Default-exclude gone subjects and provide an explicit **Include gone** control that resets page/expansion state.

**Rationale**: The read contract cannot prove why no rows exist, so copy must not claim external reality. Hidden rows must remain undisclosed while their existence is acknowledged. Gone subjects are reconciliation evidence and need explicit opt-in labeling.

## Decision 7: Pagination behavior

**Decision**: Reuse the standard `ListPagination` pattern with server-provided totals and the default page size 25. Reset to page 1 and clear expanded rows whenever direction or include-gone changes.

**Rationale**: The API already paginates grouped logical claims in stable relation/target/subject order. Reusing the established control preserves accessibility and avoids unbounded fetching.

## Decision 8: UX governance and durable decision record

**Decision**: Ship the surface unflagged, add `topology` to the canonical Component detail tab list in `docs/ux.md`, update `docs/using-the-catalog.md`, and amend ADR-136 with the Component inspection UI decision.

**Rationale**: The backend capability already exists; this is not a gap-flag fallback. The UX reference owns tab chrome, while ADR-136 owns the factual-topology boundary and must record that the reserved Component inspection UI has now landed without changing core semantics.

## Decision 9: Browser coverage shape

**Decision**: Convert the spec-092 negative UI assertion into positive regression coverage and add a focused Playwright journey spec for forward content, reverse owning-Component navigation, hidden state, include-gone behavior, pagination control presence, and `?tab=topology` deep-linking. Product surfaces remain asserted unchanged.

**Rationale**: The feature is UI-centered, so unit tests alone cannot satisfy the repository's browser-coverage rule. Direct database fixtures are appropriate because observed-topology write semantics are already covered by backend integration tests; the browser spec validates read/presentation behavior and catalog integrity.
