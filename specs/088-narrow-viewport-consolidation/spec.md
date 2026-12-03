# Feature Specification: CI Speed Narrow Viewport Consolidation

**Feature Branch**: `088-narrow-viewport-consolidation`

**Created**: 2026-12-03

**Status**: Shipped

**Input**: User description: "Implement CI-speed slice 3 ratified in ADR-135: eliminate the separate chromium-narrow Playwright project/job and consolidate responsive end-to-end coverage into intentional chromium-desktop tests. Deliberate narrow-boundary coverage consists of the existing horizontal-overflow assertions at 768px plus one targeted shell/navigation-drawer test at the below-md activation width defined by ADR-108 (currently 767px), all explicitly resized inside chromium-desktop. Remove incidental duplicated narrow-project execution and simplify project-specific collision workarounds without weakening importer, journey, accessibility, security, API, data, or smoke coverage. Preserve the stable e2e gate and full validation semantics; keep Firefox/WebKit smoke coverage unchanged; defer Playwright desktop sharding, smoke fan-out, shard-per-stack topology, retries/flakiness-policy changes, and hard wall-clock correctness gates. The implementation PR targets main directly and remains small/reversible."

## Overview

This feature implements the third reversible CI-speed slice ratified in
ADR-135. The users are contributors, maintainers, automation operators, and AI
coding agents who need fast but trustworthy pull-request feedback. The current
end-to-end suite runs most browser journeys twice: once at the supported desktop
viewport and again in a broad narrow-viewport project. Research and the UX
baseline show that this duplication is mostly incidental rather than deliberate
responsive-layout coverage, because mobile and tablet support beyond the
navigation drawer is outside the current product scope.

The feature removes that broad duplicate execution while preserving the small
amount of intentional narrow-viewport coverage the product actually commits to.
It is limited to Playwright project structure, responsive test consolidation,
supporting validation, and documentation. It does not change application
behavior, reduce intentional user-facing coverage, introduce Playwright
sharding, alter browser-smoke coverage, change release automation, or weaken the
required end-to-end gate.

## Clarifications

### Session 2026-12-03

- Q: What exact width should the navigation-drawer test use when ADR-135 says
  “768px” but ADR-108 defines the drawer below `md`? → A: Horizontal-overflow
  coverage uses 768px; the drawer test uses the below-`md` activation width
  defined by ADR-108 (currently 767px), with an ADR-135 precision amendment in
  the same change.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Broad narrow duplication is eliminated (Priority: P1)

A contributor opens a pull request targeting `main`. Browser journeys that are
not specifically about responsive behavior execute once in the desktop browser
project instead of being repeated in a separate narrow-viewport project. The
end-to-end result remains a required, complete validation signal rather than a
smoke-only or impact-selected subset.

**Why this priority**: Narrow-project duplication is one of the largest measured
end-to-end costs and most of it does not test behavior the product supports
differently at that width. Removing it is the core speed benefit of this slice,
but it must not become an excuse for unreviewed coverage loss.

**Independent Test**: Inspect the end-to-end browser project configuration and a
pull-request run report. Verify there is no separate narrow-viewport browser
project, ordinary browser journeys run once in the desktop project, and the
suite still includes the same intentional journey, importer, accessibility,
security, data, API, and infrastructure coverage. Value delivered: shorter
end-to-end feedback without hidden duplicated runtime.

**Acceptance Scenarios**:

1. **Given** a pull request targeting `main`, **When** the end-to-end suite
   runs, **Then** no separate broad narrow-viewport browser project executes.
2. **Given** an ordinary browser journey with no deliberate responsive
   assertion, **When** the suite runs, **Then** that journey executes once in
   the desktop browser project rather than once per viewport project.
3. **Given** the complete end-to-end run report, **When** maintainers inspect
   it, **Then** intentional non-viewport coverage remains present rather than
   being removed as collateral damage.
4. **Given** the required checks on the pull request, **When** end-to-end
   validation finishes, **Then** the required context remains named exactly
   `e2e`.

---

### User Story 2 - Supported narrow behavior remains explicitly covered (Priority: P1)

