---
title: UX/UI reference
description: Design tokens, conventions, information architecture, and gap governance.
---

# UX & UI Reference — v1.1.0 baseline

> **Status**: Normative — ratified by ADR-103; this edition records the
> v1.1.0 redesign shipped by spec 029 (v0-generated design ported onto the
> existing stack). Feature specs and implementations MUST follow this
> document. Genuinely new binding decisions graduate to ADRs (ADR-104+).
> Where this file conflicts with a ratified ADR or the constitution, the
> more specific document wins.

This document is the single UX/UI reference for Componode: the design
system (tokens, components, patterns) plus the conventions every page must
follow. ADRs record _why_; this file records _what the UI must look like_.

---

## 1. Principles

1. **Data-heavy internal tool.** Density, scannability, and fast navigation
   beat visual flair.
2. **Desktop-first.** Optimized for ≥1280px, usable down to ~768px. The one
   sub-`md` concession is the off-canvas nav drawer (ADR-108).
3. **Hierarchy is the product.** The Composable Product Model must be visible
   in primary navigation and the primary Products view.
4. **Consistency over novelty.** Same table, same states, same badges, same
   page anatomy everywhere. Deviations need a reason in the spec.
5. **WCAG 2.1 AA is binding.** Keyboard reachability, focus-visible rings,
   4.5:1 contrast, screen-reader navigability — every page. Icon-only
   controls always carry an accessible name (`aria-label` or `sr-only` text).

---

## 2. Design tokens

All color/space/typography comes from the CSS custom properties in
`packages/frontend/src/ux/styles.css` and `index.css` — **never hardcoded**
hex or palette utilities (`bg-amber-500`, `text-red-600`) in components.

| Token group                                                                      | Role                                             |
| -------------------------------------------------------------------------------- | ------------------------------------------------ |
| `background`/`foreground`, `card`, `muted`, `accent`, `border`, `input`, `ring`  | Base surfaces and text                           |
| `primary`, `secondary`, `destructive`, `warning`, `info` (+ `-foreground` pairs) | Semantic emphasis — status tones come from these |
| `sidebar-*`                                                                      | Shell sidebar surfaces                           |
| `chart-1`…`chart-5`                                                              | Data visualization series only                   |
| `radius` scale (`rounded-md` etc.)                                               | Consistent cornering                             |

- **Dark mode** ships via `next-themes`; tokens carry dark values. Default
  follows `prefers-color-scheme`; a picker lives in Settings → Appearance.
- **Typeface** is bundled Geist Sans/Mono (`Geist Variable` /
  `Geist Mono Variable`, self-hosted through Fontsource) — matching the
  adopted prototype across auth and shell routes; `font-mono` resolves to
  Geist Mono with platform fallbacks.
- **Status tone mapping is centralized** in `src/ux/lib/domain.ts`
  (`*_META` tables: label + tone per enum). New enums get a META entry;
  components render `StatusBadge`/`*Badge` wrappers, never ad-hoc colors.
- **Density**: compact by default (`text-sm` tables, tight rows). A
  user-facing density preference ships via `ux.prefs` — comfortable is
  the default, compact tightens table rows (§10).

## 3. Component inventory

- **Primitives** (`src/ux/components/ui/`): the shadcn/Radix set —
  button, input, field, select, switch, checkbox, radio-group, textarea,
  input-group, dialog, alert-dialog, dropdown-menu, tabs, card, table,
  badge, avatar, skeleton, spinner, alert, tooltip, sonner toasts.
- **Patterns** (`src/ux/components/patterns/`):
  - `page-header` — `PageContainer` (+ `width="narrow"` for forms) and
    `PageHeader` (media/title/description/meta/actions).
  - `states` — `EmptyState`, `ErrorState`, `NotFoundState`, `ForbiddenState`,
    `TableSkeleton`. **Every async region uses these.**
  - `status-badge` — enum → tone chips (`StatusBadge`, `RoleBadge`,
    `LifecycleBadge`, `CredentialStatusBadge`, `RunStatusBadge`, …).
  - `primitives` — `MonoValue` (copyable ids), `RelativeTime` (null-tolerant
    "—"), `DescriptionList`, `ProviderMark`, `ListToolbar` (search +
    filter selects + result count), `ConfirmDialog`, `DangerZone`
    (type-to-confirm destructive block), `EntityHistory`, `ActivityFeed`,
    `FieldRow`/`SettingRow`.
- **Forms** (`src/ux/components/forms/`): `FormPage`/`FormSection` page
  anatomy and list editors — mutations wired by the owning page.

## 4. Information architecture

