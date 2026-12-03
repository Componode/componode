# Research: CI Speed Narrow Viewport Consolidation

**Feature**: `088-narrow-viewport-consolidation`
**Date**: 2026-12-03

## Research inputs

- `researches/adrs/ADR-135-ci-speed-topology-and-test-parallelization.md`
- `researches/adrs/ADR-108-mobile-nav-drawer.md`
- `researches/ci-speed-engineering_research.md`
- `docs/ux.md` responsive scope boundary
- `playwright/playwright.config.ts`
- `playwright/tests/**` and `playwright/mocks/**`
- `.github/workflows/ci.yml`

## Baseline evidence

`pnpm exec playwright test --list` on the pre-change branch reports 390 tests
in 50 files:

| Project | Listed tests | Role |
|---------|-------------:|------|
| `chromium-desktop` | 191 | Full desktop browser coverage |
| `chromium-narrow` | 177 | Broad duplicate narrow-browser coverage |
| `firefox-smoke` | 11 | Tagged smoke subset |
| `webkit-smoke` | 11 | Tagged smoke subset |

The narrow project excludes API and selected infrastructure tests through
`testIgnore`; those non-viewport tests still run in desktop. Therefore removing
the narrow project does not remove a unique non-viewport test category. The
177 narrow listings are duplicate executions of browser-capable tests unless a
test explicitly resizes or asserts responsive behavior.

## Decision 1: eliminate the narrow project rather than curate it

**Decision**: Remove `chromium-narrow` from `playwright.config.ts` entirely.

**Rationale**: ADR-135 decision 5 explicitly says the separate narrow
project/job is eliminated. Grilling round 6 rejected the earlier curated
`@narrow` subset and split Playwright work into consolidation first, sharding
second. Keeping a project, even a smaller one, would preserve project-wide
implicit viewport semantics and conflict with the ratified slice boundary.

**Alternatives considered**:

- Keep `chromium-narrow` but reduce it to tagged tests — rejected because
  ADR-135 says the project is eliminated and because responsive coverage should
  be intentional inside desktop tests.
- Leave the project but exclude most files — rejected for the same reason and
  because it creates a misleading browser-project contract.
- Delete narrow assertions along with the project — rejected because the UX
  baseline still promises narrow shell usability and overflow safety.

## Decision 2: responsive coverage becomes explicit in desktop tests

**Decision**: `chromium-desktop` remains the only full Chromium project.
Responsive tests call `page.setViewportSize()` at the boundary they intend to
exercise. Product-map overflow measurement covers both the default desktop
width and the narrow width; component-relationship overflow keeps its explicit
768px check; a targeted shell/navigation-drawer journey exercises the off-canvas
navigation flow.

**Rationale**: This preserves the product-supported responsive boundary without
paying for a duplicate project. It also makes future coverage intent visible in
test names and bodies rather than implied by runner configuration.

**Alternatives considered**:

- Rely on manual responsive testing — rejected because the boundary is a
  documented product commitment and must be gated.
- Convert all journeys to run at both widths individually — rejected as the
  same duplication cost under a different mechanism.
- Add a separate narrow job — rejected; ADR-135 eliminates the project/job and
  defers all fan-out redesign to the next slice.

## Decision 3: drawer width must follow ADR-108, requiring an ADR-135 precision amendment

**Decision**: Overflow coverage uses 768px as the supported narrow boundary.
The navigation-drawer test uses the largest integer CSS width below `md`
(767px in the current implementation), because ADR-108 defines drawer-only
navigation **below** `md` and `useIsMobile()` activates only when
`window.innerWidth < 768`.

**Rationale**: ADR-135 uses “768px coverage” as shorthand for the narrow
boundary, but a literal 768px viewport does not activate the drawer in the
current shell. Implementing the targeted drawer test at exactly 768px would be
impossible without changing product behavior, which this slice forbids. Rather
than silently reinterpret the ratified language, this feature appends a
precision amendment to ADR-135. The amendment does not expand mobile scope; it
aligns the test width with ADR-108's existing below-`md` contract.

**Alternatives considered**:

- Test drawer behavior at exactly 768px — rejected as technically ineffective:
  the current implementation activates below 768px, not at 768px.