A maintainer reviews end-to-end coverage for the product's documented
responsive boundary. At approximately 768px, the application shell and
navigation drawer remain usable, and the existing horizontal-overflow
assertions still prove that supported topology/relationship surfaces do not
overflow horizontally. These checks run intentionally inside the desktop
browser project by resizing the browser viewport in the tests that need it.

**Why this priority**: The product still promises usability down to about
768px for the navigation shell and specific read-only topology surfaces. This
coverage must become more explicit, not disappear, when the broad narrow
project is removed.

**Independent Test**: Run the desktop browser project and inspect the tests and
report for explicit below-`md` coverage of the shell/navigation drawer and
768px coverage of the existing horizontal-overflow surfaces. Value delivered: durable evidence that
the documented responsive boundary remains protected without rerunning the
whole suite at that width.

**Acceptance Scenarios**:

1. **Given** the desktop browser project, **When** responsive coverage runs,
   **Then** a targeted shell/navigation-drawer scenario explicitly resizes the
   viewport to the below-`md` activation width defined by ADR-108 (currently
   767px) and proves the drawer workflow remains usable.
2. **Given** the existing horizontal-overflow assertions, **When** they run in
   the desktop browser project, **Then** they explicitly exercise the intended
   narrow viewport rather than relying on a separate project configuration.
3. **Given** the end-to-end report, **When** a maintainer inspects responsive
   coverage, **Then** the narrow assertions are identifiable as deliberate
   coverage rather than incidental duplicate execution.
4. **Given** a failure in the targeted shell/navigation-drawer or overflow
   coverage, **When** the end-to-end gate evaluates, **Then** the failure
   blocks merge like any other required end-to-end failure.

---

### User Story 3 - Project-specific test workarounds are safely unwound (Priority: P2)

A maintainer reads importer and relationship tests that previously varied seed
slugs, suppression choices, or assertions based on whether the desktop or
narrow project was running. With only one full Chromium journey project, those
workarounds are simplified or removed while the underlying importer,
reconciliation, curation, and relationship behaviors remain covered.

**Why this priority**: Leaving dead project-specific branching behind makes the
suite harder to reason about and can conceal accidental coverage changes.
Unwinding it is part of making the consolidation complete and reversible.

**Independent Test**: Inspect formerly project-dependent tests and compare
their scenarios before and after the change. Verify each behavior still has a
single clear execution path and no durable fixture collision depends on the
removed narrow project. Value delivered: a simpler suite whose coverage intent
is easier to audit.

**Acceptance Scenarios**:

1. **Given** a test that previously selected fixture names or slugs by browser
   project, **When** it runs after consolidation, **Then** it uses one explicit
   desktop-project path without references to the removed narrow project.
2. **Given** durable suppression or reconciliation scenarios that previously
   relied on parallel project-specific data, **When** they run once, **Then**
   they still prove the same underlying behavior.
3. **Given** a search of the end-to-end test suite and its configuration,
   **When** maintainers audit the consolidation, **Then** no active test logic
   depends on a browser project named `chromium-narrow`.
4. **Given** cross-browser smoke journeys, **When** Firefox and WebKit smoke
   coverage runs, **Then** its scope and project selection are unchanged by the
   narrow-project removal.

---

### User Story 4 - Contributors can understand the new coverage contract (Priority: P2)

A contributor adding or editing an end-to-end test reads the repository's
Playwright documentation and coverage guidance. The documentation explains
that broad narrow-viewport duplication is intentionally absent, responsive
coverage must be deliberate and viewport-explicit, and unsupported mobile or
tablet behavior must not be represented as gated coverage.

**Why this priority**: Without updated guidance, future tests may reintroduce
project duplication or incorrectly assume responsive coverage that the product
does not support. Documentation preserves the architectural decision as an
executable team habit.

**Independent Test**: Read the Playwright test guidance and coverage matrix
after the change and verify that the responsive-coverage rule is stated in the
canonical places without duplicating conflicting facts. Value delivered:
consistent future test authoring and review decisions.

**Acceptance Scenarios**:

1. **Given** the Playwright contributor documentation, **When** a contributor
   looks for browser-project guidance, **Then** it identifies the remaining
   desktop and smoke projects accurately.
