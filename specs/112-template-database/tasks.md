# Tasks: Template Database for Backend Integration Tests

**Input**: Design documents from `/specs/112-template-database/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Included. Test-first is required by the constitution and FR-018. Focused helper integration tests must be written and shown red before template implementation.

**Organization**: Tasks are grouped by user story where practical. The focused helper test suite is foundational because it defines the shared correctness contract used by several stories.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1-US5)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish evidence files and objective inventories before changing test infrastructure

- [x] T001 Create `specs/112-template-database/evidence.md` with sections for baseline evidence, red-first test evidence, implementation evidence, after-change measurements, validation evidence, boundary review, and unmeasured caveats
- [x] T002 [P] Inventory `startTestDb()` usage, direct `PostgreSqlContainer` usage, and migration-focused suites under `packages/backend/test/`; record counts and the no-adoption-edit baseline in `specs/112-template-database/evidence.md`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Red-first behavioral coverage and behavior-preserving prerequisites that MUST complete before template implementation

**⚠️ CRITICAL**: No template implementation work can begin until this phase is complete

- [x] T003 Write the comprehensive focused integration suite in `packages/backend/test/integration/testcontainers-template.test.ts` covering: stable zero-argument helper shape; two calls sharing one server endpoint but receiving distinct databases; isolation of rows and schema mutations; concurrent calls without name collisions; template metadata in `pg_database` (`datistemplate=true`, `datallowconn=false`); tests never receiving the template database; migration rewind isolation; cleanup dropping the clone while the shared server remains usable; and `container.getConnectionUri()` remaining consumable
- [x] T004 Run `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/testcontainers-template.test.ts`, confirm it fails against the current implementation for the expected template/shared-server reasons, and record the red-first output summary in `specs/112-template-database/evidence.md`
- [x] T005 Extract the existing ordered migration-file execution logic from `packages/backend/test/helpers/testcontainers.ts` into `packages/backend/test/helpers/migrations.ts` without changing migration ordering, file filtering, or helper behavior
- [x] T006 Run `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/health.test.ts` after T005 to prove the extraction is behavior-preserving, and record the result in `specs/112-template-database/evidence.md`
- [x] T007 Create `packages/backend/test/helpers/testcontainers-template-context.ts` defining the serializable shared-template context type, provide/inject keys, template database name `componode_migrated_template`, image identity `postgres:16.11-alpine`, controlled identifier-quoting/clone-name helpers, and Vitest `ProvidedContext` type augmentation where practical

**Checkpoint**: Foundation ready — red-first coverage exists, migration logic is safely reusable, and shared context constants/types are centralized

---

## Phase 3: User Story 1 - Database setup cost is measured before optimization (Priority: P1) 🎯 MVP

**Goal**: Preserve repeatable baseline measurement evidence before optimizing the helper

**Independent Test**: Inspect baseline evidence and rerun the profiler in legacy mode; measurements distinguish container startup, migration execution, setup, and cleanup over at least 3 samples

### Implementation for User Story 1

- [x] T008 [US1] Implement `packages/backend/scripts/profile-test-db.ts` with `--samples <n>` and `--mode legacy|current` support: legacy mode faithfully reproduces the pre-feature container-plus-migrations algorithm with separated phases; current mode exercises public `startTestDb()`/`cleanup()` without editing test files; output is machine-readable JSON lines and secrets are never printed
- [x] T009 [US1] Run `pnpm --filter @componode/backend exec tsx scripts/profile-test-db.ts --mode legacy --samples 3` before template implementation and record the resulting container, migration, setup, cleanup, median, environment, and migration-count evidence in `specs/112-template-database/evidence.md`
- [x] T010 [US1] Compare T009 with the ad hoc pre-change measurements already recorded in `specs/112-template-database/research.md`, explicitly state whether container startup plus migrations is the dominant fixed cost, and record any variance or measurement limitation in `specs/112-template-database/evidence.md`

**Checkpoint**: User Story 1 complete — baseline cost is measured and repeatable before template implementation begins

---

## Phase 4: User Story 2 - Test files gain template speed without adoption churn (Priority: P1)

**Goal**: Implement transparent template-backed helper behavior while preserving the existing helper interface and call sites

**Independent Test**: Focused interface/concurrency assertions pass without editing existing test files; representative existing tests still consume `testDb.container.getConnectionUri()`

### Implementation for User Story 2

- [x] T011 [US2] Implement `packages/backend/test/helpers/testcontainers-global-setup.ts` so Vitest global setup starts `postgres:16.11-alpine`, migrates the scratch database once through `packages/backend/test/helpers/migrations.ts`, closes the migration connection, creates `componode_migrated_template` with `ALLOW_CONNECTIONS false IS_TEMPLATE true`, provides only serializable context values through `project.provide`, stops the container during teardown, and best-effort stops partial setup on failure
- [x] T012 [P] [US2] Wire `test/helpers/testcontainers-global-setup.ts` into `packages/backend/vitest.config.ts`
- [x] T013 [P] [US2] Wire `test/helpers/testcontainers-global-setup.ts` into `packages/backend/vitest.integration.config.ts`
- [x] T014 [P] [US2] Wire `test/helpers/testcontainers-global-setup.ts` into `packages/backend/vitest.unit.config.ts`
- [x] T015 [US2] Implement the shared-template path in `packages/backend/test/helpers/testcontainers.ts`: read provided context through Vitest `inject` when available; generate unique bounded clone names; create each clone with `CREATE DATABASE <clone> WITH TEMPLATE componode_migrated_template OWNER <test-user>` using controlled identifier quoting; connect `db` to the clone; return the stable `TestDb` shape with a shared-container facade whose `getConnectionUri()` returns the clone URI; preserve the legacy per-call fallback when no provided context exists
- [x] T016 [US2] Implement idempotent shared-mode `cleanup()` in `packages/backend/test/helpers/testcontainers.ts`: destroy the clone Kysely pool, close app-level connections and stop the scheduler as the existing helper does, drop the clone `WITH (FORCE)`, and never stop the shared container; preserve legacy cleanup semantics in fallback mode
- [x] T017 [US2] Run `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/testcontainers-template.test.ts` and iterate until the interface, shared-endpoint, distinct-database, concurrency, template-metadata, isolation, rewind-isolation, and cleanup assertions pass; record the green output summary in `specs/112-template-database/evidence.md`
- [x] T018 [US2] Run `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/auth.test.ts test/integration/components.test.ts test/integration/import-reconciliation.test.ts` without editing those files and record pass/fail evidence in `specs/112-template-database/evidence.md`

**Checkpoint**: User Story 2 complete — existing tests adopt the faster path transparently and focused helper coverage is green

---

## Phase 5: User Story 3 - Template creation and cleanup are safe (Priority: P1)

**Goal**: Harden and verify the shared container/template lifecycle against concurrency, mutation, failure, and cleanup hazards

**Independent Test**: Lifecycle assertions and repeated helper runs prove template immutability, clone isolation, unique naming, cleanup, and process exit without hangs

### Implementation for User Story 3

- [x] T019 [US3] Review `packages/backend/test/helpers/testcontainers-global-setup.ts` and `packages/backend/test/helpers/testcontainers.ts` for the exact lifecycle invariants in `specs/112-template-database/contracts/test-db-helper.md`: no template URI exposure, no open template connections, best-effort partial-setup cleanup, no silent fallback after template-context creation failure, controlled identifiers below 63 bytes, and no secret logging; correct any gaps in those files
- [x] T020 [US3] Exercise overlapping helper creation and cleanup by running the focused suite repeatedly with `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/testcontainers-template.test.ts --repeats 3`; record stability evidence or defects in `specs/112-template-database/evidence.md`
- [x] T021 [US3] Verify migration-state mutation isolation by running `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/hub-targets-kind-migration.test.ts test/integration/hub-targets-rename-migration.test.ts test/integration/openshift-provider-migration.test.ts` and recording results in `specs/112-template-database/evidence.md`
- [x] T022 [US3] Verify ordinary process cleanup by running `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/testcontainers-template.test.ts` with a shell timeout/wall-clock observation; confirm the process exits without hanging on pools or containers and record the observation in `specs/112-template-database/evidence.md`

**Checkpoint**: User Story 3 complete — template cloning and cleanup are safe enough for required validation

---

## Phase 6: User Story 4 - Migration-focused tests keep the database states they need (Priority: P1)

**Goal**: Preserve final-schema, rollback/re-application, and historical partial-migration coverage

**Independent Test**: Representative migration suites pass, including the suite that intentionally bypasses the helper to construct pre-030 schema state

### Implementation for User Story 4

- [x] T023 [US4] Run `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/migrations.test.ts test/integration/metadata-migration.test.ts test/integration/bom-suggestions-migration.test.ts test/integration/edge-provenance-migration.test.ts test/integration/observed-topology-migration.test.ts` and record results in `specs/112-template-database/evidence.md`
- [x] T024 [US4] Run `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/component-group-membership.test.ts test/integration/purl-identity.test.ts` to prove the direct-container migration 030 and migration 034 historical-backfill paths still work, and record results in `specs/112-template-database/evidence.md`
- [x] T025 [US4] Inspect the final diff for migration-focused test files and `packages/backend/src/db/migrations/`; confirm no migration assertion was deleted or weakened, no application migration changed, and existing test-file edits are limited to the intentionally added `packages/backend/test/integration/testcontainers-template.test.ts`; record the review in `specs/112-template-database/evidence.md`

**Checkpoint**: User Story 4 complete — migration coverage remains as strong as before

---

## Phase 7: User Story 5 - Results are measured honestly within the existing validation contract (Priority: P2)

**Goal**: Produce after-change evidence without overclaiming CI outcomes or changing validation topology

**Independent Test**: Evidence compares before/after categories, separates local from CI observations, and confirms coverage/shard/retry/required-check invariants

### Implementation for User Story 5

- [x] T026 [US5] Run `pnpm --filter @componode/backend exec tsx scripts/profile-test-db.ts --mode current --samples 3` after implementation; record setup/cleanup samples, medians, environment, and the separately reported one-time initialization caveat in `specs/112-template-database/evidence.md`
- [x] T027 [US5] Compare before/after measurements in `specs/112-template-database/evidence.md`, compute the median repeated-setup reduction, state whether SC-004's at-least-50% target is met locally, and explicitly mark CI latency/pass-rate effects not observable before merge as unmeasured
- [x] T028 [US5] Inspect `.github/ci/backend-integration-shards.json`, `.github/workflows/ci.yml`, `scripts/ci/validate-ci-speed-config.mjs`, and the final diff; confirm shard count remains 6–8, full integration inventory coverage is unchanged, required check names/rulesets are untouched, retry counts did not increase, and no change-based skipping was introduced; record the invariant review in `specs/112-template-database/evidence.md`

**Checkpoint**: User Story 5 complete — measured results and validation-contract boundaries are documented honestly

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, full regression validation, and ship readiness across all stories

- [x] T029 [P] Update `docs/contributing.md` with a concise backend test-database note explaining disposable template clones, unchanged helper usage, and the separate direct-container path for historical migration-state tests
- [x] T030 [P] Update `docs/branching-and-releasing.md` with a concise CI operator note that backend integration lanes use per-run template clones, timing remains report-only rather than a correctness gate, and shard count/required checks are unchanged
- [x] T031 Reconcile `specs/112-template-database/quickstart.md` with the final profiler CLI and exact validation commands implemented in `packages/backend/scripts/profile-test-db.ts`
- [x] T032 Run `pnpm --filter @componode/backend test:integration` and record the full-inventory result plus wall-clock observation in `specs/112-template-database/evidence.md`; investigate and fix any failure at its cause
- [x] T033 Run `pnpm --filter @componode/backend test:unit` and record the result in `specs/112-template-database/evidence.md`; investigate and fix any failure at its cause
- [x] T034 Run `node scripts/ci/validate-ci-speed-config.mjs` and record the exact backend test inventory/shard topology result in `specs/112-template-database/evidence.md`
- [x] T035 Execute the applicable validation runbook in `specs/112-template-database/quickstart.md`, correcting the runbook or implementation where discrepancies are found and recording completion in `specs/112-template-database/evidence.md`
- [x] T036 Review `git diff --name-only main...HEAD` and confirm zero changes to product runtime APIs, importer behavior, frontend workflows, application schema, database migrations, required check names/rulesets, release workflows, and the untracked `.devin/sec-review_OLD/` files; record the boundary review in `specs/112-template-database/evidence.md`
- [x] T037 Perform the documentation impact gate for the final diff: determine whether OpenAPI, importer docs, generated schema/API docs, sidebar entries, or enumerable docs facts changed; apply required updates in this branch and record the outcome in `specs/112-template-database/evidence.md`
- [x] T038 Update `docs/roadmap.md` only after implementation validation: mark the template-database CI initiative item shipped with a concise entry in the shipped/spec-history style used by the file and keep change-based skipping as the next remaining CI initiative item

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all template implementation
- **User Story 1 (Phase 3)**: Depends on Foundational red-first tests/refactor and must finish before template implementation because it preserves the baseline
- **User Story 2 (Phase 4)**: Depends on User Story 1 baseline and implements the main template path
- **User Story 3 (Phase 5)**: Depends on User Story 2 implementation and hardens/verifies lifecycle safety
- **User Story 4 (Phase 6)**: Depends on User Story 2 implementation; migration regression validation can run after focused helper tests are green
- **User Story 5 (Phase 7)**: Depends on implementation and migration validation evidence
- **Polish (Phase 8)**: Depends on all user stories

### User Story Dependencies

- **US1**: Independent measurement slice, but must complete before implementation evidence can be compared honestly
- **US2**: Depends on US1 baseline; implements the central helper behavior needed by US3/US4 validation
- **US3**: Depends on US2; hardens the lifecycle introduced there
- **US4**: Depends on US2; validates compatibility rather than adding a separate implementation path
- **US5**: Depends on US2-US4 because it measures final behavior

### Within Each User Story

- Foundational focused tests MUST be written and FAIL before implementation
- Migration extraction must remain behavior-preserving before it is reused
- Global setup must exist before shared-mode helper behavior can pass tests
- Focused helper tests must pass before broad migration/integration regression validation
- Measurement and documentation happen after implementation evidence exists

### Parallel Opportunities

- T002 can run in parallel with T001
- T012, T013, and T014 can run in parallel once T011 exists
- T029 and T030 can run in parallel
- Migration regression batches in T021, T023, and T024 can run in parallel on separate worker capacity, but local Docker contention may make sequential execution more reliable

---

## Parallel Example: User Story 2

```bash
# After global setup exists, wire the three independent Vitest configs together:
Task: "Wire test/helpers/testcontainers-global-setup.ts into packages/backend/vitest.config.ts"
Task: "Wire test/helpers/testcontainers-global-setup.ts into packages/backend/vitest.integration.config.ts"
Task: "Wire test/helpers/testcontainers-global-setup.ts into packages/backend/vitest.unit.config.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational red-first tests and safe migration extraction
3. Complete Phase 3: User Story 1 baseline profiler/evidence
4. **STOP and VALIDATE**: baseline is repeatable and the dominant cost is explicit

