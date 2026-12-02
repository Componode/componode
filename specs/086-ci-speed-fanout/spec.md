# Feature Specification: CI Speed Check Fan-Out

**Feature Branch**: `086-ci-speed-fanout`

**Created**: 2026-12-03

**Status**: Shipped

**Input**: User description: "Implement the first CI-speed slice ratified in ADR-135: fan out the current monolithic check job while preserving a stable aggregate required check context named exactly check; split backend integration tests across an initial 6-shard matrix using Vitest's built-in shard assignment with the shard count centralized for tuning; separate unit tests from backend integration shards; add CI timing instrumentation with GitHub Step Summary output and machine-readable JSON artifacts; add concurrency cancellation for superseded pull-request runs only, never cancel push runs on main or release/**. Explicitly exclude Docker caching or Dockerfile changes, Playwright/e2e topology changes, test-result caching, selective/skipped test coverage, hard wall-clock gate failures, auto-merge, merge queue, umbrella branch, and develop branch. The implementation PR targets main directly and remains small/reversible."

## Overview

This feature implements the first reversible CI-speed slice ratified in ADR-135.
The users are contributors, the repository owner, automation operators, and AI
coding agents who depend on fast but trustworthy pull-request feedback. The
current `check` gate is a single long-running job whose backend integration
tests dominate the critical path. This feature parallelizes that work while
preserving the existing required-check contract and coverage semantics.

The feature is limited to continuous-integration orchestration and supporting
validation/documentation. It does not change application behavior, Docker image
construction, Playwright topology, release automation, merge automation, or the
amount of test coverage required before merge.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Stable `check` gate with parallel internals (Priority: P1)

A contributor opens a pull request targeting `main`. Several independent CI
workloads run in parallel, but branch protection still sees one stable required
status named exactly `check`. If any underlying workload fails, is cancelled, or
does not run when it should, the aggregate `check` result is not successful.

**Why this priority**: Speed improvements are unsafe if they weaken the branch
protection contract or allow a partially skipped validation topology to appear
green. The stable aggregate gate is the control that lets internals evolve
without changing rulesets or release automation.

**Independent Test**: Inspect and exercise a pull-request run in which the
internal workloads are parallel while only the aggregate `check` context is the
required merge gate. Force or simulate a failing dependency job in a non-merge
test context and verify that `check` cannot report success. Value delivered:
faster feedback without changing what maintainers trust.

**Acceptance Scenarios**:

1. **Given** a pull request targeting `main`, **When** CI starts, **Then**
   validation work is distributed across parallel jobs rather than one
   monolithic correctness job.
2. **Given** the pull request's checks, **When** a maintainer inspects required
   statuses, **Then** the aggregate required context is named exactly `check`.
3. **Given** any needed validation job fails or is cancelled, **When** the
   aggregate evaluates, **Then** `check` is not successful.
4. **Given** any needed validation job is skipped unexpectedly, **When** the
   aggregate evaluates, **Then** `check` is not successful merely because the
   dependency did not run.
5. **Given** all needed validation jobs succeed, **When** the aggregate
   evaluates, **Then** `check` succeeds.

---

### User Story 2 - Backend integration tests finish sooner without coverage loss (Priority: P1)

A contributor changes backend code and waits for CI. Backend integration test
files are distributed across six parallel shards, while unit tests run as a
separate workload. Every integration test file remains part of the required
validation exactly once across the shard set; no file is intentionally skipped,
cached away, or selected by impact.

**Why this priority**: Backend integration tests are the dominant measured cost
in current `check` runs. Splitting them across runners is the largest safe
latency improvement in this slice, but only if full coverage remains mandatory.

**Independent Test**: Compare the integration-test inventory with shard output
from a pull-request run and verify that the complete suite is represented across
six shards with unit tests reported separately. Value delivered: materially
shorter backend validation feedback with unchanged coverage semantics.

**Acceptance Scenarios**:

1. **Given** a pull request affecting backend code, **When** CI runs, **Then**
   backend integration validation uses six parallel shard lanes.
2. **Given** the shard configuration, **When** maintainers tune parallelism,
   **Then** the shard count is controlled from one centralized place rather
   than edited independently in multiple job definitions.
3. **Given** backend unit tests, **When** CI runs, **Then** they execute in a
   workload separate from backend integration shards.
4. **Given** the full backend integration suite, **When** shard output is
   aggregated, **Then** every test file is assigned to exactly one shard and no
   shard is a smoke-only subset.
5. **Given** a shard failure, **When** the aggregate `check` evaluates, **Then**
   the failure blocks merge even if every other shard passes.

---

### User Story 3 - Timing evidence is visible and machine-readable (Priority: P2)