### Shell

Persistent collapsible sidebar (grouped: Catalog, Organization, Sources,
Administration; Admin hidden below `ADMIN`), slim header with breadcrumbs +
`Ctrl+K` command palette (real `/search` results + nav actions), Help/docs,
Notifications, theme toggle, user menu. Help opens the published docs;
Notifications links to Settings → Notifications (currently a governed G15
preview, with no unread count). Live nav pills are limited to real counts —
pending product-edge Suggestions (the dependency queue has its own segment
chip) and Import Agents needing attention — and are omitted
while loading, on error, at zero, or when the nav item is role-hidden. The
sidebar collapses to icons; the state persists per tab (`sessionStorage`).

### Route map (post-cutover `/` tree)

| Route                                                                                     | Page                                                                                               | Min role                            |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `/`                                                                                       | Dashboard                                                                                          | —                                   |
| `/attention`                                                                              | Attention worklist                                                                                 | —                                   |
| `/products`, `/products/new`, `/products/import`, `/products/:slug` (+`/edit`,`/history`) | Product tree, authoring, detail                                                                    | editor for writes                   |
| `/components`, `/components/:slug` (+`/promote`,`/history`)                               | Catalog, promotion, detail (includes Relationships and Topology tabs)                                            | editor for writes                   |
| `/component-groups`, `…/:slug`                                                            | Groups                                                                                             | —                                   |
| `/packages`                                                                               | Packages explorer — where-used rollup over the BOM                                                 | —                                   |
| `/suggestions`                                                                            | Suggestion queues — product-edge and dependency (`?kind=`) segments                                   | —                                   |
| `/importers`, `…/new`, `…/:id` (+`/edit`,`/runs/:runId`)                                  | Import operations                                                                                  | — (`new`, `edit` ADMIN)             |
| `/agents`, `/agents/:id`                                                                  | Import Agent fleet                                                                                 | ADMIN                               |
| `/sources`, `/sources/:id`                                                                | ImporterSource provenance                                                                          | — (retire/reactivate ADMIN via API) |
| `/lobs`, `…/:slug`, `/teams`, `…/:slug`                                                   | Org entities                                                                                       | editor for writes                   |
| `/users`, `/users/:id`                                                                    | User management                                                                                    | ADMIN                               |
| `/sessions`                                                                               | Own sessions                                                                                       | —                                   |
| `/credentials`, `…/new`, `…/:id` (+`/edit` rotate)                                        | Credential store                                                                                   | ADMIN                               |
| `/activity`                                                                               | Audit feed                                                                                         | ADMIN                               |
| `/settings/*`                                                                             | profile, appearance, security, notifications / workspace, authentication, session-policy, advanced | admin sections ADMIN                |
| `/login`, `/register`, `/auth/oidc/callback`                                              | Auth (no shell)                                                                                    | —                                   |

### Dashboard and attention (ADR-142)

- One layout for every role, in this order: **Needs attention**, **Catalog
  gaps**, **Inventory**. Actions depend on permission.
- Each panel reads separately and has its own loading, error, forbidden and
  empty state (`ux/components/dashboard/panel.tsx`). A failed read never renders
  as empty or healthy.
- A count equals the total of the list it links to; a count with no such list
  is not a link. Ratios read "n of d", or "no eligible records" when d is 0.
- The attention preview holds 10 rows, states the total over all matches and
  links to `/attention`, which keeps kind, search, sort and page in the URL.
- Source freshness renders with `FreshnessBadge` (state plus age) and is a URL
  filter on `/sources` and `/importers`, using the API values.

### Loading limits (ADR-142)

- Page modules under `ux/app` load with `React.lazy` inside the shell; auth
  pages stay eager.
- A page never downloads a whole collection to count or join it, reads data for
  a tab that is not open, or sends one request per row. Pickers the user opens
  are exempt (ADR-130 decision 6). Unit tests enforce this.

### Internal links

Routes never hand-write absolute paths — the `ux()` helper in
`src/ux/lib/paths.ts` prefixes every internal link, so the tree can be
mounted anywhere during staging.

## 5. Conventions

### Page anatomy

List pages: `PageHeader` (title/description/primary action) → `ListToolbar`
(search + filters + result count) → table/card collection → `ListPagination`
footer (row range, 25/50/100 rows-per-page, numbered pager). Primary lists are
server-paginated per spec 068 / ADR-130: `useListState` keeps page, size,
sort, order, `q` search, and filters in the URL (`page`, `size`, `sort`,
`order`, `q`, plus one param per filter), `useListSearch` debounces search
input before it hits the API, `SortableTableHead` columns map to the
endpoint's sort whitelist, and row titles use `TitleWithSummary` hover cards
fed only by fields already present in the list response. Detail pages:
`PageHeader` (badge meta + actions) → `Tabs` → tab content cards; the
`DangerZone` renders last. Detail pages resolve entities through
**filtered-list strategies** where the API lacks a detail GET (orgs, users).