### Incremental Delivery

1. Add User Story 2 → transparent template-backed helper works in focused and representative tests
2. Add User Story 3 → lifecycle safety is hardened and repeatedly verified
3. Add User Story 4 → migration-focused regression coverage passes
4. Add User Story 5 → after-change measurements and validation invariants are documented
5. Finish Polish → full integration/package validation, docs, boundary review, and ship-ready evidence

### Single-Agent Strategy

This run is executed by one agent, so tasks proceed sequentially in task-ID order except where independent file edits are trivially batchable. Docker-backed validation is sequential by default to avoid local resource contention.

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Existing test files must not be edited solely to adopt the helper; the intentionally new focused helper test file is the expected exception
- Verify tests fail before implementing
- Commit after logical groups, not necessarily after every individual timing measurement
- Stop at checkpoints to validate story independently
- Do not implement change-based skipping, reduce shard count below six, add retries, alter required check names/rulesets, or modify product runtime behavior in this feature

---

## Phase 9: Review

- [x] T039 Extract the repeated maintenance-client connect/query/close shape used by clone creation and clone drop in `packages/backend/test/helpers/testcontainers.ts` per code-review: standards
- [x] T040 Extract the duplicated median-metric calculation in `packages/backend/scripts/profile-test-db.ts` per code-review: standards
- [x] T041 Extract the duplicated idempotent-cleanup memoization shape shared by the shared-template and legacy fallback cleanup paths in `packages/backend/test/helpers/testcontainers.ts` per code-review: standards
- [x] T042 Extend `scripts/ci/validate-ci-speed-config.mjs` so the direct-container migration suites' PostgreSQL image pins are checked for consistency with centralized `TEST_DB_IMAGE` without editing those existing test files per code-review: standards
- [x] T043 Reuse the shared context type in `packages/backend/test/integration/testcontainers-template.test.ts` while preserving the test's independent URI construction oracle per code-review: standards