A maintainer or agent investigates whether the new topology is actually faster.
Each relevant CI run produces a human-readable timing summary in the workflow
summary and machine-readable timing JSON artifacts that can be compared across
runs without scraping logs.

**Why this priority**: ADR-135 makes measurement part of the implementation.
Without structured evidence, the repository cannot tune shard counts or decide
whether later Docker and Playwright phases are justified.

**Independent Test**: Open a completed workflow run, inspect its GitHub Step
Summary for timing information, download its timing artifacts, and verify that
the JSON contains parseable per-job timing data. Value delivered: durable
evidence for before/after evaluation and future tuning.

**Acceptance Scenarios**:

1. **Given** a completed CI run, **When** a maintainer opens the workflow
   summary, **Then** timing information is visible without downloading raw logs.
2. **Given** a completed CI run, **When** artifacts are inspected, **Then**
   machine-readable timing JSON is present for the parallel validation jobs and
   aggregate evaluation.
3. **Given** timing data for a run, **When** it is parsed by automation, **Then**
   it identifies the workflow run, job or lane, outcome, start time, end time,
   and elapsed duration.
4. **Given** an unusually slow run, **When** timing is reported, **Then** the
   report does not fail the pull request solely because a wall-clock budget was
   exceeded.

---

### User Story 4 - Superseded pull-request runs cancel safely (Priority: P2)

A contributor pushes several commits in quick succession to the same pull
request. The older, superseded pull-request runs cancel so runner capacity is
not wasted. When commits land on `main` or a `release/**` branch, push runs are
never cancelled by a newer push because they are authoritative branch-head
evidence.

**Why this priority**: Cancellation improves feedback and cost for iterative
pull-request work, but trunk and release evidence must remain complete for
auditability and release preparation.

**Independent Test**: Push twice in quick succession to a pull-request branch
and verify that the older pull-request run is cancelled while the newest run
continues; inspect or simulate push-run grouping for `main`/`release/**` and
verify cancellation does not apply there. Value delivered: less wasted CI time
without losing authoritative trunk evidence.

**Acceptance Scenarios**:

1. **Given** two rapid pushes to the same pull request, **When** the newer run
   starts, **Then** the superseded pull-request run may be cancelled.
2. **Given** pushes to different pull requests, **When** runs start, **Then**
   they do not cancel one another merely because they target the same base
   branch.
3. **Given** rapid pushes to `main`, **When** each push run starts, **Then** no
   push run is cancelled by concurrency control.
4. **Given** rapid pushes to a `release/X.Y` branch, **When** each push run
   starts, **Then** no push run is cancelled by concurrency control.

---

### Edge Cases

- A matrix shard is cancelled by infrastructure or a user: aggregate `check`
  must not become green.
- A matrix lane fails before tests start, such as during checkout or dependency
  installation: the failure still blocks merge and appears in timing evidence.
- One shard contains slower test files than another: imbalance is reported for
  tuning but does not cause a hard wall-clock failure.
- A workflow dependency job is skipped because of a conditional expression:
  the aggregate treats that as unsafe and does not report success.
- A pull request is synchronized while an older run is in its final artifact
  upload step: cancellation behavior remains limited to the superseded
  pull-request run and does not affect push runs.
- Artifact upload fails for timing JSON: the correctness gate may fail because
  required evidence is missing, but timing duration itself is never the failure
  criterion.
- A future maintainer changes the centralized shard count: all shard lanes use
  the same count and do not drift into inconsistent matrix definitions.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Pull-request and protected-branch validation MUST preserve a
  stable aggregate required check context named exactly `check`.
- **FR-002**: The current monolithic correctness workload MUST fan out into
  parallel work shaped as static/build/docs validation, unit tests, and backend
  integration-test shards.
- **FR-003**: The aggregate `check` result MUST depend on every required fan-out
  job and MUST fail or remain non-successful when any required job fails, is
  cancelled, or is unexpectedly skipped.
- **FR-004**: The aggregate `check` job MUST NOT report success merely because
  one or more dependencies did not run.
- **FR-005**: Backend integration tests MUST use an initial six-shard matrix.
- **FR-006**: The backend integration shard count MUST be centralized in one
  tunable place so changing it does not require editing independent matrix lane
  definitions.
- **FR-007**: Backend integration sharding MUST use the test runner's built-in
  shard assignment rather than curated or duration-aware placement in this
  slice.
- **FR-008**: Unit tests MUST execute separately from backend integration
  shards.
- **FR-009**: Every backend integration test file MUST remain required exactly
  once across the complete shard set; no impact-only selection, smoke-only
  subset, or intentional coverage skip is permitted.
