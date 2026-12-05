# Implementation Plan: Mobile navigation drawer closes on navigation (bugfix 095)

**Branch**: `bugfix/095-nav-drawer-close` | **Date**: 2026-12-05 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/095-bugfix-nav-drawer-close/spec.md`

## Summary

Below `md`, the app-shell navigation drawer (Radix `Sheet` driven by
`SidebarProvider.openMobile`) stays open after the user activates an
in-drawer link, leaving the destination page inert — an ADR-108
accessibility-contract violation ("closes on Escape/scrim/navigation",
focus returns to the trigger). Fix: close `openMobile` on in-drawer link
activation and on any route change, keeping Radix's existing focus
restoration; regression coverage via a frontend unit test and the existing
Playwright `app-shell` journey with its Escape workaround removed.

## Technical Context

**Language/Version**: TypeScript (React 19, Vite) — `packages/frontend`

**Primary Dependencies**: Radix `Sheet`/`Dialog` primitives via
`src/ux/components/ui/sidebar.tsx`, `react-router-dom` (`Link`,
`useLocation`), Tailwind, shadcn/ui patterns

**Storage**: N/A (sessionStorage only for the desktop collapse key —
unchanged)

**Testing**: Vitest + Testing Library unit tests
(`packages/frontend/src/test/unit/`, `matchMedia` stubbed in
`src/test/setup.ts`); Playwright journeys (`playwright/tests/journeys/`)

**Target Platform**: Web SPA (desktop-first; `<md` graceful degradation per
ADR-108)

**Project Type**: pnpm workspace / web application

**Performance Goals**: N/A — behavior fix, no perf surface

**Constraints**: ADR-108 chrome rules (single nav source, mutually
exclusive chrome, `Ctrl+B`); no `react-router-dom` dependency inside
`src/ux/components/ui/` primitives (none today); GET-side-effect rule not
exercised

**Scale/Scope**: One component file + one unit test file + one Playwright
spec edit; no API, schema, or importer surface

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Notes |
|-----------|--------|-------|
| I. Single-Organization | Pass | No tenant surface |
| II. Importer-First | Pass | No importer surface |
| III. Two-Level Taxonomy | Pass | No taxonomy change |
| IV. Environment-as-Instance | Pass | No lifecycle/status change |
| V. Factual vs. Meaning | Pass | No graph/edge change |
| VI. Test-First | Pass | Failing unit + journey coverage precede the fix; Playwright coverage ships with the spec |
| VII. Observability | Pass | No runtime code path needing instrumentation (pure client behavior) |

Post-design re-check: unchanged — design touches only
`packages/frontend` shell components and tests.

## Project Structure

### Documentation (this feature)

```text
specs/095-bugfix-nav-drawer-close/
├── plan.md              # This file
├── research.md          # Close-seam decision record
├── quickstart.md        # Validation scenarios
└── tasks.md             # /speckit-tasks output
```

`data-model.md` and `contracts/` are intentionally absent: the change adds
no entities and no external interface — the behavioral contract is
ADR-108 §5 plus the spec's FRs.

### Source Code (repository root)

```text
packages/frontend/src/
├── ux/components/app/app-sidebar.tsx   # In-drawer links close openMobile
├── ux/components/ui/sidebar.tsx        # Sheet content: delegated link-close
└── test/unit/                          # Drawer-closes-on-navigation unit test

playwright/tests/journeys/app-shell.spec.ts  # Drop Escape workaround; assert auto-close
```

**Structure Decision**: The close seam lives in the app shell layer
(`app-sidebar.tsx`, which already owns router context via `useLocation`)
plus a delegated link handler inside the `Sheet` content in the sidebar
primitive. The generic `SidebarProvider`/`ui/sidebar.tsx` stays free of a
`react-router-dom` dependency, matching the current `ui/` boundary.

## Changes

| File | Change |
|------|--------|
| `packages/frontend/src/ux/components/ui/sidebar.tsx` | In the `isMobile` `Sheet` branch, close the drawer when a click reaches an anchor inside `SheetContent` (delegated `onClick` → `setOpenMobile(false)`), so every non-portaled in-drawer link — current and future — dismisses the drawer, including same-route links. |
| `packages/frontend/src/ux/components/app/app-sidebar.tsx` | `useEffect` on `pathname` → `setOpenMobile(false)`, covering portaled links (user menu renders in a Radix portal outside `SheetContent`), programmatic navigation, and back/forward while the drawer is open. |
| `packages/frontend/src/test/unit/*.test.tsx` | New unit test: mobile `SidebarProvider` + `MemoryRouter`, open the drawer, activate a nav link, assert the dialog is removed (and a same-route link activation also closes it). |
| `playwright/tests/journeys/app-shell.spec.ts` | Remove the `Escape` workaround and its issue-336 comment; assert `drawer.toHaveCount(0)` immediately after navigation; assert focus returns to the `Toggle Sidebar` trigger. |

## Test seams

- **Unit** (`packages/frontend`): `window.innerWidth = 767` + the existing
  `matchMedia` stub drives the mobile branch; render the sidebar inside a
  `MemoryRouter`, open via the trigger, click a nav `Link`, assert
  `role=dialog` unmounts. Second case: a link to the current route also
  closes.
- **Playwright** (`app-shell.spec.ts`): the failing assertion from the
  issue (`toHaveCount(0)` after drawer navigation, no Escape) becomes the
  regression test; add a trigger-focus assertion for the accessibility
  contract.

## Risks

- Delegated click handling runs for any anchor in the sheet — external
  links inside the drawer would also close it; acceptable (navigating away
  always should) and there are none today.
- Radix focus restoration targets the trigger on close; the link element
  is unmounted with the dialog, so no extra focus code is needed. Verified
  by the journey assertion.
- Portal-rendered user-menu links escape the delegated handler; the
  `pathname` effect is the backstop — same-route user-menu links are not
  expected to exist (settings links always change route).
