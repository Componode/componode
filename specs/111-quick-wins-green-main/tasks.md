# Tasks: Quick Wins and a Green Main

**Input**: Design documents from `/specs/111-quick-wins-green-main/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/ci-automation.md](contracts/ci-automation.md), [quickstart.md](quickstart.md)

**Tests**: Included because FR-022 requires repository-local automated tests or script-level harnesses before workflow logic changes. Infrastructure validation is adapted: pure logic uses Node tests and workflow topology uses failing structural oracles before implementation.

**Organization**: Tasks are grouped by user story. `.github/workflows/ci.yml` and validator files are edited sequentially even when stories are conceptually independent because parallel edits to the same YAML/source files would conflict.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1–US5)
- Every task names the file path it changes or validates

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish baseline evidence artifacts without changing automation behavior

- [x] T001 Review `.github/workflows/ci.yml`, `.github/workflows/docs.yml`, `.github/workflows/scorecard.yml`, `.github/dependabot.yml`, `.dockerignore`, `playwright/compose.test.yml`, `playwright/scripts/compose.ts`, `scripts/ci/validate-ci-speed-config.mjs`, `scripts/ci/validate-docker-cache-config.mjs`, and `scripts/ci/validate-playwright-shard-config.mjs` to confirm the baseline captured in `specs/111-quick-wins-green-main/research.md`
- [x] T002 Create `specs/111-quick-wins-green-main/failure-dispositions.md` with a pending row for each of the six researched failure categories: fixed-expiry sessions sort, concurrent settings toggle race, missing `postgres:16.11-alpine`, TLS certificate import intermittent, Playwright list-standards intermittent, and Playwright component-group-detail intermittent; also create `specs/111-quick-wins-green-main/evidence.md` with empty sections for timing, cache, shard-balance, unmeasured-boundary, and cross-job image-sharing evidence

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Write the failing test-first oracles that define the quick-win contracts before implementation

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [x] T003 [P] Create `scripts/ci/tests/dependency-metadata-changes.test.mjs` with failing Node tests for push events always requiring audit, package manifest changes, lockfile changes, pnpm workspace/config changes, non-dependency documentation changes, renamed/deleted dependency paths via `--no-renames` diff semantics, unknown/diff-failure fail-closed behavior, and malformed CLI invocation failure in `scripts/ci/detect-dependency-metadata-changes.mjs`
- [x] T004 [P] Create `scripts/ci/tests/playwright-desktop-shard-files.test.mjs` with failing Node tests for deterministic assignment, every fixture spec file assigned exactly once, disjoint non-empty shards, invalid index/count failure, POSIX path output, and no use of Playwright `--shard` in `scripts/ci/playwright-desktop-shard-files.mjs`
- [x] T005 [P] Create `scripts/ci/validate-quick-wins-config.mjs` as the structural oracle parsing `.github/dependabot.yml`, `.github/workflows/dependency-audit.yml`, `.github/workflows/docs.yml`, and `.github/workflows/scorecard.yml` and asserting Dependabot grouping/rebase contracts, daily audit trigger/permissions/no-install behavior, docs path filtering and skip-deploy work gating, and absence of Scorecard `release/**` push behavior
- [x] T006 Update `scripts/ci/validate-ci-speed-config.mjs` with failing structural assertions for `timeout-minutes: 15` on every `.github/workflows/ci.yml` job, explicit PostgreSQL image pull before backend integration test execution matching `packages/backend/test/helpers/testcontainers.ts`, `ci-config` dependency-audit output wiring, conditional audit execution in `static-build-docs`, unchanged retry counts, and unchanged aggregate `check`/`e2e` contracts
- [x] T007 Update `scripts/ci/validate-docker-cache-config.mjs` with failing structural assertions for exactly four reusable image/cache identities (`app`, `agent`, `mocks`, `runner`), cache writes only from `e2e-desktop` matrix index 1 on `push` to `refs/heads/main`, no browser-smoke cache writes, one shared `componode-pw/mocks:local` image with `mock-github` as canonical build carrier, ratified `.dockerignore` exclusions, and zero-timeout Compose teardown in `playwright/scripts/compose.ts`
- [x] T008 Update `scripts/ci/validate-playwright-shard-config.mjs` with failing structural assertions that desktop lanes invoke `scripts/ci/playwright-desktop-shard-files.mjs` and positional file filters rather than Playwright `--shard`, all `playwright/tests/**/*.spec.ts` files are covered exactly once, the configured shard count still comes from `.github/ci/playwright-desktop-shards.json`, and aggregate `e2e` topology is unchanged
- [x] T009 Run `pnpm test:ci-scripts`, `node scripts/ci/validate-quick-wins-config.mjs`, `node scripts/ci/validate-ci-speed-config.mjs`, `node scripts/ci/validate-docker-cache-config.mjs`, and `node scripts/ci/validate-playwright-shard-config.mjs`; capture the expected failures in `specs/111-quick-wins-green-main/failure-dispositions.md` or a temporary note for later PR evidence showing missing helpers and current topology violations

**Checkpoint**: Failing test-first oracles exist; user story implementation can begin

---

## Phase 3: User Story 1 - Main failures are fixed at the cause (Priority: P1) 🎯 MVP

**Goal**: Document every recurring `main` failure disposition, fix still-present infrastructure causes, explicitly prepare the Postgres test image, bound job runtime, and leave retry counts unchanged

**Independent Test**: `specs/111-quick-wins-green-main/failure-dispositions.md` has evidence-backed dispositions for 100% of researched categories; `node scripts/ci/validate-ci-speed-config.mjs` proves the Postgres-pull, timeout, and no-new-retry contract

### Implementation for User Story 1

- [x] T010 [US1] Add `timeout-minutes: 15` to every job in `.github/workflows/ci.yml`, replacing the existing 45-minute e2e job limits and preserving every existing job name and required aggregate context
- [x] T011 [US1] Add an explicit PostgreSQL image pull step to the `backend-integration` job in `.github/workflows/ci.yml` before `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts`, using exactly the image constructed in `packages/backend/test/helpers/testcontainers.ts`
- [x] T012 [US1] Inspect `packages/backend/test/integration/sessions.test.ts` and record in `specs/111-quick-wins-green-main/failure-dispositions.md` whether the fixed-expiry sessions sort failure is already fixed by dynamic `Date.now()` expiry data, including the validating command/result and the #398 commit evidence
- [x] T013 [US1] Inspect `packages/backend/src/services/settings-service.ts` and `packages/backend/test/integration/openshift-mandatory-target.test.ts` and record in `specs/111-quick-wins-green-main/failure-dispositions.md` whether the concurrent settings toggle race is already fixed by generation-guarded cache publication, including validating command/result and the #391 commit evidence
- [x] T014 [US1] Run or inspect targeted TLS evidence using `packages/backend/test/integration/tls-certificate-import.test.ts`; if it passes without reproduction, record `monitor-intermittent` in `specs/111-quick-wins-green-main/failure-dispositions.md` with the exact command/result, otherwise fix the reproduced cause in the owning backend/importer test or source file without adding retries
- [x] T015 [US1] Inspect or run targeted Playwright evidence for `playwright/tests/journeys/list-standards.spec.ts` and record in `specs/111-quick-wins-green-main/failure-dispositions.md` either a reproduced cause-level fix or a `monitor-intermittent` disposition with exact evidence and no speculative change
- [x] T016 [US1] Inspect or run targeted Playwright evidence for `playwright/tests/journeys/component-groups.spec.ts` and record in `specs/111-quick-wins-green-main/failure-dispositions.md` either a reproduced cause-level fix or a `monitor-intermittent` disposition with exact evidence and no speculative change
- [x] T017 [US1] Update `specs/111-quick-wins-green-main/failure-dispositions.md` so the missing `postgres:16.11-alpine` category is `fixed-here` by the explicit pull in `.github/workflows/ci.yml` plus the validator cross-check in `scripts/ci/validate-ci-speed-config.mjs`
- [x] T018 [US1] Run `pnpm test:ci-scripts` and `node scripts/ci/validate-ci-speed-config.mjs`; fix failures in `.github/workflows/ci.yml` or `scripts/ci/validate-ci-speed-config.mjs` until the timeout/Postgres/no-retry/audit-structure contract passes without changing required check names or retry counts

**Checkpoint**: User Story 1 is functionally complete: every recurring failure category has an evidence-backed disposition, and validation jobs are bounded without hiding failures

---

## Phase 4: User Story 2 - Docker and end-to-end work stops evicting itself (Priority: P1)

**Goal**: Reduce cache churn and repeated image construction while preserving the full e2e coverage contract

**Independent Test**: `node scripts/ci/validate-docker-cache-config.mjs`, `node scripts/ci/validate-playwright-shard-config.mjs`, Buildx Bake resolution, and Compose image resolution prove read-only PR cache behavior, one `main` writer, one shared mocks image, dockerignore coverage, zero-timeout teardown, and exact-once desktop shard assignment

### Implementation for User Story 2

- [x] T019 [US2] Update `playwright/compose.test.yml` so all eight mock services use `image: componode-pw/mocks:local`, `mock-github` remains the single canonical build carrier for that image, and the other seven mock services remove duplicate `build` sections while preserving their distinct commands, environment, network aliases, healthchecks, volumes, user settings, and dependencies
- [x] T020 [US2] Update `.dockerignore` to exclude root `docs/`, `docs-site/`, `playwright/`, `.github/`, `.changeset/`, `.claude/`, and `.agents/` while preserving every existing exclusion for dependency/build artifacts, env files, logs, `.git`, `.specify`, `.devin`, `researches`, `specs`, `AGENTS.md`, and `README.md`
- [x] T021 [US2] Update `playwright/scripts/compose.ts` so `composeDown` invokes Compose down with `-v`, `--remove-orphans`, and `--timeout 0` while preserving workload project guards and the prohibition on prune operations
- [x] T022 [US2] Implement `scripts/ci/playwright-desktop-shard-files.mjs` so it scans `playwright/tests/**/*.spec.ts`, normalizes relative POSIX paths, uses deterministic greedy least-loaded assignment weighted by file line count, prints the requested one-based shard's files one per line, and exits nonzero for invalid arguments or empty assignment
- [x] T023 [US2] Update the `Run Playwright lane` step for `e2e-desktop` in `.github/workflows/ci.yml` so it resolves `scripts/ci/playwright-desktop-shard-files.mjs --index "${{ matrix.index }}" --count "${{ matrix.count }}"` into a shell array and passes those files as positional filters to `pnpm e2e:debug -- --project=chromium-desktop`, with no Playwright `--shard` argument
- [x] T024 [US2] Update both Buildx Bake blocks in `.github/workflows/ci.yml` so cache scopes are exactly `componode-pw-app`, `componode-pw-agent`, `componode-pw-mocks`, and `componode-pw-runner`; every lane retains `cache-from`, only `e2e-desktop` matrix index 1 conditionally emits `cache-to` when `github.event_name == 'push'` and `github.ref == 'refs/heads/main'`, all other desktop shards emit empty cache-write values, and `e2e-browser-smoke` has no `cache-to` entries
- [x] T025 [US2] Run `pnpm test:ci-scripts` and fix `scripts/ci/playwright-desktop-shard-files.mjs` or `scripts/ci/tests/playwright-desktop-shard-files.test.mjs` until deterministic disjoint-union assignment tests pass
- [x] T026 [US2] Run the Compose/Bake resolution checks documented in `specs/111-quick-wins-green-main/quickstart.md` against `playwright/compose.test.yml`; confirm only four build targets remain and all mock services resolve `componode-pw/mocks:local`
- [x] T027 [US2] Run `node scripts/ci/validate-docker-cache-config.mjs` and `node scripts/ci/validate-playwright-shard-config.mjs`; fix failures in `.github/workflows/ci.yml`, `.dockerignore`, `playwright/compose.test.yml`, or `playwright/scripts/compose.ts` until both validators pass

**Checkpoint**: User Story 2 is complete: e2e topology preserves coverage while eliminating duplicate mock identities, PR cache writes, avoidable context invalidation, graceful-stop teardown delay, and contiguous shard clustering

---

## Phase 5: User Story 3 - Maintenance automation produces less noise (Priority: P2)

**Goal**: Group dependency updates appropriately, stop automatic rebasing noise, preserve dependency security enforcement, and move time-based advisory detection to daily trunk evidence

**Independent Test**: `node scripts/ci/validate-quick-wins-config.mjs`, `pnpm test:ci-scripts`, and `node scripts/ci/validate-ci-speed-config.mjs` prove Dependabot grouping/rebase behavior, daily audit topology, and fail-closed audit gating for ordinary PRs

### Implementation for User Story 3

- [x] T028 [US3] Implement `scripts/ci/detect-dependency-metadata-changes.mjs` with exported pure path-classification functions plus CLI behavior matching `specs/111-quick-wins-green-main/contracts/ci-automation.md`, including `--no-renames` diff semantics, output writing, non-PR always-required behavior, and fail-closed unknown-diff behavior
- [x] T029 [US3] Update `ci-config` in `.github/workflows/ci.yml` to checkout sufficient history for pull-request diffs, run `scripts/ci/detect-dependency-metadata-changes.mjs`, and expose `dependency-audit-required` as a job output while preserving existing backend and Playwright matrix outputs
- [x] T030 [US3] Update `static-build-docs` in `.github/workflows/ci.yml` to depend on `ci-config` and run `pnpm audit --prod --audit-level=high` only when `needs.ci-config.outputs.dependency-audit-required == 'true'`, leaving every other validation step unconditional
- [x] T031 [US3] Update `.github/dependabot.yml` so every update entry has `rebase-strategy: disabled`; npm development minor/patch grouping remains intact, npm production minor/patch updates are grouped together while majors remain separate, and GitHub Actions minor/patch updates are grouped together while majors remain separate
- [x] T032 [US3] Create `.github/workflows/dependency-audit.yml` with daily schedule and `workflow_dispatch` triggers, least-privilege read permissions, SHA-pinned checkout/pnpm/Node setup actions, no dependency-install step, and a final `pnpm audit --prod --audit-level=high` step
- [x] T033 [US3] Run `pnpm test:ci-scripts` and fix `scripts/ci/detect-dependency-metadata-changes.mjs` or `scripts/ci/tests/dependency-metadata-changes.test.mjs` until all dependency-audit classifier tests pass
- [x] T034 [US3] Run `node scripts/ci/validate-quick-wins-config.mjs` and `node scripts/ci/validate-ci-speed-config.mjs`; fix failures in `.github/dependabot.yml`, `.github/workflows/dependency-audit.yml`, or `.github/workflows/ci.yml` until the dependency-noise and audit contracts pass

**Checkpoint**: User Story 3 is complete: dependency automation is quieter without weakening high-severity audit or dependency-review enforcement

---

## Phase 6: User Story 4 - Non-validation automation runs only when useful (Priority: P2)

**Goal**: Avoid discarded documentation builds and unsupported release-branch Scorecard runs while preserving release-tag publication behavior

**Independent Test**: `node scripts/ci/validate-quick-wins-config.mjs` proves docs path filtering, skip-deploy install/build/upload gating, intact tag triggers, and no Scorecard `release/**` push behavior

### Implementation for User Story 4

- [x] T035 [US4] Update `.github/workflows/docs.yml` so the `push` trigger uses exactly the conservative docs input path list in `specs/111-quick-wins-green-main/contracts/ci-automation.md` while preserving tag push/create publication behavior
- [x] T036 [US4] Update `.github/workflows/docs.yml` so when `steps.prerelease.outputs.skip_deploy == 'true'` it skips dependency installation, production/development docs builds, build-identity validation of built output, combined artifact composition, and Pages artifact upload, while production-tag resolution, source checkout, build-identity resolution, and skip detection still run
- [x] T037 [US4] Update `.github/workflows/scorecard.yml` so push branches contain only `main` and the job condition no longer includes `release/` branches, preserving schedule and branch-protection behavior
- [x] T038 [US4] Run `node scripts/ci/validate-quick-wins-config.mjs`; fix `.github/workflows/docs.yml` or `.github/workflows/scorecard.yml` until docs/scorecard topology passes without weakening tag-driven docs deployment

**Checkpoint**: User Story 4 is complete: non-validation automation no longer performs output work that cannot be used

---

## Phase 7: User Story 5 - Quick-win effects are measured honestly (Priority: P3)

**Goal**: Record before/after evidence, unmeasured boundaries, and whether cross-job image sharing remains necessary

**Independent Test**: PR evidence follows `specs/111-quick-wins-green-main/quickstart.md` and labels every unavailable real-world measurement as unmeasured rather than claiming broad CI latency targets

### Implementation for User Story 5

- [x] T039 [US5] Update `docs/branching-and-releasing.md` in the CI gate topology section with concise same-change documentation for conditional audit execution, 15-minute timeout guardrails, explicit Postgres image preparation, shared mocks image/cache identity, main-only cache writer policy, curated desktop file assignment, daily dependency audit, and docs/scorecard waste removal without duplicating release-process detail
- [x] T040 [US5] Inspect local validator output and the feature PR's CI timing artifacts for `.github/workflows/ci.yml`; record before/after observations for image build, lane time, teardown, shard balance, and cache behavior in `specs/111-quick-wins-green-main/evidence.md`
- [x] T041 [US5] Record in `specs/111-quick-wins-green-main/evidence.md` whether end-to-end image builds remain a dominant cost after the shared mocks/cache changes and whether cross-job image sharing is still needed as a later decision, explicitly marking post-merge cache behavior as unmeasured if unavailable
- [x] T042 [US5] Verify every success-criteria evidence boundary in `specs/111-quick-wins-green-main/spec.md` is represented in the planned PR body: measured observations, unmeasured labels, no broad latency-target claim, no retry increase, no required-check/ruleset change, and no later-initiative implementation

**Checkpoint**: User Story 5 is complete: the PR evidence distinguishes measured improvement from honest uncertainty and preserves evidence for later CI decisions

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Same-change validator integration, documentation consistency, exclusion review, and final local verification

- [x] T043 Update `.github/workflows/ci.yml` so `static-build-docs` runs `node scripts/ci/validate-quick-wins-config.mjs` alongside the existing CI-speed, Docker-cache, Playwright viewport/shard, release, trunk, and CI-script validation steps
- [x] T044 Review `git diff --name-only main...HEAD` and confirm zero changes to repository rulesets, required check names, human merge authority, production approval behavior, release publication ordering, template databases, change-based skipping, merge queues, preflight gating, cross-workflow image promotion, product APIs, database migrations, importer behavior, frontend workflows, or the untracked `.devin/sec-review_OLD/` files; record the review in `specs/111-quick-wins-green-main/evidence.md`
- [x] T045 Run `pnpm test:ci-scripts`, `node scripts/ci/validate-quick-wins-config.mjs`, `node scripts/ci/validate-ci-speed-config.mjs`, `node scripts/ci/validate-docker-cache-config.mjs`, `node scripts/ci/validate-playwright-shard-config.mjs`, `node scripts/ci/validate-playwright-viewport-config.mjs`, `node scripts/ci/validate-release-safety-config.mjs`, and `bash scripts/validate-trunk-release-config.sh`; fix all failures in the owning files under `.github/`, `scripts/ci/`, `playwright/`, or `.dockerignore`
- [x] T046 Run root `pnpm build` and, if any `packages/**` source file changed during reliability fixes, run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` in each changed package directory as required by `AGENTS.md`
- [x] T047 Run `pnpm --filter @componode/backend docs:api:check`, `pnpm --filter @componode/backend docs:importers:check`, `pnpm --filter @componode/backend docs:schema:check`, `pnpm --filter @componode/backend docs:sidebar:check`, and `pnpm --filter @componode/backend docs:oracle:check`; fix any documentation drift in the owning `docs/` or generated source files
- [x] T048 Audit the final diff against the documentation impact gate in `AGENTS.md` and the ADR fidelity rule using `docs/branching-and-releasing.md`, `researches/adrs/ADR-135-ci-speed-topology-and-test-parallelization.md`, `researches/adrs/ADR-140-release-publication-gates.md`, and `researches/adrs/ADR-141-change-aware-validation.md`; add any required implementation back-pointer or documentation correction in the same change
- [x] T049 Prepare final PR evidence using `specs/111-quick-wins-green-main/quickstart.md`: initial failing test/validator output, final passing output, exact recurring-failure dispositions from `specs/111-quick-wins-green-main/failure-dispositions.md`, before/after timing or cache evidence where observable, unavailable measurements marked unmeasured, and the cross-job image-sharing decision
- [x] T050 Flip `specs/111-quick-wins-green-main/spec.md` status from `Draft` to `Shipped` only in the final ship commit and update `docs/roadmap.md` to mark the quick-wins/green-main item shipped while preserving every numbered spec entry and revising the Next entry

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories because it creates failing test-first oracles
- **User Story 1 (Phase 3)**: Depends on Foundational; edits `.github/workflows/ci.yml`
- **User Story 2 (Phase 4)**: Depends on User Story 1 because both edit `.github/workflows/ci.yml` and CI validators
- **User Story 3 (Phase 5)**: Depends on User Story 2 because it further edits `ci-config`/`static-build-docs` in `.github/workflows/ci.yml`
- **User Story 4 (Phase 6)**: Logically independent but sequenced after User Story 3 because both use `validate-quick-wins-config.mjs`
- **User Story 5 (Phase 7)**: Depends on User Stories 1–4 because it measures and documents the final topology
- **Polish (Phase 8)**: Depends on all user stories

### User Story Dependencies

- **US1**: Foundational only; establishes reliability dispositions, timeouts, and Postgres preparation
- **US2**: Requires US1 sequencing for shared `ci.yml` edits; changes Docker/e2e topology
- **US3**: Requires US2 sequencing for shared `ci.yml` edits; adds audit gating and maintenance automation
- **US4**: Independent workflow files but shares the quick-wins validator with US3
- **US5**: Requires all implementation stories so evidence reflects final behavior

### Within Each User Story

- Failing oracles from Phase 2 must exist before implementation
- Helper implementation before workflow wiring
- Workflow/config implementation before validator-pass attempts
- Evidence/disposition updates after the relevant behavior is verified

### Parallel Opportunities

- T003, T004, and T005 can be written in parallel (different new files)
- T006, T007, and T008 can be written in parallel (different validator files)
- T012–T016 are mostly independent evidence re-checks but must all update `failure-dispositions.md` sequentially to avoid conflicts
- T035–T037 touch two different workflow files but should be validated together

---

## Parallel Example: User Story 2

```bash
# Independent implementation surfaces before integration:
Task: "Update .dockerignore exclusions"
Task: "Implement scripts/ci/playwright-desktop-shard-files.mjs"
Task: "Update playwright/scripts/compose.ts zero-timeout teardown"

# Then integrate shared workflow/compose surfaces sequentially:
Task: "Update playwright/compose.test.yml shared mocks image"
Task: "Update .github/workflows/ci.yml cache writer policy and shard invocation"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational failing oracles
3. Complete Phase 3: User Story 1 reliability dispositions/timeouts/Postgres
4. **STOP and VALIDATE**: `validate-ci-speed-config.mjs` passes and every failure category has a disposition
5. Continue only after the trunk-reliability evidence is coherent

### Incremental Delivery

1. Setup + Foundational → test-first oracle baseline ready
2. User Story 1 → trunk reliability evidence ready
3. User Story 2 → Docker/e2e waste reduction ready
4. User Story 3 → dependency automation noise reduction ready
5. User Story 4 → docs/scorecard waste removal ready
6. User Story 5 + Polish → evidence, docs, and final validation ready

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to a specific user story for traceability
- Validators are implementation oracles, not optional post-hoc checks
- Verify tests/validators fail before implementing the corresponding behavior
- Do not commit or touch the unrelated untracked `.devin/sec-review_OLD/` files
- Do not add retries, weaken audit levels, rename required checks, alter rulesets, implement template databases, implement change-based skipping, or share images across workflows in this feature

## Phase 9: Convergence

- [x] T051 Correct the stale Dependabot grouping comment so it accurately states that production minor/patch updates are grouped while major updates remain individual per FR-012 and FR-027 (partial)

## Phase 10: Review

- [x] T052 Amend ADR-141 with an explicit audit-specific conditional-enforcement decision that preserves report-only change-based test skipping as deferred work, documenting the daily trunk audit backstop and audit's external-advisory state (code-review: standards)
- [x] T053 Change `ci-config` dependency metadata detection so pull requests execute the classifier from the base branch when available and fail closed to requiring audit when the base classifier is unavailable, with same-change structural validator coverage (code-review: standards)
- [x] T054 Add the missing audit/new-advisory trunk-failure disposition to `specs/111-quick-wins-green-main/failure-dispositions.md`, distinguishing remediation of the observed advisory from intentional future trunk audit failures and unrelated-PR noise reduction (code-review: spec)
- [x] T055 Remove cache-writer policy and conditional cache-to placeholders from the non-matrix `e2e-browser-smoke` lane while retaining cache-from reads, and update Docker-cache validator coverage to enforce the lane-specific read/write contract (code-review: spec)
- [x] T056 Update the CI-speed validator so the backend integration PostgreSQL pull image is extracted from `packages/backend/test/helpers/testcontainers.ts` and cross-checked against the workflow rather than hardcoded (code-review: spec)
- [x] T057 Add `CONTEXT.md` and `CLAUDE.md` to root `.dockerignore` and extend Docker-cache validator coverage for those non-runtime documentation/agent-instruction inputs (code-review: spec)
- [x] T058 Strengthen quick-wins Dependabot validation so root/playwright Docker entries retain their cadence, labels, and ignore rules while adding `rebase-strategy: disabled` (code-review: standards)
- [x] T059 Correct `docs/branching-and-releasing.md` timeout wording to scope the 15-minute guarantee to jobs in `.github/workflows/ci.yml` rather than every CI/release workflow job (code-review: standards)
