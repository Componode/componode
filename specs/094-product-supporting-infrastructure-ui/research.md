# Research: Product Supporting Infrastructure UI

## Decision 1: Detail data source for expanded support rows

**Decision**: Reuse the canonical bounded component read, `GET /components/:id/observed-topology` in forward mode, when a Product Component row is expanded. Do not duplicate a second product-scoped claim serializer for row detail.

**Rationale**: The expanded rows mean exactly the same thing as Component forward topology: current one-hop claims whose subject instances belong to that Component. Reusing the canonical read preserves visibility, hidden-count, gone-instance, corroboration, target-lifecycle, pagination, and provenance semantics without drift. Because the rows are mounted only after user expansion, initial Product detail rendering does not fan out per-row requests. Observed topology is already catalog-visible to authenticated users, so the component read does not bypass Product authorization boundaries.

**Alternatives considered**: a product-scoped duplicate detail endpoint (more backend surface and semantic drift), embedding all detail in the Product detail response (unbounded fan-out), client-side fetching per row during initial render (N+1 and violates bounded initial rendering), and a target-level nested aggregation endpoint (complex pagination semantics for nested instances/provenance).

## Decision 2: Product summary aggregate endpoint

**Decision**: Add one authenticated, side-effect-free aggregate read: `GET /products/:slug/supporting-infrastructure/summary` with strict `includeGone` query validation. It computes counts over the same `productComponentScope` reachable set used by the Product Components tab and returns one compact entry per reachable Component plus scope totals.

**Rationale**: The spec requires visible target counts, scope coverage, and hidden-count disclosure before rows are expanded. Computing those counts by issuing one observed-topology request per Component would be an unbounded N+1 fan-out. A grouped aggregate query can count distinct visible target Components and hidden persisted claims in one bounded response shaped by the already materialized Product scope. The endpoint is summary metadata for rows already present in Product detail, not a new browsable list endpoint.

**Alternatives considered**: extending `GET /products/:slug` (slows and enlarges the primary detail read for users who never open the tab), per-component requests (N+1), a paginated summary list (the Components tab itself is currently an unpaginated detail collection and summary entries are metadata keyed to those rows), and deriving counts client-side from expanded rows only (collapsed affordances would be wrong or absent).

## Decision 3: Placement and interaction model

**Decision**: Put **Supporting infrastructure** inside the existing Product detail **Components** tab as progressive row expansion, with a compact scope summary above the table. Do not add another top-level tab or place observed infrastructure in the Product Map.

**Rationale**: This follows the support-topology research recommendation: curated dependencies remain primary, while imported support evidence is available underneath the relevant workload Component. Row expansion keeps attribution local and avoids implying that infrastructure is part of Product composition. A separate tab would detach facts from their owning workload; the Map is curated one-hop Product relationship topology and must not gain factual infrastructure nodes.

**Alternatives considered**: a dedicated Infrastructure tab (more discoverable but detached and redundant), expanding every row by default (noisy and expensive), Product Map nodes (implies graph/dependency meaning), and a flattened product-wide table (weak owning-Component context and difficult scope attribution).

## Decision 4: Row granularity

**Decision**: Render the backend-grouped logical claim rows returned by the existing observed-topology read — one row per relation, subject instance, target, and destination with corroborating provenance grouped — rather than merging multiple instances under target-level rows.

**Rationale**: Instance attribution is essential factual meaning. Merging across instances introduces nested fan-out and pagination problems: a shared target can have arbitrarily many contributing instances, each with independent provenance. The existing row granularity remains bounded and server-paginated. Concision is still preserved by collapsed rows and by the summary affordance counting distinct visible infrastructure targets, not raw rows.

**Alternatives considered**: target-level grouping with nested instance arrays (matches a visual ideal but creates unbounded nested payloads), client-side grouping per page (breaks ordering and hides cross-page contributions), and one row per provenance record (duplicates logical facts).

## Decision 5: Reachability attribution

**Decision**: Reuse the existing `DepSource` attribution already present in the Product detail response. Render declared attribution before inherited attribution when several paths exist: direct dependency first, then named group, then named composed child.

**Rationale**: The Product scope semantics are already correct and shared with the package roll-up. The UI mostly fails to surface them clearly today. Displaying the existing attribution in the Component identity cell avoids a new domain model and prevents group or inherited support context from being mistaken for a direct dependency.

**Alternatives considered**: adding duplicate attribution to the summary endpoint only (splits truth), changing Product dependency semantics (out of scope), and omitting attribution (fails the spec's trust boundary).

## Decision 6: Include-gone control scope

**Decision**: Use one **Include gone** control in the Components-tab support summary header. It applies to the summary aggregate and every expanded support panel, is off by default, and resets expanded-panel pagination through query/remount semantics.

**Rationale**: Gone inclusion is a visibility mode for the whole supporting-infrastructure surface. Per-row toggles would create inconsistent counts and make the scope summary impossible to interpret. A global control mirrors the Component Topology behavior while keeping the number of controls small.

**Alternatives considered**: per-row controls (inconsistent semantics), no include-gone support (fails spec), and a URL-global catalog preference (too broad for this local operational evidence).

## Decision 7: State and copy boundaries

**Decision**: Reuse the spec-093 copy and state rules wherever the same factual condition applies: visible rows are current provider-reported evidence; empty means no visible rows were reported, not absence in external reality; hidden rows are count-only; errors retry inline; no causal dependency, impact, security, or health wording.

**Rationale**: The Product surface is a presentation composition over the same topology evidence. Diverging copy would weaken the factual-vs-meaning boundary ratified by ADR-136.

## Decision 8: UX governance and durable decision record

**Decision**: Ship the surface unflagged, update `docs/using-the-catalog.md` and `docs/ux.md`, and amend ADR-136 with the Product Supporting-infrastructure presentation decision. No importer guide changes are needed because no importer behavior changes.

**Rationale**: The backend topology capability is already ratified and shipped. This feature is a read composition over it, not an experimental gap fallback. ADR-136 explicitly reserved this UX for a later specification and therefore owns the durable boundary amendment.

## Decision 9: Browser and backend coverage shape

**Decision**: Cover the aggregate endpoint with backend integration tests and cover the Product journey with a direct-database Playwright fixture. The browser fixture seeds Products, dependency edges, a group, composed-child inheritance, Components, instances, Sources/configs, and typed claim rows, then verifies expansion content, attribution, hidden state, include-gone behavior, pagination, summary counts, and non-regression of adjacent Product tabs.

**Rationale**: Topology persistence and reconciliation are already covered by specs 091/092. This feature's risk is incorrect product scope, count semantics, presentation, and state handling. Direct database fixtures keep browser coverage deterministic without re-testing importer write behavior.
