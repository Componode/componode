# Tasks: Change-Based Skipping

**Input**: Design documents from `/specs/113-change-based-skipping/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: Test-first is required by the constitution and plan. New classifier/evidence logic and workflow structural oracles must be written and shown failing before implementation.

**Organization**: Tasks are grouped by user story. Because this is CI infrastructure, later workflow/evidence stories depend on the classifier built in User Story 1.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1-US5)
- Exact file paths are included in each task

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish evidence capture and baseline facts before changing workflow logic

- [X] T001 Create the initial evidence log skeleton with baseline, red-first, implementation, final-validation, and unmeasured-boundary sections in `specs/113-change-based-skipping/evidence.md`
- [X] T002 Record the pre-change required validation topology facts (required aggregate jobs, fan-out jobs, matrix generators, retry invariants, dependency-audit gate, and CodeQL matrix shape) in `specs/113-change-based-skipping/evidence.md`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Capture a clean baseline against which red-first and final evidence can be compared

**⚠️ CRITICAL**: No user story work can begin until this baseline is complete

- [X] T003 Run `pnpm test:ci-scripts` and record the pre-change pass count/output summary in `specs/113-change-based-skipping/evidence.md`
- [X] T004 Run `node scripts/ci/validate-ci-speed-config.mjs`, `node scripts/ci/validate-quick-wins-config.mjs`, `node scripts/ci/validate-release-safety-config.mjs`, and `bash scripts/validate-trunk-release-config.sh`; record the pre-change green baseline in `specs/113-change-based-skipping/evidence.md`

**Checkpoint**: Baseline evidence is captured; classifier work can begin

---

## Phase 3: User Story 1 - Pull requests receive a conservative change classification (Priority: P1) 🎯 MVP

**Goal**: A deterministic classifier maps changed paths to inert/docs/full, aggregates mixed input conservatively, and emits schema-versioned report-only JSON plus a human summary.

**Independent Test**: Run `pnpm test:ci-scripts` and direct local CLI fixtures; verify canonical inert/docs/full/mixed inputs without relying on a live pull request.

### Tests for User Story 1 (write first, show red)

- [X] T005 [US1] Write red-first classifier, schema, diff, lane-matrix, CLI, and bootstrap-writer tests in `scripts/ci/tests/change-classification.test.mjs`, covering every exact inert prefix/file (`researches/`, `specs/`, `.specify/`, `.agents/`, `.claude/`, `.devin/`, `.changeset/`, `AGENTS.md`, `CLAUDE.md`, `LICENSE`, `.gitignore`), exact docs inputs (`docs/`, `docs-site/`, root-level `*.md` after inert precedence, `.env.example`, `docker-compose.yml`), unmatched full paths, mixed aggregation, empty/malformed input, non-PR events, Windows separators without case folding, and complete lane decisions
- [X] T006 [US1] Run `pnpm test:ci-scripts`, confirm the new tests fail because `scripts/ci/classify-change.mjs` and `scripts/ci/write-change-classification-bootstrap.mjs` do not exist or do not satisfy the contract, and record the red output in `specs/113-change-based-skipping/evidence.md`

### Implementation for User Story 1

- [X] T007 [US1] Implement the self-contained dependency-free classifier CLI and exported pure functions in `scripts/ci/classify-change.mjs`, including path normalization, exact class rules, conservative aggregation, `git diff --no-renames --name-only <base>...<head>`, schema-version-1 JSON output, complete lane decisions, identity environment capture, human summary output, and fail-closed full results for unavailable input
- [X] T008 [US1] Implement the constant bootstrap artifact writer in `scripts/ci/write-change-classification-bootstrap.mjs`; it must accept event/output arguments, must not read or classify diff paths, and must emit only `classifier_source: base-unavailable`, `diff_status: unavailable`, `overall_class: full`, `reason: base-classifier-unavailable`, `enforcement_mode: report-only`, empty `files`, and the complete contract lane matrix
- [X] T009 [US1] Run `pnpm test:ci-scripts` until the classifier/bootstrap tests pass, then record the green output in `specs/113-change-based-skipping/evidence.md`
- [X] T010 [US1] Exercise `scripts/ci/classify-change.mjs` and `scripts/ci/write-change-classification-bootstrap.mjs` with local fixture invocations, inspect the emitted JSON for required fields (`schema_version`, `kind`, `enforcement_mode`, identity fields, `classifier_source`, `diff_status`, `overall_class`, `reason`, `files`, `lane_decisions`, `generated_at`), and record the result in `specs/113-change-based-skipping/evidence.md`

**Checkpoint**: User Story 1 is independently functional; the classifier can be trusted by workflow integration

---

## Phase 4: User Story 2 - Report-only mode never reduces validation (Priority: P1)

**Goal**: CI emits predictions without allowing those predictions to alter any existing validation execution.

**Independent Test**: Run structural validators and inspect `.github/workflows/ci.yml`; verify classification exists but no validation job, step, matrix, retry, shard, or required check consumes it.

### Tests for User Story 2 (write first, show red)

- [X] T011 [US2] Update `scripts/ci/validate-ci-speed-config.mjs` with red-first structural expectations that `ci-config` invokes `scripts/ci/classify-change.mjs`, uploads a `change-classification` artifact, uses SHA-pinned artifact actions, and that no validation job/step `if` expression or matrix expression consumes `change-classification` outputs while existing required job names, matrices, retry counts, aggregate evaluation, and dependency-audit behavior remain unchanged
- [X] T012 [US2] Run `node scripts/ci/validate-ci-speed-config.mjs`, confirm the new classification/report-only checks fail before workflow integration, and record the red output in `specs/113-change-based-skipping/evidence.md`

### Implementation for User Story 2

- [X] T013 [US2] Wire `.github/workflows/ci.yml` `ci-config` to run report-only classification for pull_request and non-pull_request events using the classifier contract, write `change-classification/classification.json`, and upload it as the `change-classification` artifact; do not wire classification outputs into any validation job, validation step, matrix, shard, retry, or required-check behavior
- [X] T014 [US2] Run `node scripts/ci/validate-ci-speed-config.mjs` until the User Story 2 report-only topology checks pass, inspect the final workflow diff for absence of enforcement wiring, and record green evidence in `specs/113-change-based-skipping/evidence.md`

**Checkpoint**: CI emits predictions while existing validation behavior is structurally unchanged

---

## Phase 5: User Story 3 - Unknown or unsafe inputs fail closed to full validation (Priority: P1)

**Goal**: Pull-request classification uses the base branch's classifier, non-PR events are full/not-applicable, rename/delete paths remain visible, and bootstrap or diff failure produces constant full/unavailable evidence.

**Independent Test**: Run classifier failure fixtures and structural validators; verify every uncertain input produces full validation with an explicit reason.

### Tests for User Story 3 (write first, show red)

- [X] T015 [US3] Extend `scripts/ci/tests/change-classification.test.mjs` and `scripts/ci/validate-ci-speed-config.mjs` with red-first coverage for base-branch extraction from `origin/<base-ref>`, temporary `.mjs` execution, `fetch-depth: 0`, `--no-renames`, constant invocation of `scripts/ci/write-change-classification-bootstrap.mjs` when base extraction fails, non-pull-request full/not-applicable behavior, malformed base/head rejection, and explicit bootstrap fields
- [X] T016 [US3] Run `pnpm test:ci-scripts` and `node scripts/ci/validate-ci-speed-config.mjs`, confirm any not-yet-implemented fail-closed workflow/bootstrap expectations fail, and record the red output in `specs/113-change-based-skipping/evidence.md`

### Implementation for User Story 3

- [X] T017 [US3] Complete the fail-closed workflow glue in `.github/workflows/ci.yml`: fetch the pull-request base ref, extract `scripts/ci/classify-change.mjs` from `origin/<base-ref>` into a temporary `.mjs` file, execute that copy for normal pull-request classification, pass pull-request identity environment, invoke only `scripts/ci/write-change-classification-bootstrap.mjs` when extraction fails, and invoke the local classifier with full/not-applicable behavior for non-pull-request events
- [X] T018 [US3] Run `pnpm test:ci-scripts` and `node scripts/ci/validate-ci-speed-config.mjs` until green, exercise malformed/unavailable local fixtures, and record the fail-closed evidence in `specs/113-change-based-skipping/evidence.md`

**Checkpoint**: Unsafe inputs fail closed; steady-state classification cannot judge itself

---

## Phase 6: User Story 4 - Evidence accumulates for the enforcement decision (Priority: P2)

**Goal**: Aggregate jobs emit durable machine-readable evidence linking predictions to actual validation outcomes without weakening validation failure visibility.

**Independent Test**: Run evidence-writer fixtures and structural validators; inspect schema-versioned check/e2e evidence for safe, unsafe, indeterminate, missing, and invalid cases.

### Tests for User Story 4 (write first, show red)

- [X] T019 [US4] Write red-first evidence-writer tests in `scripts/ci/tests/change-skipping-evidence.test.mjs`, covering schema-version-1 required fields, check/e2e scope validation, repeated `--outcome <lane>=<result>` parsing, granular-to-job rollup (`static-build-docs` and `unit-tests` are `partial` for docs), `skip+failure=unsafe`, `skip+success=safe`, `partial+failure=indeterminate`, `run/always-run/independent=not-applicable`, missing classification, invalid classification, human summary output, and malformed CLI failure
- [X] T020 [US4] Run `pnpm test:ci-scripts`, confirm the evidence tests fail because `scripts/ci/write-change-skipping-evidence.mjs` does not exist or does not satisfy the contract, and record the red output in `specs/113-change-based-skipping/evidence.md`

### Implementation for User Story 4

- [X] T021 [US4] Implement `scripts/ci/write-change-skipping-evidence.mjs` with classification loading/fallback identity, lane outcome parsing, job rollup, comparison labels, unsafe/indeterminate counts, schema-versioned JSON output, human summary output, and explicit missing/invalid classification statuses
- [X] T022 [US4] Run `pnpm test:ci-scripts` until evidence-writer tests pass, inspect fixture output JSON, and record green evidence in `specs/113-change-based-skipping/evidence.md`
- [X] T023 [US4] Extend `scripts/ci/validate-ci-speed-config.mjs` with red-first expectations that aggregate `check` and `e2e` preserve evaluation first, then download `change-classification`, invoke `scripts/ci/write-change-skipping-evidence.mjs` with explicit `needs.*.result` values, use `if: always()` for evidence write/upload, use SHA-pinned download/upload actions, upload `change-skipping-evidence-check` and `change-skipping-evidence-e2e`, and keep artifact download failure from suppressing explicit missing-classification evidence
- [X] T024 [US4] Wire `.github/workflows/ci.yml` aggregate `check` and `e2e` jobs to download the classification artifact, write scope-specific evidence after normal `evaluate-check.mjs` evaluation, and upload the evidence artifacts according to `specs/113-change-based-skipping/contracts/report-only-evidence.md`
- [X] T025 [US4] Run `pnpm test:ci-scripts` and `node scripts/ci/validate-ci-speed-config.mjs` until green, inspect representative evidence fixtures for unsafe/indeterminate distinguishability, and record the result in `specs/113-change-based-skipping/evidence.md`

**Checkpoint**: Evidence artifacts support the future 30-PR enforcement review without changing enforcement behavior

---

## Phase 7: User Story 5 - Workflow logic is test-covered and honestly documented (Priority: P2)

**Goal**: Contributor/operator docs, ADR fidelity, and validation evidence accurately explain report-only behavior and its boundaries.

**Independent Test**: Run all CI-script tests, structural validators, root build, and documentation checks; inspect docs and ADR notes for honest report-only language.

### Implementation for User Story 5

- [X] T026 [P] [US5] Update `docs/branching-and-releasing.md` with a concise CI gate topology note explaining report-only change classification, inert/docs/full meaning, bootstrap behavior, evidence artifacts, and the fact that all validation still runs
- [X] T027 [P] [US5] Update `docs/contributing.md` so contributors understand that change-classification summaries are informational only and do not reduce required validation or local quality gates
- [X] T028 [P] [US5] Update `.github/ci/README.md` with a brief non-duplicative pointer to the classification/evidence artifacts and their feature contracts
- [X] T029 [US5] Update `researches/adrs/ADR-141-change-aware-validation.md` with an implementation note for spec 113 that explicitly says only report-only evidence shipped, enforcement and broader classes remain deferred, and update the ADR-141 row in `researches/architecture-decisions.md` with the matching back-pointer
- [X] T030 [US5] Update `specs/113-change-based-skipping/evidence.md` with honest validation evidence, explicitly stating that runner-minute and wall-clock savings are unmeasured/unrealized because enforcement is inactive and that steady-state base-branch classification cannot be proven by the first bootstrap PR alone

**Checkpoint**: Documentation and fidelity notes match the implemented report-only contract

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Final consistency, boundary inspection, and quickstart validation across all stories

- [X] T031 Review `specs/113-change-based-skipping/spec.md`, `specs/113-change-based-skipping/plan.md`, `specs/113-change-based-skipping/research.md`, `specs/113-change-based-skipping/data-model.md`, and both files under `specs/113-change-based-skipping/contracts/` against the final implementation; correct any contract drift in the implementation or artifacts
- [X] T032 Inspect the final diff and verify zero changes to product runtime, importer, frontend application, schema, migration, public API, deployment runtime files, required check names, rulesets, retry counts, backend integration shard counts, Playwright shard counts, or test inventory; record the inspection in `specs/113-change-based-skipping/evidence.md`
- [X] T033 Run the full validation sequence from `specs/113-change-based-skipping/quickstart.md`: `pnpm test:ci-scripts`, all structural validators, `pnpm build`, and all five documentation consistency checks; record results in `specs/113-change-based-skipping/evidence.md`
- [X] T034 Perform a final honest-boundary pass over `specs/113-change-based-skipping/evidence.md`, ensuring it separates local deterministic proof, branch bootstrap CI evidence, post-merge steady-state evidence that remains pending, and unmeasured runner-minute/wall-clock effects

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion - blocks all user stories
- **User Story 1 (Phase 3)**: Depends on Foundational baseline; blocks workflow integration because the classifier script must exist
- **User Story 2 (Phase 4)**: Depends on User Story 1 classifier availability
- **User Story 3 (Phase 5)**: Depends on the initial workflow integration from User Story 2 and hardens its fail-closed/base-branch behavior
- **User Story 4 (Phase 6)**: Depends on classifier artifacts from User Stories 1-3
- **User Story 5 (Phase 7)**: Depends on implementation behavior from User Stories 1-4 so docs accurately describe reality
- **Polish (Phase 8)**: Depends on all user stories

### User Story Dependencies

- **US1**: No dependency on other stories; foundational classifier contract
- **US2**: Requires US1 script; can validate report-only topology once classification exists
- **US3**: Requires initial US2 workflow wiring; hardens trust/failure boundaries
- **US4**: Requires US1-US3 artifact production; adds outcome evidence
- **US5**: Requires US1-US4 behavior; documents and validates the finished contract

### Within Each User Story

- Tests/validator expectations are written and shown red before implementation
- Pure scripts before workflow integration
- Workflow integration before final structural validation
- Documentation after behavior exists

### Parallel Opportunities

- T026, T027, and T028 touch different documentation files and are marked [P]
- Classifier tests (T005) and evidence-writer tests (T019) are independent files, but evidence implementation remains later because workflow artifact shape depends on US1-US3
- Baseline validation commands in T003 and T004 can be run in parallel locally if desired, but evidence recording must remain consistent

---

## Parallel Example: User Story 5

```bash
# Documentation tasks that can proceed together:
Task: "Update docs/branching-and-releasing.md"
Task: "Update docs/contributing.md"
Task: "Update .github/ci/README.md"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Setup + Foundational baseline
2. Complete User Story 1 classifier and bootstrap writer
3. **STOP and VALIDATE**: local canonical path and fail-closed fixtures pass
4. This delivers a usable deterministic classifier even before workflow evidence exists

