# Bugfix Specification: Mobile navigation drawer closes on navigation

**Feature Branch**: `bugfix/095-nav-drawer-close`

**Created**: 2026-12-05

**Status**: Shipped

**Input**: User description: "Assess and fix issue #336 — below the `md` breakpoint, the application shell's navigation drawer remains open after the user activates a primary navigation link. ADR-108's accessibility contract says the drawer closes on Escape/scrim/navigation and returns focus appropriately."

## Problem and Root Cause

Below the `md` breakpoint (768px), the persistent sidebar is replaced by an off-canvas navigation drawer per ADR-108. When a user opens the drawer and activates a primary navigation link, the application navigates to the destination route, but the drawer remains open: the dialog stays present and the underlying page remains inert and hidden from assistive technology. The user must perform a second, undocumented dismissal action (Escape, scrim, or the toggle) before the destination page is usable.

The root cause is that the drawer's open state is not tied to navigation. The in-drawer navigation links perform client-side route changes, and nothing in the shell closes the drawer in response — the drawer's only close paths are its explicit dismissal affordances. ADR-108's accessibility contract explicitly lists navigation as a close path, so this is a contract violation, not a new feature.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Narrow-viewport navigation lands on an interactive page (Priority: P1)

A user on a viewport below the `md` breakpoint opens the navigation drawer, activates a primary navigation link, and arrives at the destination page with the drawer already closed — no extra dismissal step required.

**Why this priority**: This is the reported defect and the primary flow the drawer exists to serve. A drawer that stays open after navigation blocks the entire page behind an inert overlay, making the app effectively unusable on narrow viewports after every navigation.

**Independent Test**: At a viewport below 768px, open the drawer via the toggle, activate a primary navigation link, and verify the browser navigates, the drawer dialog is gone, and the destination page is immediately interactive without any further dismissal action.

**Acceptance Scenarios**:

1. **Given** the drawer is open at a viewport below `md`, **When** the user activates a primary navigation link, **Then** the application navigates to the destination route and the drawer closes automatically without Escape, scrim, or toggle input.
2. **Given** the drawer has closed after navigation, **When** the destination page renders, **Then** the page content is interactive and is not left in an inert or assistive-technology-hidden state.
3. **Given** the drawer is open at a viewport below `md`, **When** the user activates a navigation link pointing at the current route, **Then** the drawer still closes.

---

### User Story 2 - Focus is restored accessibly after drawer navigation (Priority: P1)

A keyboard or assistive-technology user who triggers navigation from the drawer is not left with focus on a removed or hidden element; focus is returned to an accessible, visible place consistent with the existing close behavior.

**Why this priority**: ADR-108's accessibility contract pairs close-on-navigation with focus return. Closing the drawer without restoring focus strands assistive-technology users inside content that no longer exists, which is as severe as the drawer staying open.

**Independent Test**: At a viewport below `md`, open the drawer, activate a navigation link, and verify focus lands on a visible, reachable element (the drawer trigger) rather than a detached or hidden node.

**Acceptance Scenarios**:

1. **Given** the drawer closes after in-drawer navigation, **When** focus is inspected, **Then** focus rests on a visible, reachable element — the drawer trigger — consistent with the drawer's existing Escape/scrim close behavior.
2. **Given** a screen-reader user activates an in-drawer navigation link, **When** navigation completes, **Then** focus is never left on a node inside the removed drawer dialog.

---

### User Story 3 - Every in-drawer link closes the drawer (Priority: P2)

Any link rendered inside the drawer — primary navigation items, the brand/logo link, and user-menu destinations — closes the drawer on activation, not just the primary navigation links.

**Why this priority**: The accessibility contract says the drawer closes on navigation; partial coverage would reintroduce the defect through less-traveled paths. These links are less frequent than primary navigation, hence P2.

**Independent Test**: At a viewport below `md`, open the drawer and activate each non-primary link present in the drawer (logo, user-menu destinations); verify the drawer closes on each.

**Acceptance Scenarios**:

1. **Given** the drawer is open at a viewport below `md`, **When** the user activates the brand/logo link, **Then** the application navigates and the drawer closes.
2. **Given** the drawer is open at a viewport below `md`, **When** the user activates a user-menu destination link (e.g., a settings page), **Then** the application navigates and the drawer closes.

---

### Edge Cases

- The activated link targets the current route (no effective route change): the drawer still closes because dismissal follows link activation, not only a location transition.
- A route change occurs by means other than an in-drawer link while the drawer is open (e.g., programmatic navigation, browser back/forward): the drawer does not remain open over the new route.
- The viewport crosses `md` while the drawer is open: the existing mutually-exclusive-chrome behavior (drawer state cleared on the media-query change) remains in effect.
- Rapid open → navigate → reopen sequences: the drawer never ends up stuck open over an interactive destination page.
- Desktop (`≥md`) behavior is untouched: the persistent sidebar has no drawer and nothing about its collapse/expand or `Ctrl+B` behavior changes.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: When the navigation drawer is open below the `md` breakpoint and the user activates any navigation link rendered inside the drawer, the drawer MUST close automatically without requiring Escape, scrim, or toggle input.
- **FR-002**: The drawer MUST close on in-drawer link activation even when the target route is the current route (no effective location change).
- **FR-003**: After the drawer closes on navigation, the destination page MUST be fully interactive — no residual inert attribute or assistive-technology-hidden state applied to page content.
- **FR-004**: When the drawer closes on navigation, focus MUST be returned to a visible, reachable element consistent with the drawer's existing close behavior (the drawer trigger), never left inside the removed dialog.
- **FR-005**: The fix MUST NOT alter desktop (`≥md`) sidebar behavior, the single-nav-source rule (ADR-108 point 2), or the drawer's existing dismissal paths (Escape, scrim, trigger, `Ctrl+B`, and media-query crossover).
- **FR-006**: The fix MUST cover every navigation link rendered inside the drawer, not only the primary navigation items.
- **FR-007**: The regression journey for this defect MUST assert automatic close on navigation without an explicit dismissal workaround.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In automated tests at a viewport below `md`, activating a primary navigation link from the open drawer results in a closed drawer (dialog absent) in 100% of runs, including test retries, with no manual dismissal.
- **SC-002**: After drawer-driven navigation, the destination page is interactive with no residual inert/aria-hidden state in 100% of tested journeys.
- **SC-003**: Focus lands on a visible, reachable element after drawer-driven navigation in 100% of tested journeys.
- **SC-004**: 100% of previously passing application-shell and desktop-sidebar tests continue to pass, confirming no regression to explicit dismissal paths or `≥md` behavior.

## Assumptions

- The drawer component already restores focus to its trigger on close through its existing dialog semantics; the fix needs no custom focus management beyond triggering that same close path.
- "Navigation" means activation of any link rendered inside the drawer; closing on activation (rather than only on a completed route change) covers both new-route and same-route links.
- The drawer exists only below `md`; nothing in this fix implies additional sub-`md` layout work beyond ADR-108's scope.
- Updating the existing application-shell journey to assert auto-close (removing its explicit dismissal workaround) is the canonical regression coverage for this defect.
