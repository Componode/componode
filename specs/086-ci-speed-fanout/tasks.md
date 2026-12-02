# Tasks: CI Speed Check Fan-Out

**Input**: Design documents from `/specs/086-ci-speed-fanout/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/, quickstart.md

**Tests**: Infrastructure-adapted test-first validation is required by the spec:
create the static workflow/coverage oracle before changing the workflow and
confirm it fails against the monolithic topology.

**Organization**: Tasks are grouped by user story. Because this is one small
workflow-topology change, several story tasks edit the same workflow file and
are intentionally sequential rather than parallel.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the implementation surface and helper locations

- [x] T001 Review `.github/workflows/ci.yml`, `packages/backend/vitest.unit.config.ts`, `packages/backend/vitest.integration.config.ts`, root `package.json`, `turbo.json`, and `docs/branching-and-releasing.md` to confirm the baseline topology and exclusions before editing
- [x] T002 Create the helper directories `scripts/ci/` and `.github/ci/` without changing workflow behavior

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Create the test-first oracle and dependency-free helper contracts
that every user-story workflow change will use

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [x] T003 Create `scripts/ci/validate-ci-speed-config.mjs` as the structural oracle: parse `.github/workflows/ci.yml` using the existing backend `yaml` dependency; assert the exact `check` aggregate/fail-closed contract, required job graph, dynamic matrix wiring, six-to-eight shard-count boundary, `--shard=<index>/<count>` invocation, absence of `--changed`/`--related`/`--sinceLastRun` in shard execution, PR-only concurrency cancellation, timing write/upload steps, and exact-once `packages/backend/test/integration/**/*.test.ts` coverage using non-executing `vitest list --filesOnly`
- [x] T004 Run `node scripts/ci/validate-ci-speed-config.mjs` before modifying `.github/workflows/ci.yml`; capture the expected failure showing the monolithic topology violates the new contract
- [x] T005 [P] Create `.github/ci/backend-integration-shards.json` with the single tunable field `backendIntegrationShardCount` set to exactly `6`
- [x] T006 [P] Create `scripts/ci/backend-integration-matrix.mjs` that reads `.github/ci/backend-integration-shards.json`, validates an integer count in the ADR-135 tuning boundary `6..8`, and prints compact JSON shaped as `{ "include": [{ "index": 1, "count": 6 }, ...] }`
- [x] T007 [P] Create `scripts/ci/evaluate-check.mjs` that accepts `--requirement <job>=<result>` pairs, exits zero only when every result is exactly `success`, emits concise GitHub error annotations for `failure`/`cancelled`/`timed_out`/`action_required`/`skipped`/missing/unexpected results, and never inspects durations
- [x] T008 [P] Create `scripts/ci/write-ci-timing.mjs` that writes schema-version-1 JSON containing `workflow`, `run_id`, `run_attempt`, `event_name`, `ref`, `sha`, `job`, `lane`, `outcome`, `started_at`, `ended_at`, `duration_ms`, and `duration_seconds`, validates non-negative elapsed time, writes `ci-timing/<lane>.json`, and appends a human-readable row to `$GITHUB_STEP_SUMMARY` when available
- [x] T009 Smoke-test the helpers locally: `scripts/ci/backend-integration-matrix.mjs` emits six lanes; `scripts/ci/evaluate-check.mjs` passes all-success input and fails a skipped/failure input; `scripts/ci/write-ci-timing.mjs` writes parseable JSON to a temporary `ci-timing/` path

**Checkpoint**: Validation oracle exists and has failed against the old workflow;
helper contracts are locally executable — user story implementation can begin

---

## Phase 3: User Story 1 - Stable `check` gate with parallel internals (Priority: P1) 🎯 MVP

**Goal**: Replace the monolithic correctness job with parallel validation jobs
while preserving one fail-closed required context named exactly `check`

**Independent Test**: Inspect the rewritten workflow: static/build/docs,
unit tests, and backend integration are separate parallel jobs; `check` is a
final job that always evaluates every needed result and cannot be green when a
dependency fails, is cancelled, or is skipped

### Implementation for User Story 1

- [x] T010 [US1] Rework `.github/workflows/ci.yml` so the existing audit, lint, typecheck, build, generated-docs checks, and docs build move into a `static-build-docs` job; add a separate `unit-tests` job running root `pnpm test:unit`; add a `backend-integration` job running the full backend integration suite as an interim non-sharded lane; remove the monolithic implementation body from the `check` job
- [x] T011 [US1] Add the final aggregate job id exactly `check` in `.github/workflows/ci.yml` with `if: always()`, `needs` on `ci-config`, `static-build-docs`, `unit-tests`, and `backend-integration`, and an evaluation step that passes every corresponding `${{ needs.<job>.result }}` into `scripts/ci/evaluate-check.mjs`
- [x] T012 [US1] Add `node scripts/ci/validate-ci-speed-config.mjs` to the `static-build-docs` job in `.github/workflows/ci.yml` after dependency installation so workflow topology regressions fail CI quickly

**Checkpoint**: User Story 1 is topologically complete: parallel jobs feed one
fail-closed `check` gate, even before backend sharding is enabled

---

## Phase 4: User Story 2 - Backend integration tests finish sooner without coverage loss (Priority: P1)

**Goal**: Execute backend integration tests through the centralized six-shard
matrix while keeping unit tests separate and preserving exact-once full-suite
coverage

**Independent Test**: Run `node scripts/ci/validate-ci-speed-config.mjs`; it
must prove six generated lanes, one shared count, Vitest built-in shard
arguments, disabled in-lane file parallelism, and exactly one assignment for
every integration test file

### Implementation for User Story 2

- [x] T013 [US2] Add the `ci-config` job in `.github/workflows/ci.yml` that checks out the repository, runs `scripts/ci/backend-integration-matrix.mjs`, and exposes its compact JSON as the job output `backend-integration-matrix`
- [x] T014 [US2] Convert the `backend-integration` job in `.github/workflows/ci.yml` to `needs: ci-config`, `strategy.fail-fast: false`, `matrix: ${{ fromJSON(needs.ci-config.outputs.backend-integration-matrix) }}`, building only the backend dependency graph before running `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts --shard="${{ matrix.index }}/${{ matrix.count }}"`
- [x] T015 [US2] Verify in `.github/workflows/ci.yml` and `packages/backend/vitest.integration.config.ts` that integration lanes use built-in Vitest sharding only, retain `fileParallelism: false` inside each lane, do not use selective-test flags, and do not cache test outcomes
- [x] T016 [US2] Run `node scripts/ci/validate-ci-speed-config.mjs` and fix every reported structural or exact-once shard coverage violation

**Checkpoint**: User Story 2 is complete: six parallel integration lanes cover
the full backend integration inventory exactly once and unit tests remain a
separate workload

---

## Phase 5: User Story 3 - Timing evidence is visible and machine-readable (Priority: P2)

**Goal**: Produce human-readable timing summaries and parseable JSON artifacts
for fan-out lanes and aggregate evaluation without introducing wall-clock
correctness gates

**Independent Test**: Inspect the workflow for start/write/upload timing steps
in every fan-out job and `check`; smoke-test `write-ci-timing.mjs` locally and
verify required schema fields and artifact names

### Implementation for User Story 3

- [x] T017 [US3] Add first-step UTC start-time capture to `static-build-docs`, `unit-tests`, `backend-integration`, and `check` in `.github/workflows/ci.yml`, including stable lane labels `static-build-docs`, `unit-tests`, `backend-integration-shard-${{ matrix.index }}`, and `aggregate-check`
- [x] T018 [US3] Add `if: ${{ !cancelled() }}` timing report steps to those jobs in `.github/workflows/ci.yml`, invoking `scripts/ci/write-ci-timing.mjs` with `${{ job.status }}`, the captured start timestamps, and lane-specific output paths
- [x] T019 [US3] Add `if: ${{ !cancelled() }}` artifact upload steps to those jobs in `.github/workflows/ci.yml` using the existing full-SHA `actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9` pin, lane-unique artifact names, `ci-timing/` paths, and failure when expected files are absent
- [x] T020 [US3] Verify `.github/workflows/ci.yml` contains no wall-clock budget comparison or duration-based failure logic and rerun `node scripts/ci/validate-ci-speed-config.mjs`

**Checkpoint**: User Story 3 is complete: each completed lane emits both Step
Summary timing and machine-readable JSON while latency remains report-only

---

## Phase 6: User Story 4 - Superseded pull-request runs cancel safely (Priority: P2)

**Goal**: Cancel superseded pull-request runs only, never cancelling or
serializing authoritative push runs on `main`/`release/**`

**Independent Test**: Inspect the workflow concurrency block: pull requests use
a PR-number group with conditional cancellation; non-pull-request events use a
unique run-id group and evaluate cancellation false

### Implementation for User Story 4

- [x] T021 [US4] Add workflow-level concurrency to `.github/workflows/ci.yml` with group expression `${{ github.workflow }}-${{ github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number) || format('run-{0}', github.run_id) }}` and `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`
- [x] T022 [US4] Verify `.github/workflows/ci.yml` does not use unconditional `cancel-in-progress: true`, does not group push runs on a shared branch ref, and does not alter triggers for `main` or `release/**`; rerun `node scripts/ci/validate-ci-speed-config.mjs`

**Checkpoint**: User Story 4 is complete: superseded PR runs may cancel while
push evidence remains uncancelled and unserialized by this control

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, exclusion validation, and final local verification

- [x] T023 [P] Add `ci-timing/` to `.gitignore` so local timing smoke artifacts are never committed
- [x] T024 [P] Update `docs/branching-and-releasing.md` with a concise CI gate topology paragraph: `check` remains the stable required correctness gate while static/build/docs, unit tests, and backend integration shards are internal parallel implementation details; timing is report-only; PR-only cancellation never applies to push evidence
- [x] T025 Review `git diff --name-only main...HEAD` and confirm zero changes to `Dockerfile*`, `playwright/**`, `.github/workflows/release*.yml`, `.github/workflows/codeql.yml`, `.github/workflows/scorecard.yml`, application source under `packages/**/src/**`, test selection configuration, or merge automation
- [x] T026 Run local verification: `node scripts/ci/validate-ci-speed-config.mjs`, `scripts/validate-trunk-release-config.sh`, and `pnpm build`; if package files change unexpectedly, run the owning package verification required by `AGENTS.md`
- [x] T027 Update `docs/roadmap.md` for spec `086-ci-speed-fanout` in the ship commit: add the shipped entry and revise **Next** to point at the remaining ADR-135 CI-speed phases before previously queued work
- [x] T028 Prepare PR evidence using `specs/086-ci-speed-fanout/quickstart.md`: summarize the initial validator failure, final validator pass, six-lane exact-once inventory result, unchanged exclusions, and manual PR-run evidence still to be observed after push

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories
- **User Story 1 (Phase 3)**: Depends on Foundational helper scripts
- **User Story 2 (Phase 4)**: Depends on User Story 1 job graph because both edit `.github/workflows/ci.yml`
- **User Story 3 (Phase 5)**: Depends on User Stories 1–2 because it instruments the final job topology
- **User Story 4 (Phase 6)**: Depends on the final workflow file but is logically independent of sharding/timing
- **Polish (Phase 7)**: Depends on all user stories

### User Story Dependencies

- **User Story 1 (P1)**: Foundational only; creates the safe aggregate topology
- **User Story 2 (P1)**: Requires User Story 1's job graph; transforms backend integration from one lane into six generated lanes
- **User Story 3 (P2)**: Requires final fan-out job names and matrix lane identity
- **User Story 4 (P2)**: Requires only `.github/workflows/ci.yml`; sequenced after earlier edits to avoid same-file conflicts

### Within Each User Story

- Infrastructure oracle first (T003–T004) before workflow implementation
- Helper contracts before workflow consumption
- Job graph before matrix conversion
- Final topology before timing instrumentation
- Validation after each story checkpoint

### Parallel Opportunities

- T005, T006, T007, and T008 create different helper/config files and can be parallel
- T023 and T024 touch different files and can be parallel
- Workflow tasks T010–T022 are deliberately not parallel because they edit the same `.github/workflows/ci.yml`

---

## Parallel Example: Foundational Helpers

```bash
# These file creations are independent once the validator contract is fixed:
Task: "Create .github/ci/backend-integration-shards.json"
Task: "Create scripts/ci/backend-integration-matrix.mjs"
Task: "Create scripts/ci/evaluate-check.mjs"
Task: "Create scripts/ci/write-ci-timing.mjs"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Setup + Foundational oracle/helpers
2. Complete User Story 1 topology
3. **STOP and VALIDATE**: inspect aggregate fail-closed behavior
4. Continue in the same PR because ADR-135 slice 1 also requires sharding,
   timing, and PR-only cancellation before it is shippable

### Incremental Delivery

1. Foundational oracle and helpers → failing oracle captured
2. User Story 1 → stable fan-out gate
3. User Story 2 → six-shard backend integration without coverage loss
4. User Story 3 → timing evidence without hard latency gates
5. User Story 4 → PR-only cancellation without trunk evidence loss
6. Polish → docs, exclusions, local verification, PR evidence

### Single-Agent Strategy

This slice is intentionally small enough for one agent. Do not parallel-edit
`.github/workflows/ci.yml`; make sequential, reviewable edits and run the
validator after each checkpoint.

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- The validator is the test-first oracle; it must fail before workflow edits
- Do not modify application source under `packages/**/src/**` for this feature
- No Playwright product-flow task is included because this feature changes no
  browser-visible product surface; the existing `e2e` workflow remains untouched
- Commit after logical checkpoints per repository instructions

## Phase 8: Convergence

- [x] T029 Close the backend test-taxonomy coverage gap without changing existing test-selection config files: execute the residual OpenAPI contract and opt-in performance files once through the pre-existing default backend Vitest config, extend `scripts/ci/validate-ci-speed-config.mjs` to prove exact-once union coverage across the complete backend test-file inventory, and update validation evidence/docs accordingly per spec overview coverage semantics, FR-009, and SC-009 (missing)
