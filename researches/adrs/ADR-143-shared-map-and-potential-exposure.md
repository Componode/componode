# ADR-143 — Shared product and component map, and potential exposure

> **Status:** Ratified (2027-01-02)
> **Research:** `researches/ux_frontend_evolution_research.md` (grilled 2027-01-02)
> **Amends:** ADR-103, ADR-118, ADR-127, ADR-128, ADR-136

## Context

The Product Map and the Component Relationships view are separate one-hop
implementations with the same lanes, selection, overflow and keyboard
mechanics. ADR-128 deferred a shared module until a second concrete
implementation showed a stable seam; that condition is now met. Neither view
can show a whole dependency path or answer which products could be affected by
a failing Component. The Relationships view also colours every edge as failing
when any instance of the centre Component is in `ERROR`.

## Decision

1. **One shared read-only map**, centred on a Digital Product or a Component. It
   preserves typed relations, their direction and group provenance, and replaces
   both existing canvases. Each page keeps its own tab and deep link.
2. **Three lenses.** *Dependencies* shows declared relations. *Potential
   exposure* shows products reachable under decision 5. *Infrastructure* shows
   observed topology. Lenses share nodes, selection and the inspector but never
   merge their edges. The Dependencies lens ships first.
3. **Reach.** The map opens at one hop, expands in place up to three, and can be
   recentred on any node. Layout is deterministic and scrolls horizontally.
   Focus, lens, depth and selection live in the URL. Pan, zoom, drag, manual
   layout and edge authoring remain out of scope.
4. **Bounded and honest.** One server read returns typed nodes and edges under a
   node cap. When the cap is reached the response and the map say the result is
   incomplete. Cycles between Components are visited once and marked. Hidden
   nodes are counted, including how many are in error. A list view offers the
   same content and is fully usable by keyboard. Colour marks a node's own
   status; an edge is never coloured as failing because its centre is.
5. **Potential exposure** starts at a Component or Product and follows, in
   reverse: Component `DEPENDS_ON` Component; then Product `DEPENDS_ON`
   Component, directly or through a ComponentGroup; then `COMPOSES` and
   `CONSUMES_FROM` between products. A start at a Product uses only the last
   step. Library components, `SOURCES_FROM`, `EXPOSES` and observed topology do
   not carry exposure. Retired products and Components are excluded. Each
   product counts once, with one shortest path shown and further paths
   disclosed. When traversal is capped, the count is labelled as a lower bound.
6. **Exposure is not health.** It never changes a health value or claims an
   outage. Copy says "potentially exposed".
7. **Infrastructure lens stays factual.** It follows ADR-136 wording and
   visibility, groups shared targets on the server, and may say "shared by N
   Components", never "single point of failure". The Topology evidence table
   remains the detailed view.

## Consequences

- A new bounded, authenticated graph read is added and documented per ADR-104.
  It is a typed response, not a polymorphic edge store (ADR-048 holds).
- The node cap is set by measurement in the map spec.
- Exposure can follow long paths; the shown path lets people judge relevance.

## Amendments to earlier ADRs

- **ADR-103** — `docs/ux.md` §8 map and topology boundaries change as above.
- **ADR-118** — the canvas covers Components and multiple hops; pan, zoom, drag
  and editing stay excluded.
- **ADR-127** — the one-hop limit becomes an opening depth of one, up to three.
- **ADR-128** — decision 6 (no shared graph module) and the one-hop limit are superseded.
- **ADR-136** — Amendment 1's table-only presentation gains a graph lens;
  claims, visibility and the separation from impact and health are unchanged.

## Rationale

Following Component-to-Component dependencies avoids a false all-clear: if
Checkout depends on `checkout-api`, which depends on `orders-db`, a failing
`orders-db` must list Checkout.

## Alternatives considered

- **Keep two maps** — rejected: every map feature would be built twice.
- **Keep topology out of the map** — rejected: a separate lens with factual
  wording keeps placement apart from cause.
- **Free canvas with pan and zoom** — rejected: higher accessibility cost for
  little gain at a bounded size.
- **Propagate health to consumers** — rejected, as in ADR-112.
- **Exposure through products only** — rejected: misses indirect dependents.
