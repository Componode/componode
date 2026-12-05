# Tasks: Mobile navigation drawer closes on navigation (bugfix 095)

**Input**: Design documents from `/specs/095-bugfix-nav-drawer-close/`

**Prerequisites**: plan.md, spec.md, research.md, quickstart.md

**Tests**: Test-first is non-negotiable (constitution VI) and FR-007
requires regression coverage — failing tests precede the fix.

**Organization**: Tasks are grouped by user story to enable independent
implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

- Frontend source: `packages/frontend/src/`
- Frontend unit tests: `packages/frontend/src/test/unit/`
- Playwright journeys: `playwright/tests/journeys/`

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Reproduce the defect and confirm the failing baseline before
writing tests.

- [X] T001 Run the existing journey `cd playwright && pnpm e2e -- tests/journeys/app-shell.spec.ts` and confirm it currently passes only because of the `Escape` workaround (evidence for the fix diff)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: None — existing shell components and test seams (Vitest +
`matchMedia` stub in `packages/frontend/src/test/setup.ts`) already exist.

**Checkpoint**: Foundation ready — user story work can begin.

---

## Phase 3: User Story 1 - Narrow-viewport navigation lands on an interactive page (Priority: P1) 🎯 MVP

**Goal**: Below `md`, activating an in-drawer navigation link closes the
drawer automatically and the destination page is interactive (FR-001,
FR-002, FR-003).

**Independent Test**: At `innerWidth < 768`, open the drawer, click a nav
link, assert the `role="dialog"` is gone without Escape — in the unit
test and the Playwright journey.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T002 [P] [US1] Add a unit test in `packages/frontend/src/test/unit/` (new file e.g. `sidebar-mobile-nav.test.tsx`) rendering `SidebarProvider` + the sidebar inside a `MemoryRouter` at `window.innerWidth = 767`; open the drawer via `Toggle Sidebar`, click a nav `Link`, assert `role="dialog"` is removed. Include a case where the activated link targets the current route (same-route link still closes the drawer)
- [X] T003 [P] [US1] Update `playwright/tests/journeys/app-shell.spec.ts`: remove the `Escape` workaround and its issue-336 comment so the spec asserts `drawer.toHaveCount(0)` immediately after drawer navigation, then asserts the `Components` heading is visible/interactive — confirm it FAILS

### Implementation for User Story 1

- [X] T004 [US1] In `packages/frontend/src/ux/components/ui/sidebar.tsx`, in the `isMobile` `Sheet` branch, add a delegated `onClick` on the drawer content wrapper (or `SheetContent`) that calls `setOpenMobile(false)` when the click resolves to an anchor (`closest("a")`), so any in-drawer link activation — including same-route links — closes the drawer
- [X] T005 [US1] In `packages/frontend/src/ux/components/app/app-sidebar.tsx`, add a `useEffect` on `pathname` that calls `setOpenMobile(false)`, covering portaled links (Radix-portaled `DropdownMenuContent`), programmatic navigation, and back/forward while the drawer is open
- [X] T006 [US1] Run `cd packages/frontend && pnpm test` — confirm the new unit test passes and no existing tests regress

**Checkpoint**: User Story 1 delivers the MVP — drawer auto-closes on
primary navigation.

---

## Phase 4: User Story 2 - Focus is restored accessibly after drawer navigation (Priority: P1)

**Goal**: After drawer-driven navigation, focus lands on a visible,
reachable element (the `Toggle Sidebar` trigger), never inside the removed
dialog (FR-004).

**Independent Test**: After activating a nav link in the open drawer,
assert focus is on the trigger in the Playwright journey.

### Tests for User Story 2 ⚠️

- [X] T007 [US2] In `playwright/tests/journeys/app-shell.spec.ts`, after the drawer-count assertion, assert the `Toggle Sidebar` trigger is focused (`toBeFocused`) — confirm this reflects Radix `Dialog` close semantics

### Implementation for User Story 2