### `?tab=` convention

Every tabbed detail page keeps the active tab in `?tab=` (replace, not
push) via the **`useValidatedTab` hook** — unknown or retired values fall
back to the first tab so deep links never render an empty panel. Product
detail's canonical tabs are `overview`, `map`, `components`, `dependencies`,
and `activity`; `?tab=map` is a first-class deep link (spec 062). Component
detail's canonical tabs are `overview`, `relationships`, `topology`, and
`bom`; `?tab=topology` deep-links observed topology (spec 093) and
`?tab=bom` deep-links the bill of materials (spec 073). Never
hand-roll `searchParams.get("tab")`.

### State matrix

| State           | Convention                                                                 |
| --------------- | -------------------------------------------------------------------------- |
| Initial loading | `TableSkeleton`/shaped `Skeleton` — no full-page spinners                  |
| Refetch         | Keep existing data (TanStack `placeholderData`); no layout shift           |
| Empty           | `EmptyState` — icon, one-line explanation, one primary action              |
| Error           | `ErrorState` with `errorMessage(err)` + retry                              |
| 403 Forbidden   | `ForbiddenState`/in-page notice; UI guards are advisory — the API enforces |
| 404             | `NotFoundState` linking back to the section root                           |

`errorMessage`/`isNotFound`/`isForbidden` in `src/ux/lib/api-state.ts`
classify API errors uniformly.

### Mapper rule

**No component reads API contracts directly.** API types convert to view
types through one mapper per entity under `src/api/mappers/` (`catalog`,
`dashboard`, `operations`, `suggestions`) — enum narrowing with
documented fallbacks, null-first-class fields kept explicit, masked
`keyHints` passed verbatim (never values). View types live in
`src/ux/lib/view-types.ts`; mappers are unit-tested.

**Carve-out (spec 069):** modules under `ux/` — components, page-level
list/table views, forms, detail views, and libs alike — MAY use
`import type` entity imports from `@/api/types` for prop and local
typing (view types remain preferred where they cover the needed
fields). This permits type imports only: runtime (value) imports of
API contracts, and any data fetching or transformation outside mappers,
remain forbidden.

### Mutations

TanStack Query hooks own all writes; `onSuccess` invalidates the read
query keys. Success → `toast.success`; failure → `toast.error(e.message)`
(API `message` already human-readable — never invent copy). Destructive
actions go through `ConfirmDialog`/`DangerZone` (type-to-confirm for
slugged entities); 409/423 conflicts surface as toasts, not crashes.
Simulated saves (`setTimeout`, optimistic fake rows) are forbidden in
shipped routes.

### Secrets

- Credential values are write-only: forms POST `secrets`, afterwards only
  masked `keyHints` render.
- `AGENT_MANAGED` credentials send `{env}`/`{file}` **references**, never
  values.
- Agent enrollment tokens display exactly once in `EnrollmentTokenPanel`
  (prefilled from `window.location.origin`) — never persisted or refetched.
- Password-reset tokens surface once in a toast for admin copy-out
  (`POST /auth/password/reset`); there is no email delivery yet.

### Formatting & voice

- Timestamps relative for recent events (`RelativeTime`), absolute on
  hover; nullable timestamps render "—".
- Slugs/ids in `font-mono`. Sentence case. Button labels are verbs.
- Domain terms verbatim (Component, ComponentInstance, DigitalProduct,
  ComponentGroup, Importer); edge names as phrases ("X consumes Y"),
  never bare enums.
- BOM vocabulary (spec 073): **Package** is a BOM row (one purl +
  version + scope); **Bill of materials** names the tab and export;
  **Found in** is the evidence column (lockfile, manifest, SBOM document,
  image layer, registry API, source control). *Add to catalog* and *Link*
  are the Phase-2 curation entry points (spec 075), rendered under the
  `bomCuration` flag; and no advisory/vulnerability wording of any kind
  appears on this surface (deferred, gap G40).

## 6. Auth surfaces

Login, register, and the OIDC callback live outside the app shell with the
two-column `AuthShowcase` layout. The backend redirects OIDC outcomes to
`/login?error=oidc_*`; the login page renders those inline. The callback
page renders `?error=` states and forwards to `/` on success — the session
cookie is already set by the backend 302.