- Change the product breakpoint so 768px activates the drawer — rejected
  because this slice must not change application behavior and ADR-108 already
  defines the boundary as below `md`.
- Treat the discrepancy as a test detail and avoid an ADR update — rejected by
  AGENTS.md ADR-fidelity rules because the implementation otherwise conflicts
  with literal ratified language.

## Decision 4: no GitHub Actions e2e job-shape change is needed

**Decision**: Keep the single `e2e` workflow job unchanged except for static
validation invoked in `static-build-docs`. The Playwright runner reads the
project list internally; there is no separate narrow job in the workflow.

**Rationale**: The stable gate contract is job-level, not project-level. Slice
3 only changes which projects the single serial workload executes. Desktop
sharding and smoke fan-out belong to slice 4 and are explicitly out of scope.

**Alternatives considered**:

- Split responsive tests into a separate job — rejected as premature fan-out
  and outside slice 3.
- Add a workflow matrix now — rejected because ADR-135 assigns that to the next
  reversible slice.

## Decision 5: remove narrow-conditioned fixture selection, not behavioral coverage

**Decision**: In Docker/Kubernetes/SBOM/GitHub declared-edge tests, replace
narrow-versus-desktop slug selection with one explicit fixture path. Keep the
underlying multi-edge fixture data where it provides ordinary graph breadth,
but update comments that described it as project-collision scaffolding. Stable
labels or retry-aware keys that happen to include `testInfo.project.name` may
remain when they are not narrow-dependent; they are harmless uniqueness keys,
not viewport coverage logic.

**Rationale**: The durable-suppression scenarios still need one edge to hide
and at least one other edge to survive. The narrow project had required two
different hide targets because the same shared-state file ran once per project.
After consolidation there is only one full Chromium execution, so the conditional
choice is dead weight. Removing it does not reduce the behavior under test.

**Alternatives considered**:

- Remove all spare packages/edges from mock documents — rejected as unnecessary
  collateral fixture narrowing; extra edges can remain as generic graph breadth.
- Keep the conditional logic “just in case” the project returns — rejected
  because it hides drift and violates the spec's active-logic requirement.
- Namespace every fixture by test — rejected as a broad isolation redesign
  explicitly deferred by ADR-135.

## Decision 6: static validation is the test-first oracle

**Decision**: Add `scripts/ci/validate-playwright-viewport-config.mjs` before
changing the topology. Run it once against the pre-change tree and capture its
failure. Then invoke it from the existing `static-build-docs` CI job.

**Rationale**: Workflow/config errors otherwise surface only after a slow e2e
run. A dependency-free text/structure validator can prove the narrow project is
absent, smoke projects remain, explicit responsive tests exist, and active test
logic no longer references `chromium-narrow`. It is the infrastructure analogue
of a failing regression test and does not require installing the separate
Playwright workspace in the static job.

**Alternatives considered**:

- Use `playwright test --list` as the only validator in static CI — rejected
  because the static job does not install the separate `playwright/` workspace;
  it remains useful locally and in the e2e lane but is not the cheap oracle.
- Rely on code review only — rejected because stale project references are
  easy to reintroduce accidentally.

## Open risks and mitigations

| Risk | Mitigation |
|------|------------|
| A narrowed suite accidentally drops intentional coverage | Static validator checks for explicit responsive test markers; full e2e run remains mandatory. |
| Durable importer-edge suppressions collide within the single desktop run | Each file keeps one fixed hide target and test order remains serial inside the file/stack; full workload validates behavior. |
| The exact drawer width appears inconsistent with the spec shorthand | ADR-135 Amendment 1 documents the below-`md` interpretation. |
| Contributors reintroduce broad viewport duplication | Playwright README and coverage matrix state the explicit-responsive-test rule. |

## Final decision stack

1. Remove `chromium-narrow` entirely.
2. Keep `chromium-desktop`, `firefox-smoke`, and `webkit-smoke` project roles.
3. Make overflow coverage explicit at 768px inside desktop tests.
4. Test the navigation drawer just below `md` (currently 767px) and amend
   ADR-135 to record that precision.
5. Remove narrow-conditioned hide/slug logic while preserving importer-edge
   behavior coverage.
6. Validate statically first and behaviorally through the complete workload.
