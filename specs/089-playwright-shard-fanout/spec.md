# Feature Specification: CI Speed Playwright Shard Fan-Out

**Feature Branch**: `089-playwright-shard-fanout`

**Created**: 2026-12-03

**Status**: Shipped

**Input**: User description: "Implement CI-speed slice 4 ratified in ADR-135: shard the chromium-desktop Playwright project across an initial centralized 3-shard matrix using shard-per-stack isolation, with each shard running its own isolated Compose workload stack and serial execution inside each stack. Fan Firefox/WebKit smoke coverage out into a separate smoke job whose selection semantics remain unchanged. Preserve full end-to-end coverage and the stable aggregate required gate named exactly e2e, failing closed when any needed lane fails, is cancelled, or is unexpectedly skipped. Use Playwright's built-in shard assignment first and measure imbalance before any curated assignment. Preserve timing evidence and documentation needed to evaluate the topology. Explicitly exclude per-test namespaced seed data or broader test-isolation redesign, curated/duration-aware sharding, retries/flakiness-policy changes, Docker image redesign or GHCR pre-publication, boot/seed/enrollment fixed-cost optimization, hard wall-clock correctness gates, merge queue, auto-merge, umbrella branch, and develop branch. The implementation PR targets main directly and remains small/reversible."

## Overview

This feature implements the fourth and final reversible CI-speed slice ratified
in ADR-135. The users are contributors, maintainers, automation operators, and
AI coding agents who need fast but trustworthy pull-request feedback. Earlier
slices fanned out the correctness gate, made workload image builds cache-
friendly, and removed broad narrow-viewport duplication. The remaining dominant
end-to-end cost is serial execution of the full desktop browser journey suite
against one shared-state workload.

This feature parallelizes that desktop suite across independent workload stacks
while preserving the deliberate shared-state model inside each stack. It also
separates cross-browser smoke coverage from the desktop journey lanes so the
required end-to-end result is a fan-out of purpose-specific lanes behind one
stable gate. The feature is limited to continuous-integration orchestration,
Playwright execution topology, supporting validation, and documentation. It does
not change application behavior, product UI, Docker image construction, test
retry policy, seed-data architecture, release automation, or the amount of
intentional end-to-end coverage required before merge.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Stable `e2e` gate with parallel internals (Priority: P1)

A contributor opens a pull request targeting `main`. Desktop browser shards and
browser-smoke validation run as parallel internal lanes, but branch protection
continues to see one stable required end-to-end context named exactly `e2e`. If
any needed lane fails, is cancelled, or does not run when it should, the
aggregate result is not successful.

**Why this priority**: End-to-end parallelism is unsafe if the branch-protection
contract becomes dependent on mutable shard lane names or if missing lanes can
silently produce a green result. The stable aggregate gate is the control that
lets topology change without weakening human merge authority.

**Independent Test**: Inspect and exercise a pull-request run in which desktop
and smoke lanes run in parallel while only aggregate `e2e` is the required
end-to-end gate. Force or simulate a failing or missing lane in a non-merge test
context and verify that `e2e` cannot report success. Value delivered: faster
browser feedback without changing what maintainers trust.

**Acceptance Scenarios**:

1. **Given** a pull request targeting `main`, **When** end-to-end validation
   starts, **Then** desktop browser work and browser-smoke work are distributed
   across parallel lanes rather than one serial browser job.
2. **Given** the pull request's checks, **When** a maintainer inspects required
   statuses, **Then** the aggregate required end-to-end context is named exactly
   `e2e`.
3. **Given** any needed desktop shard or smoke lane fails or is cancelled,
   **When** the aggregate evaluates, **Then** `e2e` is not successful.
4. **Given** any needed lane is skipped unexpectedly, **When** the aggregate
   evaluates, **Then** `e2e` is not successful merely because the dependency did
   not run.
5. **Given** all needed lanes succeed, **When** the aggregate evaluates,
   **Then** `e2e` succeeds.

---

### User Story 2 - Desktop journeys finish sooner without coverage loss (Priority: P1)

A contributor changes product code and waits for browser validation. The
`chromium-desktop` journey suite is divided across three parallel shards, each
running against its own isolated workload stack. Inside each stack, tests still
run serially because seeded catalog state and mock control-plane behavior are
shared and mutable. Every desktop test remains required exactly once across the
complete shard set.

**Why this priority**: Desktop browser journeys are the main remaining serial
end-to-end cost. Shard-per-stack execution is the ratified way to parallelize
them without pretending that independent tests can safely mutate one workload
concurrently.