## 7. Feature flags & gap governance

Runtime-flagged gaps live in **`src/ux/lib/flags.ts`**, each tied to a
detailed entry in **`researches/ux-rewrite-gaps.md`**:

- A flag is added **only** alongside its gap-registry entry (flagged
  surface, missing backend capability, resolution plan).
- The flagged UI renders its defined fallback — hidden column, disabled
  control, or a notice naming the gap — never a fake interaction.
- When the backend capability lands, the flag flips and the gap entry is
  marked resolved; gap specs are the next roadmap items after v1.1.0.

| Flag            | Surface                                                          | Fallback | Gap |
| --------------- | ---------------------------------------------------------------- | -------- | --- |
| `componentBom`  | Packages tab, Components-list BOM filter, coverage-card BOM line, run Packages tile | Hidden   | G36 |
| `packagesExplorer` | `/packages` page, sidebar item, Ctrl+K Packages group, BOM row-menu deep link | Hidden | G37 |
| `bomCuration`   | Add/Link curation dialogs, `/suggestions` dependency segment, In-catalog column + `catalog` filters, library detail + Show-libraries toggle + `libraryCounts` summary | Hidden   | G38 |
| `bomImporterEdges` | Edge provenance markers/badges on Relationships, Source + Import-run links, Used-by edge badge, Hide edge action | Hidden   | G39 |
| `productPackageRollup` | Packages tab on product detail (aggregated package inventory, declared markers, coverage, consumers) | Hidden   | G41 |

## 8. Scope boundaries

- ≥1280px optimized, ~768px usable; sub-`md` = nav drawer only (ADR-108).
- Product topology is a **read-only** view on the dedicated Product Map
  tab (ADR-118 Amendment 1 / ADR-127 Amendment 3). It shows related
  Products, ComponentGroup dependencies, and direct Component `DEPENDS_ON`
  targets as typed lanes (ADR-127 Amendment 2); Components reached only
  through a group stay inside the group node. Keyboard focus, selection,
  inspection, and `+N` expansion are view affordances; pan/zoom/drag/layout
  editing and edge authoring remain out of scope. Dependencies retains the
  list-form edge-authoring surface.
- Component detail has a separate **read-only Relationships** tab
  (ADR-128). It reuses the Product Map's accessibility patterns while
  preserving typed Component relation semantics; ComponentInstances remain
  nested children.
- Component detail also has a canonical **read-only Topology** tab
  (ADR-136 Amendment 1). It presents provider-reported one-hop observed
  topology as a server-paginated evidence table — not a graph — with
  forward **Instance topology** and reverse **Observed workloads**
  directions, expandable per-Source provenance, hidden-count disclosure,
  honest empty states, and explicit gone-instance inclusion. It must never
  use dependency, impact, composition, or health wording.
- Product detail keeps Supporting infrastructure inside the existing
  **Components** tab (ADR-136 Amendment 2): a compact scope summary plus one
  collapsed, keyboard-operable row affordance per reachable Component. The
  expanded panel is forward-only, read-only, server-paginated factual
  observed topology reusing the Component Topology row/provenance
  presentation. `aria-expanded`/`aria-controls` are required, include-gone
  is one surface-level control, hidden evidence is count-only, and copy
  must distinguish visible support, no visible support, and no reachable
  Components without causal, confidence, impact, composition, or health
  language. Tables use horizontal overflow at constrained widths; no silent
  truncation or client-side fan-out cap is acceptable.
- No dashboard widget customization, no notification backend, no TOTP —
  all flagged gaps, not hidden bugs.

## 9. Open decisions

Deferred — each needs its own ADR or spec:

- Interactive **graph** authoring of the COMPOSES DAG (read-only canvas
  ratified by ADR-118; list-form edge authoring shipped in spec 042 —
  canvas authoring is the remaining piece)
- In-app `/standards` + `/design-system` surfaces — `docs/ux.md` is the
  written baseline; a live catalog page needs its own spec
- Credential-form provider scaffolds — free-form key/value is the model
- Mobile/tablet support beyond the nav drawer
- Custom importer-form widgets beyond the schema-driven scope renderer
  (nested/complex fields stay on per-field JSON) — approved exceptions are
  the dedicated URL Check editor on Component detail (spec 051) and the
  nested Web/API profile/instance builder (ADR-126 / spec 058); the general
  importer-scope-form question remains open for other importers
- Notification delivery (gap G15), TOTP (gap G16), session concurrency
  controls (gap G17), workspace profile fields (gap G18), retention/export
  operations (gap G19)