### Incremental Delivery

1. Add US2 workflow prediction emission without enforcement
2. Add US3 base-branch/fail-closed hardening
3. Add US4 aggregate outcome evidence
4. Add US5 documentation/fidelity and final validation
5. Ship only after polish confirms no hidden enforcement or product/runtime scope drift

---

## Notes

- [P] tasks = different files, no dependencies
- Every test or validator task must capture red evidence before implementation where the task says red-first
- Do not edit `packages/**` source for this feature
- Do not implement enforcement, broader classes, workflow-level `paths`, aggregate skipped acceptance, or CodeQL gating
- Commit logical groups using the repository's Windows-safe temp-file commit-message rule when implementation reaches commit points

---

## Phase 9: Convergence

- [X] T035 Add structural validator checks in `scripts/ci/validate-ci-speed-config.mjs` that `scripts/ci/classify-change.mjs`, `scripts/ci/write-change-classification-bootstrap.mjs`, and `scripts/ci/write-change-skipping-evidence.mjs` exist and that the classifier source statically retains `--no-renames` diff construction per plan: validator and test design (partial)
- [X] T036 Require the complete schema-version-1 lane matrix in `scripts/ci/write-change-skipping-evidence.mjs` classification input validation so incomplete artifacts are explicitly invalid per data-model/report-only-evidence contract (partial)


