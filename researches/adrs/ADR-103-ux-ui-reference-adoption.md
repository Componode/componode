### ADR-103 — UX/UI reference adoption: sidebar shell, tree-first products, theming

> **Status:** Ratified

**Context**: Until now UX/UI decisions were scattered across unrelated ADRs
(ADR-010 stack, ADR-042 importer forms, ADR-072 error UX, ADR-080 pagination)
plus a WCAG AA mandate in spec 001 — or left entirely implicit. There was no
defined information architecture, no page templates, no state conventions, no
theming decision, and no UX at all for the headline concept (the Composable
Product Model). The flat top-nav does not scale past ~7 items, and the
dashboard was a duplicate link grid.

**Decision**: **Adopt `docs/ux.md` as the normative UX/UI reference.** All
feature specs and frontend implementations MUST follow it. Its binding
decisions:

1. **Sidebar shell**: persistent left sidebar with grouped sections (Catalog /
   Sources / Administration), collapsible to icons; slim top bar for
   breadcrumbs + identity. Replaces the flat top-nav.
2. **Tree-first Products view**: `/products` is an expandable indented
   COMPOSES tree (capability roots → platform children); search/filter
   flattens to a list. Node-edge graph visualization is deferred and requires
   its own ADR before implementation.
3. **Standard page anatomy**: list pages = header + filter bar +
   sortable table + pagination, filters in URL query; detail pages =
   breadcrumbs + entity header + tabs, same template for all entities.
4. **State matrix**: skeletons (not spinners), standard empty-state block with
   primary action, inline page/section errors with retry, distinct 403/404
   states.
5. **Theming**: dark mode shipped (system default + user-menu toggle,
   token-only colors), one accent `--primary` hue replacing the all-grayscale
   stock theme, compact density.
6. **Scope**: desktop-first (≥1280px optimized, usable ≥768px); no mobile
   design promise — recorded as a decision, revisitable only via spec.
7. **Global search**: `Ctrl+K` command palette is a v1 feature.
8. **Dashboard**: health + attention layout (attention-needed → stat cards →
   importer status → empty-install getting-started variant); the doc records
   layout intent only — the real dashboard requires its own feature spec.

**Rationale**: Componode's UX was emergent from implementation rather than
designed, and its core differentiator (product composition) was invisible in
the UI. A single normative doc gives specs a reference the way
`docs/data-model.md` does for schema, while keeping the decision _record_ in
the ADR stream per project convention. The specific choices favor
catalog-management workflows (list/tree-shaped, dense, keyboard-friendly)
over graph exploration; the deferred items (graph canvas, mobile, activity
feed, customizable dashboard, custom importer widgets, density toggle) are
recorded as open decisions so they cannot silently drift back in.

**Consequences**: Existing pages predate this ADR (top-nav shell, link-grid
dashboard, stub `products.tsx`); conformance happens per-feature through the
spec-kit workflow, not a big-bang refactor. `docs/ux.md` §11 lists the open
decisions; each graduates to its own ADR or spec before implementation.

---

**Amended by ADR-118**: the "no in-app graph canvas" boundary on the product
Map is relaxed — a read-only relations canvas is ratified. Interactive graph
authoring remains out of scope (gap G31, needs its own ADR/spec).

---

**Amended by ADR-126**: `docs/ux.md` §9 approves the nested Web/API
profile/instance builder as a scoped custom importer-form control; the
general nested schema-renderer boundary is unchanged.

---

**Amended by ADR-127**: the Product Map topology retains the read-only,
data-true canvas constraints and, by Amendment 3, lives on a dedicated Map
tab while Dependencies keeps authoring/list workflows.

---

**Amended by ADR-128**: Component detail gains a typed, read-only
Relationships tab with nested ComponentInstances.

---

**Amended by spec 062**: `docs/ux.md` now ratifies bundled Geist Sans/Mono
and applies the `.ux-root` token scope at document level so public auth
routes and portal-rendered chrome share the prototype visual baseline.

---

**Amended by spec 069**: `docs/ux.md` §5 gains a carve-out permitting
`import type` entity imports from `@/api/types` across `ux/` modules
(components, forms, detail views, libs) when useful for prop and local
typing — type-only imports carry no runtime coupling; value imports and
data fetching outside mappers remain forbidden.

## Amendment — observed component topology (ADR-136)

ADR-136 reserves observed-topology UX for later specs. Any such UI must show instance-scoped factual evidence and hidden/empty states honestly; the core backend slice ships no Component or Product topology UI.

---

**Amended by ADR-142**: navigation groups, dashboard hierarchy and populations,
the shared chart frame, and structural loading limits. See [ADR-142](./ADR-142-dashboard-evidence-and-navigation.md).

---

**Amended by ADR-143**: one shared read-only map with three lenses, up to three
hops, replaces the separate Product and Component canvases. See [ADR-143](./ADR-143-shared-map-and-potential-exposure.md).

`docs/ux.md` changes in the spec that ships each part.