- **FR-010**: Test outcomes MUST NOT be cached or reused across runs.
- **FR-011**: CI timing instrumentation MUST write human-readable timing output
  to the GitHub Step Summary.
- **FR-012**: CI timing instrumentation MUST upload machine-readable JSON timing
  artifacts for the fan-out jobs and aggregate evaluation.
- **FR-013**: Timing JSON MUST include enough structured fields to identify the
  workflow run, job or lane, outcome, start time, end time, and elapsed
  duration.
- **FR-014**: Wall-clock latency MUST remain report/review evidence only and
  MUST NOT become a hard correctness gate failure in this slice.
- **FR-015**: Concurrency cancellation MUST apply only to superseded
  pull-request runs for the same pull-request ref.
- **FR-016**: Concurrency cancellation MUST NEVER cancel push runs on `main` or
  `release/**`.
- **FR-017**: Existing push and pull-request coverage for `main` and
  `release/**` MUST remain intact; this slice MUST NOT introduce a `develop`
  branch, umbrella integration branch, merge queue, or auto-merge behavior.
- **FR-018**: This slice MUST NOT alter Dockerfiles, Docker build caching,
  Compose image build behavior, Playwright/e2e topology, browser projects, or
  Playwright sharding.
- **FR-019**: Required dependency-review and static-analysis gates MUST remain
  unchanged.
- **FR-020**: The implementation MUST remain small and reversible as one pull
  request targeting `main`.
- **FR-021**: Repository documentation that describes CI validation topology or
  the trunk gate contract MUST be updated when this feature changes those
  facts, without duplicating facts that already have another source of truth.
- **FR-022**: Validation of this feature MUST include automated structural
  checks of the workflow topology where practical, because workflow YAML errors
  otherwise surface only after merge or during slow CI execution.

### Key Entities *(include if feature involves data)*

- **Aggregate check gate**: The stable required status that represents the
  complete correctness validation result.
- **Fan-out job**: One parallel unit of validation whose outcome feeds the
  aggregate gate.
- **Integration shard**: One of six parallel lanes carrying a disjoint portion
  of the backend integration suite.
- **Shard count**: The single tunable parallelism value shared by the complete
  integration matrix.
- **Timing artifact**: Machine-readable evidence describing job or lane timing
  for one workflow run.
- **Superseded pull-request run**: An older in-progress run for the same
  pull-request ref that may be cancelled when a newer run starts.
- **Authoritative branch-head run**: A push run on `main` or `release/**` that
  must be allowed to complete as trunk or release evidence.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of pull-request validation runs expose exactly one aggregate
  required correctness context named `check`, regardless of how many internal
  jobs or shards run.
- **SC-002**: In a forced failure or cancellation of any needed fan-out lane,
  the aggregate `check` result is non-successful 100% of the time.
- **SC-003**: Backend integration validation runs with six lanes in the initial
  implementation, and 100% of lanes derive their count from the same centralized
  value.
- **SC-004**: Across the complete backend integration shard set, 100% of
  integration test files are required exactly once and 0 files are deliberately
  skipped by shard design.
- **SC-005**: Unit-test execution is visible as a separate workload from backend
  integration-shard execution in 100% of validation runs.
- **SC-006**: 100% of completed validation runs produce human-readable timing in
  the run summary and parseable JSON timing artifacts for the fan-out jobs and
  aggregate evaluation.
- **SC-007**: 0 validation runs fail solely because a wall-clock latency target
  was exceeded.
- **SC-008**: In repeated pushes to the same pull request, superseded
  pull-request runs may cancel, while 0 push runs on `main` or `release/**` are
  cancelled by the new concurrency control.
- **SC-009**: The implementation changes 0 Dockerfiles, 0 Playwright topology
  files, and 0 test-selection or test-result-cache mechanisms.
- **SC-010**: The first pull request for this slice demonstrates a qualitatively
  parallel `check` topology in its own run while preserving all existing
  required gates.

## Assumptions

- ADR-135 is the governing decision for this slice even though its documentation
  branch is still separate; this feature implements only the first approved
  phase and does not depend on later ADR-135 phases.
- GitHub-hosted runner capacity is sufficient for the initial six-shard matrix;
  exact latency improvement is measured rather than guaranteed.
- Existing dependency installation and build-output caching may remain in use,
  but no test-result cache is added.
- Workflow timing instrumentation can use repository-local scripts or shell
  steps without adding an external observability service.
- This CI-infrastructure feature has no browser-visible product surface, so new
  Playwright product-flow coverage is not applicable; validation instead uses
  automated workflow-structure checks plus evidence from the pull request's own
  CI run.
- No application source under `packages/**` is expected to change except test
  scripts or narrowly scoped test configuration required to split unit and
  integration execution.