## Phase 10: Review

- [X] T037 [code-review: spec + standards] Make `scripts/ci/write-change-classification-bootstrap.mjs` fully self-contained so the constant bootstrap artifact does not import or depend on the pull request's `scripts/ci/classify-change.mjs`; preserve the existing artifact schema, lane matrix, identity fields, summary behavior, and CLI contract
- [X] T038 [code-review: spec + standards] Treat extracted base-classifier execution failure the same as extraction failure in `.github/workflows/ci.yml`: overwrite any partial output with constant full/`base-classifier-unavailable` bootstrap evidence instead of failing `ci-config`, and extend structural validation for that fallback path
- [X] T039 [code-review: spec] Resolve the evidence-writer trust finding by explicitly documenting the evidence-writer trust boundary in the spec/plan/contracts and operator evidence: the base-branch execution requirement applies to the classifier because the classifier cannot judge itself, while the aggregate evidence writer runs in the already pull-request-controlled workflow context and is not represented as tamper-proof evidence against workflow modification
- [X] T040 [code-review: spec] Add the symmetric `on.push.paths` prohibition for `ci.yml` to `scripts/ci/validate-ci-speed-config.mjs` alongside the existing `pull_request.paths` guard
- [X] T041 [code-review: standards] Rename `aggregateForDocument` in `scripts/ci/classify-change.mjs` to a name that accurately describes resolving the overall classification, and update call sites/tests without changing behavior

