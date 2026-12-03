# Tasks: CI Speed Playwright Shard Fan-Out

**Input**: Design documents from `/specs/089-playwright-shard-fanout/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/playwright-shard-gate.md, quickstart.md

**Tests**: Included. The test-first oracle is a static CI topology validator plus focused Playwright infra tests for compose/preflight safety; both must fail before implementation. Behavioral validation uses inventory commands, the complete Playwright workload, and the PR's own fanned-out CI run because this feature changes test infrastructure rather than application behavior.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3, US4)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish baseline evidence and failing validation oracles before topology edits

- [X] T001 Verify the pre-change Playwright inventory and shard partition with `cd playwright && pnpm exec playwright test --list`, `pnpm exec playwright test --list --project=chromium-desktop --shard=<1..3>/3`, and `pnpm exec playwright test --list --project=firefox-smoke --project=webkit-smoke`, reconciling the counts with `specs/089-playwright-shard-fanout/research.md`
- [X] T002 Create the static shard/fan-out topology validator in `scripts/ci/validate-playwright-shard-config.mjs` with checks for centralized shard config, matrix generation, desktop project/shard flags, separate smoke projects, lane isolation inputs, fail-closed aggregate `e2e`, timing artifacts, unchanged retry policy, and absence of selective-test or wall-clock gate mechanisms
- [X] T003 [P] Update `playwright/tests/infra/preflight.spec.ts` first so it expects safe lane-prefixed Compose projects such as `componode-pw-desktop-1` and `componode-pw-smoke` to be accepted while `componode`, empty names, shell-unsafe names, and non-workload-prefixed names remain rejected, and adds lane-port derivation expectations
- [X] T004 [P] Update `playwright/tests/infra/stack-lifecycle.spec.ts` first so it expects compose invocations and prune guards to preserve the active base or lane workload project rather than only exact `componode-pw`
- [X] T005 Run `node scripts/ci/validate-playwright-shard-config.mjs` and `cd playwright && pnpm exec playwright test tests/infra/preflight.spec.ts tests/infra/stack-lifecycle.spec.ts --project=chromium-desktop` before implementation, capturing the expected failures for PR notes while leaving the new/updated tests as oracles

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Implement centralized matrix input and lane-safe workload orchestration that all browser fan-out lanes depend on

**⚠️ CRITICAL**: No workflow lane implementation can begin until this phase is complete

- [X] T006 Create `.github/ci/playwright-desktop-shards.json` with the single centralized initial value `"desktopShardCount": 3`
- [X] T007 Create `scripts/ci/playwright-desktop-matrix.mjs` so it reads `.github/ci/playwright-desktop-shards.json`, validates a positive integer count, and emits JSON shaped as `{"include":[{"index":1,"count":3},...]}` with one-based indexes and a shared count
- [X] T008 Update `playwright/scripts/env.ts` so `loadWorkloadEnv` accepts a guarded `PW_COMPOSE_PROJECT`, parses an optional numeric `PW_LANE_INDEX`, preserves explicit `PW_APP_PORT`/`PW_HTTP_PORT`/`PW_HTTPS_PORT`/`PW_PG_PORT` overrides, and otherwise derives deterministic valid lane host ports from the existing defaults plus a lane-index offset
- [X] T009 Update `playwright/scripts/preflight.ts` so workload project validation accepts only `componode-pw` or safe lowercase `componode-pw-*` lane names, continues rejecting the normal `componode` stack and unscoped/unsafe names, checks leftover containers for the active `env.composeProject` rather than a hard-coded project, and preserves all normal-stack port/URL safety checks
- [X] T010 Update `playwright/scripts/compose.ts` so `composeArgs`, `guardComposeArgv`, `compose`, `composeBuild`, `composeUp`, `composeDown`, and health helpers scope every invocation to the active workload project resolved from explicit input or `PW_COMPOSE_PROJECT`, while continuing to forbid prune operations and the normal project
- [X] T011 Update `playwright/scripts/run.ts` and `playwright/scripts/down.ts` so the active `env.composeProject` is passed through `PW_COMPOSE_PROJECT` and every direct `docker compose --project-name` invocation uses that active project in build verification, reset, restart, seed, agent scale/enrollment, test execution, teardown, log inspection, and user-facing messages
- [X] T012 Run `cd playwright && pnpm exec playwright test tests/infra/preflight.spec.ts tests/infra/stack-lifecycle.spec.ts --project=chromium-desktop` and fix the lane-orchestration implementation until the focused tests pass

**Checkpoint**: Central shard input and lane-safe workload orchestration are ready — workflow fan-out implementation can now begin

---

## Phase 3: User Story 1 - Stable `e2e` gate with parallel internals (Priority: P1) 🎯 MVP

**Goal**: Replace the single execution job with an internal lane topology while preserving exactly one fail-closed required end-to-end context named `e2e`

**Independent Test**: Static validation shows aggregate job `e2e` runs `if: always()`, executes no browser tests directly, depends on `ci-config`, `e2e-desktop`, and `e2e-browser-smoke`, and fails unless every required dependency result is `success`

### Implementation for User Story 1

- [X] T013 [US1] Extend the existing `ci-config` job in `.github/workflows/ci.yml` with a `playwright-desktop-matrix` output and a step that runs `node scripts/ci/playwright-desktop-matrix.mjs` without adding a second configuration job
- [X] T014 [US1] Restructure `.github/workflows/ci.yml` so the existing direct `e2e` execution job is replaced by internal `e2e-desktop` and `e2e-browser-smoke` lane jobs plus a final aggregate job whose id remains exactly `e2e`
- [X] T015 [US1] Configure aggregate `e2e` in `.github/workflows/ci.yml` with `needs: [ci-config, e2e-desktop, e2e-browser-smoke]`, `if: always()`, no direct Playwright execution, and a fail-closed evaluation using `node scripts/ci/evaluate-check.mjs --requirement ci-config=... --requirement e2e-desktop=... --requirement e2e-browser-smoke=...`
- [X] T016 [US1] Update `scripts/ci/validate-ci-speed-config.mjs` so it preserves all `check` fan-out invariants but replaces the stale slice-1 expectation of an unsharded direct `e2e` job with the new aggregate-gate expectation without duplicating the full shard validator
- [X] T017 [US1] Run `node scripts/ci/validate-playwright-shard-config.mjs` and `node scripts/ci/validate-ci-speed-config.mjs` after the workflow restructure, fixing every aggregate-gate or regression finding before proceeding

**Checkpoint**: User Story 1 is structurally complete — the required context is stable and fail-closed even though internal lanes are still being refined

---

## Phase 4: User Story 2 - Desktop journeys finish sooner without coverage loss (Priority: P1)

**Goal**: Run `chromium-desktop` as three isolated shard-per-stack lanes using built-in Playwright sharding and full coverage

**Independent Test**: Three `--list --project=chromium-desktop --shard=<i>/3` inventories are disjoint, their union equals the unsharded desktop inventory, and the workflow desktop matrix passes lane-specific project/identity inputs

### Implementation for User Story 2

- [X] T018 [US2] Configure `e2e-desktop` in `.github/workflows/ci.yml` as a matrix job consuming `fromJSON(needs.ci-config.outputs.playwright-desktop-matrix)`, using `fail-fast: false`, lane names/artifact inputs containing the matrix index, `PW_COMPOSE_PROJECT=componode-pw-desktop-${{ matrix.index }}`, and `PW_LANE_INDEX=${{ matrix.index }}`
- [X] T019 [US2] Move or duplicate the existing checkout, pnpm/Node setup, Playwright dependency install, Buildx setup, ten-image Bake build with unchanged image-specific `type=gha` scopes, prebuilt-image handoff, workload run, failure log dump, and teardown steps into the `e2e-desktop` matrix job in `.github/workflows/ci.yml` without changing Dockerfiles or image definitions
- [X] T020 [US2] Change the desktop lane Playwright invocation in `.github/workflows/ci.yml` to forward exactly `--project=chromium-desktop --shard="${{ matrix.index }}/${{ matrix.count }}"` through `pnpm e2e:debug` while preserving `workers: 1` and `fullyParallel: false` in `playwright/playwright.config.ts`
- [X] T021 [US2] Preserve the lane teardown contract in `.github/workflows/ci.yml` so `pnpm e2e:down` always runs with the same `PW_COMPOSE_PROJECT` and `PW_LANE_INDEX` lane environment as the corresponding desktop shard
- [X] T022 [US2] Run inventory verification in `playwright/` for shards 1/3, 2/3, and 3/3 and record zero overlap plus a union equal to the unsharded `chromium-desktop` inventory in implementation notes or PR evidence

**Checkpoint**: User Story 2 is structurally complete — desktop coverage is full, disjoint, shard-per-stack, and centrally tunable

---

## Phase 5: User Story 3 - Browser smoke coverage runs as a separate purpose lane (Priority: P1)

**Goal**: Run Firefox/WebKit smoke coverage in a dedicated isolated lane with unchanged `@smoke` semantics and no desktop duplication

**Independent Test**: Static validation and `playwright test --list --project=firefox-smoke --project=webkit-smoke` show only the two smoke projects, while desktop shard commands cannot select them

### Implementation for User Story 3

- [X] T023 [US3] Configure `e2e-browser-smoke` in `.github/workflows/ci.yml` as a separate non-matrix job with `PW_COMPOSE_PROJECT=componode-pw-smoke`, a deterministic nonzero `PW_LANE_INDEX` distinct from the initial desktop indexes, and the same lane-safe setup/build/prebuilt/teardown structure as desktop lanes
- [X] T024 [US3] Change the smoke lane Playwright invocation in `.github/workflows/ci.yml` to forward exactly `--project=firefox-smoke --project=webkit-smoke` through `pnpm e2e:debug` with no `--shard` argument and no additional grep/test-path selection
- [X] T025 [US3] Preserve `grep: /@smoke/` on both smoke projects and the three-project browser configuration in `playwright/playwright.config.ts`, making no smoke-tag additions, removals, or retry-policy changes
- [X] T026 [US3] Run `cd playwright && pnpm exec playwright test --list --project=firefox-smoke --project=webkit-smoke` and record that Firefox/WebKit rows remain present with zero `[chromium-desktop]` rows

**Checkpoint**: User Story 3 is structurally complete — cross-browser smoke evidence is required but isolated from desktop shards

---

## Phase 6: User Story 4 - Timing and topology evidence support safe tuning (Priority: P2)

**Goal**: Produce per-lane and aggregate timing/topology evidence while keeping latency report-only

**Independent Test**: Static validators pass, timing artifact names are lane-unique, and a completed run summary/artifact set distinguishes image build, total lane, and aggregate duration without any wall-clock correctness failure

### Implementation for User Story 4

- [X] T027 [US4] Add lane-unique image-build timing capture, `write-ci-timing.mjs` invocation, and upload artifact steps for both `e2e-desktop` and `e2e-browser-smoke` in `.github/workflows/ci.yml`, preserving the slice-2 report-only timing contract and using matrix-specific artifact names for desktop lanes
- [X] T028 [US4] Add total-lane timing capture from job start through browser execution for both browser lane types in `.github/workflows/ci.yml`, with `if: ${{ !cancelled() }}` timing writes/uploads so failures still produce evidence but cancellations do not upload partial artifacts
- [X] T029 [US4] Add aggregate evaluation timing using lane name `aggregate-e2e` in `.github/workflows/ci.yml`, reusing `scripts/ci/write-ci-timing.mjs` and artifact upload behavior consistent with aggregate `check`
- [X] T030 [US4] Complete `scripts/ci/validate-playwright-shard-config.mjs` so it verifies the implemented timing artifact shape, lane isolation inputs, matrix/output wiring, project/shard arguments, smoke lane, fail-closed aggregate, unchanged retry/project invariants, and absence of hard wall-clock or selective-test gates
- [X] T031 [US4] Update `scripts/ci/validate-docker-cache-config.mjs` so slice-2 Docker cache invariants are enforced for both `e2e-desktop` and `e2e-browser-smoke` lane jobs rather than the removed direct execution job, without weakening manifest-first Dockerfile, compose-target, cache-scope, no-push, or prebuilt-verification checks
- [X] T032 [US4] Add the `node scripts/ci/validate-playwright-shard-config.mjs` invocation to the existing `static-build-docs` validation sequence in `.github/workflows/ci.yml`
- [X] T033 [US4] Run `node scripts/ci/validate-playwright-shard-config.mjs`, `node scripts/ci/validate-ci-speed-config.mjs`, `node scripts/ci/validate-docker-cache-config.mjs`, and `node scripts/ci/validate-playwright-viewport-config.mjs` from the repository root and fix all reported drift

**Checkpoint**: User Story 4 is complete — evidence exists for tuning and structural drift fails before slow CI feedback

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Document the topology, validate the whole feature, and preserve repository guardrails

- [X] T034 [P] Update `playwright/README.md` with local single-stack behavior, CI lane/shard behavior, lane environment variables, and the warning that parallel local lanes are not the required validation path because artifact/private-material directories are shared in one checkout
- [X] T035 [P] Update `playwright/tests/README.md` so contributors understand desktop tests are sharded by file in CI, tests inside one stack remain serial, new tests must be file-self-contained against fresh seeded state, and smoke coverage still requires deliberate `@smoke` tagging
- [X] T036 [P] Update `playwright/coverage-matrix.md` so browser coverage governance describes desktop shard lanes, the separate smoke lane, unchanged responsive-coverage obligations, and the full-coverage invariant
- [X] T037 [P] Update `docs/branching-and-releasing.md` so the required `e2e` gate description accurately covers centralized desktop sharding, browser-smoke fan-out, fail-closed aggregation, and report-only timing while preserving the `check` contract
- [X] T038 Run all quickstart static/inventory validation in `specs/089-playwright-shard-fanout/quickstart.md` sections 2-5 and record results for PR evidence
- [X] T039 Run the complete default local workload with `cd playwright && pnpm e2e` (use `pnpm e2e:debug` only for diagnosis and `pnpm e2e:down` for cleanup) and confirm the orchestrator still passes the unsharded local suite; investigate hidden cross-file dependencies with the smallest file-local test correction and do not patch `packages/**` from this test-infrastructure branch
- [X] T040 Run repository verification appropriate to changed files, at minimum `pnpm build` plus all five documentation consistency checks listed in `specs/089-playwright-shard-fanout/quickstart.md` section 8; if `packages/**` changes unexpectedly, run owning package verification or revert the unintended package change
- [X] T041 Update `docs/roadmap.md` in the ship commit to mark `089-playwright-shard-fanout` shipped and revise the Next entry so the completed ADR-135 CI-speed sequence is accurately represented
- [X] T042 Flip `specs/089-playwright-shard-fanout/spec.md` status from `Draft` to `Shipped` only in the final ship commit after all validation and review loops pass

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — creates failing oracles first
- **Foundational (Phase 2)**: Depends on Setup and blocks all workflow lane stories because every lane needs safe isolated orchestration
- **User Stories (Phases 3-6)**: US1 establishes the aggregate workflow skeleton; US2/US3 refine disjoint lane types; US4 adds cross-cutting evidence/validation and depends on lane shapes being present
- **Polish (Phase 7)**: Depends on all user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: Depends on Foundational matrix output; no dependency on other lane stories beyond their job names existing
- **User Story 2 (P1)**: Depends on the US1 workflow skeleton and lane-safe orchestration; independently testable through desktop shard inventory
- **User Story 3 (P1)**: Depends on the US1 workflow skeleton and lane-safe orchestration; independently testable through smoke inventory
- **User Story 4 (P2)**: Depends on US2/US3 lane shapes so timing/validator checks target real rather than hypothetical topology

### Within Each User Story

- Validator/test-oracle work precedes topology implementation
- Matrix/config generation precedes workflow matrix consumption
- Lane-safe orchestration precedes lane workflow implementation
- Workflow structure precedes inventory and workload validation
- Documentation follows final behavior

### Parallel Opportunities

- T003 and T004 can proceed in parallel because they edit different focused test files
- T034, T035, T036, and T037 can proceed in parallel because they edit different documentation files
- Desktop and smoke inventory checks can run in parallel once workflow/config implementation is complete
- Static validator updates in T016 and T031 touch different files and can proceed in parallel after workflow shape stabilizes

---

## Parallel Example: Setup

```bash
# These focused test-first updates touch disjoint files and can proceed together:
Task: "Update playwright/tests/infra/preflight.spec.ts"
Task: "Update playwright/tests/infra/stack-lifecycle.spec.ts"
```

## Parallel Example: Polish

```bash
# These documentation updates touch disjoint canonical files and can proceed together:
Task: "Update playwright/README.md"
Task: "Update playwright/tests/README.md"
Task: "Update playwright/coverage-matrix.md"
Task: "Update docs/branching-and-releasing.md"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: failing validator/orchestrator-test oracle
2. Complete Phase 2: centralized matrix and lane-safe orchestration
3. Complete Phase 3: stable fail-closed aggregate `e2e` skeleton
4. **STOP and VALIDATE**: static topology proves the gate cannot false-green missing lanes

### Incremental Delivery

1. Add User Story 2 desktop sharding and validate disjoint complete inventory
2. Add User Story 3 smoke fan-out and validate unchanged smoke inventory
3. Add User Story 4 timing/topology evidence and static validation
4. Complete documentation, full workload, repository verification, roadmap, and ship-status updates

### Single-Agent Strategy

This run is executed by one agent, so tasks proceed sequentially even when marked [P]; [P] annotations preserve review clarity and future parallel execution opportunities.

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- T005 must fail before implementation; do not skip capturing that evidence
- Do not modify application source under `packages/**` for test failures; file issues instead per AGENTS.md
- Do not implement curated/duration-aware sharding, per-test data namespacing, retry-policy changes, Docker redesign, GHCR publication, boot/seed optimization, hard wall-clock gates, merge automation, or a `develop`/umbrella branch in this feature

## Phase 8: Convergence

- [X] T043 Correct the opening local-stack wording in `playwright/tests/README.md` so it distinguishes the default local `componode-pw` workload from guarded CI lane projects per FR-022 (partial)
