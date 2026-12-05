# Research: Mobile navigation drawer closes on navigation

**Feature**: `095-bugfix-nav-drawer-close`
**Date**: 2026-12-05

## Decision log

### D1 — Close on link activation plus route change, not route change alone

**Decision**: Two complementary close paths: (a) a delegated click handler
on the mobile `SheetContent` that calls `setOpenMobile(false)` when a click
lands on an anchor, and (b) a `pathname` effect in `AppSidebar` that closes
`openMobile` on any route transition.

**Rationale**: ADR-108 says the drawer "closes on … navigation", and FR-002
requires closing even when the activated link targets the current route —
a no-op for `react-router` location state, so a location-only subscription
cannot satisfy it. Link activation is the reliable trigger for in-drawer
links. The route-change backstop covers cases where the activating element
lives outside `SheetContent` (Radix-portaled `DropdownMenuContent` for the
user menu) and non-link navigation (programmatic, back/forward).

**Evidence**: `sidebar.tsx` renders the mobile nav inside
`<Sheet open={openMobile} onOpenChange={setOpenMobile}>`; the links are
plain `react-router` `Link` components (`app-sidebar.tsx:98`) that never
touch `openMobile`. `DropdownMenuContent` portals to `document.body`, so
clicks there cannot bubble to a `SheetContent` handler.

**Alternatives considered**:

- Per-link `onClick` wiring in `AppSidebar` — rejected: needs a handler at
  every link site, easy to miss future links, and still cannot catch the
  portaled user-menu items without more plumbing.
- `useLocation` inside `ui/sidebar.tsx` — rejected: `ui/` primitives have
  no `react-router-dom` dependency today; keep the boundary.
- Radix `SheetClose` around each link — rejected: same per-site wiring
  problem and adds nothing over the delegated handler.

### D2 — Rely on Radix focus restoration

**Decision**: Close through `onOpenChange`/`setOpenMobile(false)` and let
Radix `Dialog` restore focus to the trigger — no custom focus management.

**Rationale**: Radix `Dialog` tracks the trigger/content pair in one root
and restores focus on close; the activated link unmounts with the dialog,
so focus must move regardless. The existing Escape/scrim paths already
behave this way; closing via `onOpenChange` is the identical code path, so
FR-004 is met by construction and verified by the journey's focus
assertion.

**Alternatives considered**:

- Imperative `trigger.focus()` after close — rejected: duplicates what
  Radix already does and risks racing the close animation.

### D3 — Regression coverage at unit + journey level

**Decision**: Update the existing `app-shell.spec.ts` journey to assert
auto-close (drop the `Escape` workaround added for issue #336) and add a
frontend unit test driving the mobile branch with `window.innerWidth` and
the repo's `matchMedia` stub.

**Rationale**: Constitution VI requires a failing test before the fix and
Playwright coverage for the changed surface; the issue's own evidence is
the failing `toHaveCount(0)` assertion. A unit test additionally pins the
same-route-link edge case (FR-002), which the journey doesn't exercise.

**Alternatives considered**:

- Journey-only coverage — rejected: the same-route edge case would go
  untested and the delegated-handler contract would be unprotected against
  refactors.