## Phase 11: Review Round 2

- [X] T042 [code-review: spec] Pass pull-request number, base/head refs, and base/head SHAs into both aggregate evidence-writing steps in `.github/workflows/ci.yml` so missing or invalid classification artifacts still produce evidence correlated to the required pull-request/revision identity; extend structural validation for this wiring
- [X] T043 [code-review: spec + standards] Strengthen `validateClassificationShape` in `scripts/ci/write-change-skipping-evidence.mjs` so schema-version-1 classification input validates typed identity fields (`event_name`, workflow/run/repository strings, nullable pull-request number, nullable refs, nullable 40-hex SHAs, ISO `generated_at`) and rejects `partial` as a granular lane decision because `partial` exists only at job-rollup level; add red-first invalid-input tests
- [X] T044 [code-review: spec] Change classification artifact upload in `.github/workflows/ci.yml` from non-cancellation-only to `if: always()` so cancellation after classification does not silently omit durable report-only evidence, and extend structural validation for that ordering/condition

## Phase 12: Review Round 3

- [X] T045 [code-review: spec + standards] Correct classifier provenance honesty: pull-request classification created without an explicit trusted source must default `classifier_source` to `local` rather than `base-branch`; add `local` to the schema/contract/evidence-input enums, cover the default with red-first tests, and preserve explicit `base-branch` labeling only when the workflow or caller sets it
- [X] T046 [code-review: spec] In `.github/workflows/ci.yml`, extract `scripts/ci/write-change-classification-bootstrap.mjs` from `origin/<base-ref>` when available and use that base-branch copy for bootstrap fallback; retain the checkout copy only for the documented first-implementation/transitional case, update contracts/docs/evidence to state that boundary precisely, and extend structural validation red-first
- [X] T047 [code-review: standards] Correct evidence-model documentation drift: remove the never-emitted `not-collected` value from the `outcome_source` enum in `specs/113-change-based-skipping/data-model.md` and clarify in `specs/113-change-based-skipping/research.md` that external rows use `external-required-check` as their source while their comparison depends on the predicted decision/actual availability matrix

## Phase 13: Review Round 4

- [X] T048 [code-review: spec] Enforce the contract's "no usable classification output" fallback in `.github/workflows/ci.yml`: after the extracted base classifier exits zero, verify the output is non-empty AND parseable JSON before accepting it; malformed output must trigger the same constant full/`base-classifier-unavailable` bootstrap evidence as a nonzero exit. Extend structural validation red-first
- [X] T049 [code-review: spec] Close the validator oracle gap in `scripts/ci/validate-ci-speed-config.mjs`: add a check that the non-pull-request event path directly invokes `node scripts/ci/classify-change.mjs` in `.github/workflows/ci.yml`, so deleting that else-branch cannot pass validation while FR-009 behavior silently disappears; demonstrate the check goes red against a workflow copy missing the invocation

## Phase 14: Review Round 5

- [X] T050 [code-review: standards] Remove the redundant double argv parse in `scripts/ci/classify-change.mjs` by extracting a shared args-based internal used by both `classifyChange` and `runClassificationCli`, and collapse the two identical `envValue ?? "local"` branches in `scripts/ci/write-change-skipping-evidence.mjs`; behavior-preserving refactor — existing suites must stay green without modification