2. **Given** the coverage matrix or related test-governance documentation,
   **When** a contributor adds a journey, **Then** the documentation explains
   when explicit narrow-viewport assertions are appropriate.
3. **Given** repository documentation describing end-to-end validation,
   **When** it mentions viewport coverage, **Then** it no longer describes a
   broad narrow-viewport project as current behavior.

---

### Edge Cases

- A test uses viewport size to avoid fixture collisions rather than to test
  responsive behavior: the collision workaround must be removed or replaced
  without weakening the underlying scenario.
- Durable database state created by prior duplicated runs remains in an old
  local workload: fresh workload startup or reset behavior must not depend on
  that legacy state.
- A test explicitly resizes the viewport and forgets to restore it: because
  browser contexts are isolated per test, later tests must not inherit the
  narrow size accidentally.
- An overflow assertion passes at desktop width but fails near 768px: it must
  fail the suite rather than being avoided by running only desktop width.
- A future contributor adds genuinely supported narrow behavior: they must add
  an explicit viewport-resizing desktop-project test rather than recreate a
  broad narrow project.
- Firefox or WebKit smoke tests accidentally match or exclude tests because of
  tag changes: smoke scope must remain unchanged and visible in reports.
- The narrow project is removed from configuration but stale documentation or
  validation scripts still expect it: repository checks must treat that drift
  as incomplete work.
- A wall-clock improvement is smaller or larger than expected because hosted
  runner demand varies: timing remains evidence only and never fails the gate
  by itself.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The end-to-end browser configuration MUST NOT define or execute a
  separate broad `chromium-narrow` project.
- **FR-002**: Browser journeys without deliberate responsive assertions MUST
  execute once in the desktop Chromium project rather than being duplicated
  across viewport projects.
- **FR-003**: The stable required end-to-end gate context MUST remain named
  exactly `e2e`.
- **FR-004**: Full end-to-end validation semantics MUST remain required for
  pull requests and protected branches; this slice MUST NOT introduce
  impact-only test selection, smoke-only pull-request validation, cached test
  outcomes, release-only full validation, or a post-merge-only escape hatch.
- **FR-005**: Intentional shell/navigation-drawer coverage MUST exist and MUST
  run inside the desktop Chromium project through an explicit viewport resize
  to the below-`md` activation width defined by ADR-108 (currently 767px).
- **FR-006**: The shell/navigation-drawer scenario MUST prove that a user can
  open or operate the narrow navigation affordance and use primary navigation
  at that below-`md` width.
- **FR-007**: Existing horizontal-overflow assertions for supported topology
  and relationship surfaces MUST remain required and MUST explicitly exercise
  their intended narrow viewport inside the desktop Chromium project where
  they previously depended on the separate narrow project.
- **FR-008**: Responsive assertions MUST be deliberate and identifiable in
  test names, comments, or structure rather than implied by project-wide
  duplication.
- **FR-009**: Active test logic MUST NOT branch on, match, seed for, suppress
  for, or otherwise depend on a browser project named `chromium-narrow`.
- **FR-010**: Importer-edge, reconciliation, curation, and relationship tests
  that used project-specific data to survive duplicate narrow execution MUST
  be simplified to a single explicit execution path while preserving their
  underlying behavioral coverage.
- **FR-011**: Firefox and WebKit smoke projects MUST remain present and their
  smoke-test selection semantics MUST remain unchanged.
- **FR-012**: Serial execution inside one shared-state workload stack MUST
  remain unchanged in this slice.
- **FR-013**: This slice MUST NOT introduce Playwright desktop sharding,
  shard-per-stack fan-out, browser-smoke fan-out, curated shard assignment,
  or changes to test retry/flakiness policy.
- **FR-014**: This slice MUST NOT change application behavior, backend APIs,
  frontend implementation, Docker image construction, Docker caching, boot,
  seed, enrollment, teardown, or database lifecycle behavior except where a
  narrowly scoped test fixture or comment must be corrected for the new
  project topology.
- **FR-015**: Wall-clock latency MUST remain report/review evidence only and
  MUST NOT become a hard correctness gate failure in this slice.