- [X] T008 [US2] Verify focus restoration comes free via `onOpenChange`/`setOpenMobile(false)` (research D2); if the assertion fails, add the minimal fix so close-on-navigation uses the same focus path as Escape/scrim

**Checkpoint**: US1 + US2 satisfy the ADR-108 accessibility contract for
navigation closes.

---

## Phase 5: User Story 3 - Every in-drawer link closes the drawer (Priority: P2)

**Goal**: Non-primary links in the drawer (logo/brand link, user-menu
destinations) also close it on activation (FR-006).

**Independent Test**: Unit test — activate the logo link inside the open
drawer and assert the dialog closes; cover the portaled user-menu path via
the `pathname` effect backstop.

### Tests for User Story 3 ⚠️

- [X] T009 [US3] Extend the unit test file from T002 with cases for the logo/brand link and a route-change-driven close (simulating portaled user-menu navigation) asserting the dialog is removed

### Implementation for User Story 3

- [X] T010 [US3] Confirm the delegated handler (T004) covers non-portaled links and the `pathname` effect (T005) covers portaled ones; adjust only if a test exposes a gap

**Checkpoint**: All in-drawer navigation surfaces close the drawer.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Verification and documentation gate for the whole change.

- [X] T011 Run `cd packages/frontend && pnpm lint && pnpm typecheck && pnpm test && pnpm build` — all clean
- [X] T012 Run the Playwright journey `cd playwright && pnpm e2e -- tests/journeys/app-shell.spec.ts` — passes without retries
- [X] T013 Documentation impact gate: audit the final diff (frontend shell behavior only — no endpoint, importer, env-var, or docs-page changes expected); run `pnpm --filter @componode/backend docs:api:check docs:importers:check docs:schema:check docs:sidebar:check docs:oracle:check` equivalents per AGENTS.md
- [X] T014 Flip `spec.md` Status `Draft` → `Shipped` in the ship commit and update `docs/roadmap.md` (mark the bugfix shipped, revise the Next entry) per speckit-auto ship criteria

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — baseline reproduction only
- **Foundational (Phase 2)**: Nothing required — proceeds immediately
- **US1 (Phase 3)**: Core fix — T002/T003 tests in parallel, then T004/T005, then T006 verify
- **US2 (Phase 4)**: Depends on T004/T005 existing (close path determines focus behavior)
- **US3 (Phase 5)**: Depends on T004/T005 — extends coverage of the same mechanism
- **Polish (Phase 6)**: Depends on all stories

### User Story Dependencies

- **US1 (P1)**: Independent — contains the implementation
- **US2 (P1)**: Builds on US1's close path; independently testable via the journey focus assertion
- **US3 (P2)**: Builds on US1's mechanism; independently testable via unit cases

### Parallel Opportunities

- T002 and T003 (different files) can run in parallel
- Within implementation, T004 and T005 touch different files and can run in parallel

---

## Parallel Example: User Story 1

```bash
# Write both failing tests together:
Task: "Unit test drawer close on nav link in packages/frontend/src/test/unit/sidebar-mobile-nav.test.tsx"
Task: "Drop Escape workaround in playwright/tests/journeys/app-shell.spec.ts"

# Then implement both seams together:
Task: "Delegated link-close in packages/frontend/src/ux/components/ui/sidebar.tsx"
Task: "pathname effect in packages/frontend/src/ux/components/app/app-sidebar.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. T001 baseline reproduction
2. T002 + T003 failing tests → T004 + T005 fix → T006 verify
3. **STOP and VALIDATE**: drawer auto-closes on primary navigation
4. US2 + US3 add the remaining contract coverage; Phase 6 gates the ship

### Incremental Delivery

Single-commit bugfix — all phases land in one PR to `main`; the phase
order keeps test-first discipline.

## Phase 7: Review

- [X] T015 Close the drawer when a portaled user-menu link targets the current route (FR-002, FR-006) — `code-review: spec` (partial)
