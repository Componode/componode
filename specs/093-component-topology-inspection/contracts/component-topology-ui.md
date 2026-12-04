# Contract: Component topology inspection UI

## Navigation and activation

- Component detail gains a canonical **Topology** tab with deep link `?tab=topology`.
- The tab is unflagged because the backend capability exists; no gap flag is added.
- The panel owns its own async state and loads through `useObservedTopology` only for the active Component and selected parameters.

## Controls and meanings

- Direction control:
  - **Instance topology** = forward claims whose subject instances belong to the focused Component.
  - **Observed workloads** = reverse claims targeting the focused Component.
- Initial direction is **Instance topology**.
- Direction copy must state that rows are current provider-reported observations and must not use causal dependency, impact-analysis, or Product-health wording.
- **Include gone** is explicit and off by default. Changing it or direction resets to page 1 and clears expanded rows.

## Table content

One row per backend-grouped logical claim:

| Column/content | Forward | Reverse |
| --- | --- | --- |
| Factual relation | `runs on` / `attached to` / `mounts` | same |
| ComponentInstance | effective environment, status, external identity; reported environment shown when different | same |
| Linked Component | target Component | owning subject Component from `subjectComponent` |
| Destination | exact mount destination or em dash | same |
| Freshness | latest visible `lastObservedAt` | same |
| Provenance | count plus expandable details | same |

Expansion shows every provenance entry: readable Source label/importer identity, Source external identity where useful, created and last-observed times, and links to Source detail/import run when identifiers exist. Raw UUIDs are never the primary readable label.

## State and scale contract

- Hidden count appears as an informational notice when `visibility.hiddenClaimCount > 0`; hidden rows are never rendered.
- Empty copy says no visible observed topology was reported for the active direction and does not assert external reality.
- Loading, empty, error, forbidden, and not-found states use standard UX patterns.
- Server pagination uses the standard list pagination pattern with visible totals/ranges; no silent truncation or unbounded fetch-all primary path.
- The control set, row expansion, links, and pagination are keyboard-operable with accessible names; color is not the sole carrier of meaning.
- No edit, suppression, inference, traversal, Product rollup, or health-control affordance appears.

## Copy boundaries

Approved factual relation phrases are “runs on”, “attached to”, and “mounts”. Do not label observed topology as `DEPENDS_ON`, “dependency”, “impact”, “blast radius”, “critical”, “healthy/unhealthy infrastructure”, or Product composition.