- **FR-016**: Existing dependency-review, static-analysis, release,
  human-merge, anti-auto-merge, and branch-protection contracts MUST remain
  unchanged.
- **FR-017**: Playwright contributor documentation and coverage-governance
  documentation MUST be updated in the same change when browser projects or
  responsive-coverage rules change.
- **FR-018**: Validation of this feature MUST include automated structural
  checks where practical that detect stale `chromium-narrow` configuration or
  project-dependent test logic.
- **FR-019**: Validation of this feature MUST include evidence from the pull
  request's own complete end-to-end run showing the consolidated project set
  and continued execution of intentional coverage.
- **FR-020**: The implementation MUST remain small and reversible as one pull
  request targeting `main`.

### Key Entities *(include if feature involves data)*

- **Desktop Chromium project**: The primary browser project that carries full
  journey coverage at the default desktop viewport plus explicit responsive
  scenarios.
- **Narrow-viewport project**: The removed broad duplicate execution lane that
  previously reran most tests at approximately 768px.
- **Responsive assertion**: A deliberate test behavior that exercises a
  supported viewport boundary by resizing the browser viewport.
- **Shell/navigation drawer**: The navigation affordance that is explicitly
  supported below the desktop-optimized width.
- **Horizontal-overflow assertion**: A check that a supported surface does not
  require horizontal scrolling at the exercised viewport.
- **Browser smoke project**: Firefox or WebKit coverage limited to tagged smoke
  journeys and unchanged by this feature.
- **Stable e2e gate**: The required validation context that represents the
  complete end-to-end result regardless of internal browser-project structure.
- **Project-dependent fixture workaround**: Test data or branching created only
  to avoid collisions between duplicated desktop and narrow executions.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: End-to-end configuration and execution reports contain 0 active
  browser projects named `chromium-narrow`.
- **SC-002**: 100% of ordinary browser journeys that lack deliberate responsive
  assertions execute exactly once per end-to-end run rather than once per
  viewport project.
- **SC-003**: 100% of intentional narrow-viewport coverage runs inside the
  desktop Chromium project through explicit viewport resizing.
- **SC-004**: At least 1 targeted shell/navigation-drawer test proves usable
  primary navigation at the below-`md` activation width defined by ADR-108
  (currently 767px).
- **SC-005**: 100% of pre-existing horizontal-overflow assertions that
  previously depended on the narrow project remain present and execute at
  their intended narrow viewport.
- **SC-006**: 0 active test files contain logic conditioned on the removed
  `chromium-narrow` project after consolidation.
- **SC-007**: 100% of Firefox and WebKit smoke journeys preserve their prior
  selection semantics and remain visible as smoke coverage.
- **SC-008**: 0 pull requests are validated by reduced intentional coverage,
  cached test outcomes, impact-only selection, or smoke-only substitution as a
  result of this slice.
- **SC-009**: 0 validation runs fail solely because a wall-clock latency target
  was exceeded.
- **SC-010**: The first pull request for this slice demonstrates the
  consolidated project set in its own complete end-to-end run while preserving
  the existing `e2e` required gate and all other required gates.

## Assumptions

- ADR-135 is the governing decision for this slice; this feature implements
  only the third approved phase and does not implement the later Playwright
  sharding phase.
- The current UX commitment remains desktop-first, optimized around 1280px and
  usable near 768px, with mobile/tablet behavior beyond the navigation drawer
  intentionally out of scope.
- Removing duplicated narrow-project execution is not considered a reduction in
  intentional coverage because most narrow runs were incidental duplicates;
  deliberate responsive coverage is preserved explicitly.
- Existing tests that resize the viewport or assert horizontal overflow are
  part of the intentional coverage baseline and must remain visible after the
  project removal.
- The exact shell/navigation-drawer assertions can use existing accessible UI
  behavior rather than introducing new product functionality.
- Workflow timing measurement from earlier CI-speed slices remains useful for
  observing improvement, but this slice does not add a new observability
  system.
- This CI/test-infrastructure feature primarily changes end-to-end test
  structure; no application source under `packages/**` is expected to change.
  Validation uses structural checks plus the pull request's own complete CI
  run rather than adding new product-flow coverage unrelated to the slice.
