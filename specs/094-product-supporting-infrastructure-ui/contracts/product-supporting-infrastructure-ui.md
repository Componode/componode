# Contract: Product Supporting infrastructure UI

## Placement and navigation

- Product detail keeps its existing tabs. **Supporting infrastructure** lives inside the existing **Components** tab; no new top-level tab is added.
- The Components tab shows a compact support summary above or at the top of the existing components table.
- The existing curated Component rows remain primary. Support evidence is collapsed by default beneath each row and never appears as a composed Product, dependency edge, or Product Map node.
- The surface is read-only and available to users who can read Product detail.

## Scope summary

The summary communicates, in factual copy:

- how many reachable Components have visible reported supporting infrastructure;
- how many have no visible reported supporting infrastructure;
- how many persisted claims are hidden by current Source/config visibility when nonzero;
- the current **Include gone** mode.

It must not render these counts as health, risk, confidence, compliance, or coverage quality scores.

## Row identity and attribution

Each Product Component row continues to link to Component detail. Its identity area also exposes reachability attribution derived from `DepSource`:

- `Direct` for a direct Product dependency;
- `Group: {name}` for group-mediated reachability;
- `Inherited: {product name}` for reachability through a composed child Product.

When multiple paths exist, declared attribution (`DIRECT`/`GROUP`) is visually preferred over inherited attribution, and the Component appears only once. `CONSUMES_FROM` platform internals are never introduced into this surface by virtue of consumption alone.

## Expansion affordance

Every Component row exposes an accessible expansion control for Supporting infrastructure:

- when `visibleTargetCount > 0`, the collapsed label includes that distinct-target count (for example, `Supporting infrastructure (3)`);
- when zero, the label or expanded copy says no visible supporting infrastructure was reported;
- when hidden claims exist, a factual hidden-count indication is present without exposing hidden rows;
- expanding mounts the detail panel lazily for that Component only.

Expansion state does not author or alter data. Multiple rows may be expanded independently if the implementation finds that simpler; no accidental mutual exclusion is required.

## Detail panel

The detail panel is a compact forward-only adaptation of the Component Topology presentation:

| Column/content | Meaning |
| --- | --- |
| Fact | factual phrase: `runs on`, `attached to`, or `mounts` |
| ComponentInstance | effective environment, operational status, external identity; reported environment when different |
| Target component | target identity, category/resource type, lifecycle, and link to Component detail |
| Destination | exact mount destination or em dash |
| Last observed | latest visible `lastObservedAt` |
| Provenance | count plus expandable readable Source/run entries |

There is no direction toggle; the only meaning is forward topology of the expanded reachable Component. There are no write, suppress, infer, impact, or health controls.

## Include gone and pagination

- One **Include gone** control in the support summary header applies to the summary and every expanded detail panel.
- It is off by default.
- Changing it resets detail pagination/expansion state enough to avoid misleading stale pages.
- Detail pagination uses the standard server-backed pagination pattern with visible totals/ranges. No unbounded fetch-all or silent truncation is permitted.

## State contract

- Summary loading, summary error with retry, detail loading, detail error with retry, empty visible support, hidden-only evidence, forbidden, and not-found states are distinct.
- Empty copy says no visible supporting infrastructure was reported; it never says no infrastructure exists.
- Hidden copy explains visibility in user terms: reporting Source retired/unbound or current bound configuration does not enable observed topology.
- Copy must not use `DEPENDS_ON`, causal dependency, blast radius, impact, security, health, or composition wording for observed facts.

## Accessibility and responsiveness

- Expansion, provenance, include-gone, pagination, retry, and navigation controls are keyboard operable with accessible names.
- Expanded content is exposed through appropriate `aria-expanded`/`aria-controls` relationships.
- Meaning does not depend on color alone.
- The Components tab remains usable at supported desktop widths down to 768px without page-level horizontal overflow; dense tables may use established internal scrolling.