**Independent Test**: Compare the desktop test inventory with a pull-request
run's shard output and verify that three lanes each execute a disjoint portion
of `chromium-desktop`, each lane uses a distinct isolated workload identity, and
no test is intentionally skipped or duplicated. Value delivered: materially
shorter browser validation feedback with unchanged coverage semantics.

**Acceptance Scenarios**:

1. **Given** a pull request affecting product behavior, **When** end-to-end
   validation runs, **Then** `chromium-desktop` uses three parallel shard lanes.
2. **Given** the shard configuration, **When** maintainers tune parallelism,
   **Then** the desktop shard count is controlled from one centralized place
   rather than edited independently in multiple job definitions.
3. **Given** any desktop shard lane, **When** its workload starts, **Then** it
   uses an isolated compose project/stack identity that cannot share mutable
   database or mock-control-plane state with another shard.
4. **Given** tests inside one desktop shard, **When** they execute, **Then**
   they remain serial within that shard's shared-state workload.
5. **Given** the complete desktop suite, **When** shard output is aggregated,
   **Then** every desktop test file is assigned exactly once and no lane is a
   smoke-only subset.
6. **Given** a desktop shard failure, **When** aggregate `e2e` evaluates,
   **Then** the failure blocks merge even if every other lane passes.

---

### User Story 3 - Browser smoke coverage runs as a separate purpose lane (Priority: P1)

A maintainer reviews cross-browser confidence for a pull request. Firefox and
WebKit smoke coverage runs in a dedicated smoke lane rather than being bundled
into the desktop journey execution or distributed into desktop shards. The smoke
lane uses the same tagged smoke selection as before and remains part of the
required aggregate end-to-end result.

**Why this priority**: Cross-browser smoke coverage has a different purpose and
cost profile from the full Chromium journey suite. Separating it makes failure
attribution and timing evidence clearer while preserving its existing coverage
contract.

**Independent Test**: Inspect an end-to-end run report and verify that Firefox
and WebKit smoke projects execute in the dedicated smoke lane with unchanged
`@smoke` selection, while desktop shards do not execute those smoke projects.
Value delivered: clearer parallelism and failure attribution without weakening
browser coverage.

**Acceptance Scenarios**:

1. **Given** a pull request, **When** end-to-end validation runs, **Then**
   Firefox and WebKit smoke coverage executes in a lane separate from desktop
   shards.
2. **Given** the smoke lane, **When** tests are selected, **Then** the same
   smoke-tag semantics used before this slice remain in effect.
3. **Given** desktop shard lanes, **When** their reports are inspected, **Then**
   they do not duplicate Firefox or WebKit smoke execution.
4. **Given** a smoke-lane failure, **When** aggregate `e2e` evaluates, **Then**
   the failure blocks merge like any other required end-to-end failure.
5. **Given** the smoke lane's workload, **When** it starts, **Then** it is
   isolated from desktop shard workloads so shared mutable state cannot race
   across lanes.

---

### User Story 4 - Timing and topology evidence support safe tuning (Priority: P2)

A maintainer or agent investigates whether the new browser topology is actually
faster and whether the three desktop shards are balanced. Each run produces
human-readable and machine-readable evidence for the end-to-end lanes and the
aggregate evaluation, plus structural validation that the workflow and
Playwright configuration still match the ratified topology.

**Why this priority**: ADR-135 requires measurement before further tuning.
Parallel browser stacks multiply fixed setup cost, so the repository needs
evidence about lane duration, image-build behavior, boot cost, and imbalance
before changing shard counts or investing in deeper isolation redesign.

**Independent Test**: Open a completed pull-request run, inspect the workflow
summary and artifacts for per-lane end-to-end timing, and run the repository's
structural validation for the browser fan-out topology. Value delivered:
durable evidence for shard-count tuning and future CI-speed decisions.

**Acceptance Scenarios**:

1. **Given** a completed end-to-end validation run, **When** a maintainer opens
   the workflow summary, **Then** timing information for the parallel lanes and
   aggregate evaluation is visible without scraping raw logs.
2. **Given** a completed run, **When** artifacts are inspected, **Then**
   machine-readable timing JSON exists for the browser fan-out lanes and
   aggregate evaluation.
3. **Given** unusually slow or imbalanced lanes, **When** timing is reported,
   **Then** the report informs review but does not fail the pull request solely
   because a wall-clock budget was exceeded.
4. **Given** a drifted workflow or Playwright configuration, **When**
   structural validation runs, **Then** it fails before merge rather than
   relying only on slow workflow execution to expose the drift.

---

### Edge Cases

- A desktop shard is cancelled by infrastructure or a user: aggregate `e2e`
  must not become green.
- A shard lane fails before tests start, such as during image build, workload
  boot, seed, enrollment, or browser installation: the failure still blocks
  merge and appears in timing evidence.
- One desktop shard receives slower tests than another because built-in shard
  assignment is uneven: imbalance is reported for tuning but does not cause a
  hard wall-clock failure.
- Two lanes accidentally use the same compose project name or host ports: they
  must not silently share mutable state or collide; structural or runtime
  validation must make the collision visible.
- A smoke test also matches desktop selection because tags or project filters
  are wrong: the suite must not duplicate or drop intentional coverage.
- Artifact upload fails for a lane's timing JSON or test report: required
  evidence is missing and the lane or aggregate may fail, but duration itself
  is never the failure criterion.
- A future maintainer changes the centralized desktop shard count: all shard
  lanes use the same count and do not drift into inconsistent matrix
  definitions.
- A lane is skipped by a conditional expression even though the aggregate
  expects it: aggregate `e2e` treats that as unsafe and remains non-successful.
- Hosted-runner demand makes one lane start much later than another: latency
  remains review evidence only and does not alter correctness semantics.
- A retry occurs inside a lane under the existing retry policy: the retry is
  contained within that lane and does not cause another lane's shared-state
  workload to rerun.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Pull-request and protected-branch end-to-end validation MUST
  preserve a stable aggregate required check context named exactly `e2e`.
- **FR-002**: The current serial browser validation workload MUST fan out into
  parallel lanes shaped as desktop Chromium shards and a separate browser-smoke
  lane.
- **FR-003**: The aggregate `e2e` result MUST depend on every required browser
  fan-out lane and MUST fail or remain non-successful when any required lane
  fails, is cancelled, or is unexpectedly skipped.
- **FR-004**: The aggregate `e2e` job MUST NOT report success merely because one
  or more dependencies did not run.
- **FR-005**: `chromium-desktop` MUST use an initial three-shard matrix.
- **FR-006**: The desktop shard count MUST be centralized in one tunable place
  so changing it does not require editing independent matrix lane definitions.
- **FR-007**: Desktop sharding MUST use the test runner's built-in shard
  assignment rather than curated or duration-aware placement in this slice.
- **FR-008**: Each desktop shard MUST run against its own isolated end-to-end
  workload stack.
- **FR-009**: Workload isolation MUST include distinct compose project identity
  and non-conflicting host port allocation for every parallel lane that starts
  a stack.
- **FR-010**: Test execution inside each workload stack MUST remain serial;
  this slice MUST NOT parallelize tests within one shared-state stack.
- **FR-011**: Every `chromium-desktop` test MUST remain required exactly once
  across the complete desktop shard set; no impact-only selection, smoke-only
  subset, intentional coverage skip, or duplicate project execution is
  permitted.
- **FR-012**: Firefox and WebKit smoke coverage MUST run in a separate smoke
  lane rather than inside the desktop shard matrix.
- **FR-013**: Firefox and WebKit smoke-test selection semantics MUST remain
  unchanged from the pre-slice `@smoke` contract.
- **FR-014**: The smoke lane MUST run against an isolated workload stack when it
  executes browser tests.
- **FR-015**: Full end-to-end validation semantics MUST remain required for pull
  requests and pushes to `main`/`release/**`; this slice MUST NOT introduce
  cached test outcomes, release-only full validation, or a post-merge-only
  escape hatch.
- **FR-016**: The existing retry count and flakiness policy MUST remain
  unchanged.
- **FR-017**: This slice MUST NOT introduce per-test namespaced seed data,
  broader test-isolation redesign, curated shard assignment, duration-aware
  shard assignment, merge queue, auto-merge behavior, umbrella branch, or a
  `develop` branch.
- **FR-018**: This slice MUST NOT change application behavior, backend APIs,
  frontend implementation, Dockerfiles, Docker image build design, GHCR image
  publication, boot/seed/enrollment fixed-cost behavior, or database lifecycle
  behavior except where narrowly scoped test orchestration must pass lane-safe
  identity or selection inputs.
- **FR-019**: CI timing evidence MUST include human-readable summary output and
  machine-readable JSON artifacts for the browser fan-out lanes and aggregate
  evaluation, reusing the timing contract established by earlier CI-speed
  slices.
- **FR-020**: Wall-clock latency MUST remain report/review evidence only and
  MUST NOT become a hard correctness gate failure in this slice.
- **FR-021**: Existing dependency-review, static-analysis, release,
  human-merge, anti-auto-merge, and branch-protection contracts MUST remain
  unchanged.
- **FR-022**: Repository documentation that describes end-to-end topology,
  browser projects, shard behavior, or the trunk gate contract MUST be updated
  in the same change without duplicating facts that already have another source
  of truth.
- **FR-023**: Validation of this feature MUST include automated structural
  checks of the workflow and Playwright topology where practical, because
  workflow YAML errors otherwise surface only after merge or during slow CI
  execution.
- **FR-024**: Validation of this feature MUST include evidence from the pull
  request's own complete end-to-end run showing the expected lane set, isolated
  workload identities, and continued execution of full desktop and smoke
  coverage.
- **FR-025**: The implementation MUST remain small and reversible as one pull
  request targeting `main`.

### Key Entities *(include if feature involves data)*

- **Stable e2e gate**: The required aggregate status that represents the
  complete end-to-end validation result regardless of internal lane topology.
- **Desktop shard**: One parallel lane carrying a disjoint portion of the
  `chromium-desktop` journey suite.
- **Desktop shard count**: The single tunable parallelism value shared by the
  complete desktop matrix, initially three.
- **Workload stack**: The isolated Compose environment containing application,
  database, mocks, runner, and agent state for one lane.
- **Shared-state serial execution**: The rule that tests inside one workload
  stack run one at a time because they mutate common seeded catalog and mock
  control-plane state.
- **Browser-smoke lane**: The separate validation lane that runs Firefox and
  WebKit smoke projects with unchanged smoke selection.
- **Aggregate evaluation**: The fail-closed computation that combines all
  required lane outcomes into the stable `e2e` result.
- **Timing artifact**: Machine-readable evidence describing lane and aggregate
  timing for one workflow run.
- **Shard imbalance**: A measured difference in lane durations that informs
  future tuning but is not a correctness failure.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of pull-request end-to-end validation runs expose exactly
  one aggregate required end-to-end context named `e2e`, regardless of how many
  internal lanes run.
- **SC-002**: In a forced failure, cancellation, or unexpected skip of any
  needed browser lane, aggregate `e2e` is non-successful 100% of the time.
- **SC-003**: Desktop browser validation runs with three lanes in the initial
  implementation, and 100% of lanes derive their count from the same centralized
  value.
- **SC-004**: Across the complete desktop shard set, 100% of `chromium-desktop`
  tests are required exactly once and 0 desktop tests are deliberately skipped
  or duplicated by shard design.
- **SC-005**: 100% of parallel lanes that start workload stacks use distinct
  compose project identities and non-conflicting host port assignments.
- **SC-006**: 100% of lanes preserve serial test execution inside their own
  workload stack.
- **SC-007**: Firefox and WebKit smoke coverage appears in a separate smoke lane
  in 100% of end-to-end validation runs, with 0 changes to smoke-tag selection
  semantics.
- **SC-008**: 100% of completed validation runs produce human-readable timing in
  the run summary and parseable JSON timing artifacts for the browser fan-out
  lanes and aggregate evaluation.
- **SC-009**: 0 validation runs fail solely because a wall-clock latency target
  or shard-imbalance budget was exceeded.
- **SC-010**: 0 pull requests are validated by reduced intentional coverage,
  cached test outcomes, impact-only selection, or smoke-only substitution as a
  result of this slice.
- **SC-011**: The first pull request for this slice demonstrates the parallel
  browser topology in its own complete end-to-end run while preserving all
  existing required gates.

## Assumptions

- ADR-135 is the governing decision for this slice; this feature implements
  only the fourth approved phase and does not reopen earlier Docker or viewport
  decisions.
- GitHub-hosted runner capacity is sufficient for the initial three desktop
  shards plus the smoke lane; exact latency improvement is measured rather than
  guaranteed.
- Docker image construction and GitHub Actions layer caching from slice 2 are
  reused as-is; repeated image materialization across lanes is an accepted cost
  of shard-per-stack isolation in this phase.
- The shared mutable-state model remains intentional and desirable for
  realistic migration, reconciliation, and curation journeys; this slice does
  not attempt per-test data isolation.
- Existing smoke coverage is correctly scoped by `@smoke` tags and does not
  need expansion or reduction in this slice.
- Workflow timing instrumentation from earlier CI-speed slices can be reused
  for lane-level evidence without adding an external observability service.
- This CI/test-infrastructure feature primarily changes end-to-end orchestration;
  no application source under `packages/**` is expected to change. Validation
  uses structural checks plus the pull request's own complete CI run rather than
  adding unrelated product-flow coverage.
