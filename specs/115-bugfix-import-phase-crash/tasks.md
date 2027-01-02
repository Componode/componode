# Tasks: Import-Run Phase Telemetry Terminal Race

**Input**: Design documents from `/specs/115-bugfix-import-phase-crash/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/import-phase-telemetry.md

**Tests**: Required by the bugfix spec and constitution. Write the focused regression tests first and confirm the forced race fails before implementation.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm the isolated branch/worktree and dependency baseline

- [X] T001 Create the bugfix branch `bugfix/115-import-phase-crash` from `origin/main` in the isolated worktree `D:\Repositories\componode-phase-crash`
- [X] T002 Install workspace dependencies with `pnpm install` at the repository root so the focused backend integration test can run

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Confirm the exact production seam and existing reference behavior before test implementation

- [X] T003 Re-read `packages/backend/src/services/import-run-service.ts` around `reportPhase` and `worker` terminal bookkeeping and confirm no schema/migration change is needed
- [X] T004 Re-read `packages/backend/src/services/remote-run-service.ts` around `onPhase` and record the exact warning semantics to mirror: `phase write raced run finalization — discarded`

**Checkpoint**: The race seam and intended semantics are confirmed; regression tests can now be written

---

## Phase 3: User Story 1 - Backend survives terminal phase telemetry races (Priority: P1) — MVP

**Goal**: Fire-and-forget phase telemetry cannot crash the backend when terminal bookkeeping wins the race

**Independent Test**: `pnpm --filter @componode/backend test:integration -- test/integration/import-run-phase-race.test.ts` passes the forced-race scenario with no captured `unhandledRejection`

### Tests for User Story 1

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T005 [US1] Create `packages/backend/test/integration/import-run-phase-race.test.ts` with the existing testcontainers/Fastify setup, a mock GitHub importer that calls `context.reportPhase("Late progress")` without awaiting it and immediately throws, and a pg-client query delayer that delays only `update "import_runs" set "currentPhase" = ...` before it reaches PostgreSQL
- [X] T006 [US1] In `packages/backend/test/integration/import-run-phase-race.test.ts`, capture process `unhandledRejection` during the forced race, wait for terminal `FAILED`, release the held phase write, wait for it to complete, and assert no unhandled rejection occurred
- [X] T007 [US1] Run `pnpm --filter @componode/backend test:integration -- test/integration/import-run-phase-race.test.ts` and confirm the new race test fails before the production fix through the ADR-100 terminal-state rejection mechanism

### Implementation for User Story 1

- [X] T008 [US1] Modify `reportPhase` in `packages/backend/src/services/import-run-service.ts` so `updateRun(runId, { currentPhase: name })` is wrapped in `try/catch`; on rejection log warning `phase write raced run finalization — discarded` with structured run/error context and resolve instead of throwing
- [X] T009 [US1] Run the focused test again and confirm the forced-race scenario passes with no unhandled rejection or process crash

**Checkpoint**: User Story 1 is complete when the backend survives the exact terminal phase race

---

## Phase 4: User Story 2 - Terminal immutability remains intact (Priority: P1)

**Goal**: Late telemetry never overwrites terminal run bookkeeping and ADR-100 remains the final guard

**Independent Test**: The forced-race regression test asserts terminal row integrity after the delayed write has had time to execute

### Tests for User Story 2

> **NOTE: These assertions extend the red-first test written in Phase 3 before implementation**

- [X] T010 [US2] Extend `packages/backend/test/integration/import-run-phase-race.test.ts` to assert the forced-race failed and completed terminal rows keep terminal `status`, terminal `currentPhase`, original error fields or their successful nulls, and unchanged `completedAt`
- [X] T011 [US2] Extend `packages/backend/test/integration/import-run-phase-race.test.ts` with an active-phase test proving a phase written while the run is `RUNNING` remains visible before the importer is released to finish
- [X] T012 [US2] Verify no migration file changes exist under `packages/backend/src/db/migrations/` and no trigger exception for `currentPhase` is introduced

**Checkpoint**: User Story 2 is complete when terminal bookkeeping is authoritative and active-run telemetry still works

---

## Phase 5: User Story 3 - CI no longer collapses into unrelated 502 failures (Priority: P2)

**Goal**: Validate the reliability fix at the application and workload boundary without adding browser-only coverage for a backend-internal race

**Independent Test**: Backend package verification passes, and applicable existing e2e/importer validation does not show the linked backend-crash/Caddy-502 cascade

- [X] T013 [US3] Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build` in `packages/backend` and resolve any failures caused by this change
- [X] T014 [US3] Run the documentation checks from `specs/115-bugfix-import-phase-crash/quickstart.md`: `docs:api:check`, `docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`, and `docs:oracle:check`
- [X] T015 [US3] If the local Docker/e2e environment is available, run a targeted existing importer smoke validation from `playwright/` (for example `pnpm e2e -- --grep "importers"`) or document why full workload validation is deferred to CI

**Checkpoint**: User Story 3 is complete when verification covers the backend and the applicable existing workload surface

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Ship-ready documentation, roadmap, and review cleanup

- [X] T016 Audit the final diff for documentation impact per `AGENTS.md`; update docs only if the backend behavior change creates user-facing documentation drift
- [X] T017 Update `docs/roadmap.md` to move `115-bugfix-import-phase-crash` into the correct lifecycle section while preserving every numbered spec entry
- [X] T018 Flip `specs/115-bugfix-import-phase-crash/spec.md` `Status` from `Draft` to `Shipped` only in the final ship commit after implementation and review are complete
- [ ] T019 Run the documentation impact gate again after the latest branch update/conflict resolution, then commit with a message written to a temporary file and open the PR with `gh pr create --body-file`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies
- **Foundational (Phase 2)**: Depends on Phase 1 and blocks story work
- **User Stories (Phases 3-5)**: Sequential in practice because the same focused test file and production seam are shared
- **Polish (Phase 6)**: Depends on all user stories and review loops

### User Story Dependencies

- **User Story 1 (P1)**: MVP; no dependency on other stories
- **User Story 2 (P1)**: Extends the same forced-race regression and depends on the US1 test harness, but its assertions are independently reviewable
- **User Story 3 (P2)**: Depends on US1/US2 implementation being complete

### Within Each User Story

- Tests/assertions are written before implementation
- Production change is limited to `packages/backend/src/services/import-run-service.ts`
- Focused test passes before broader verification

### Parallel Opportunities

- T003 and T004 can be read/confirmed in parallel
- T013 and T014 can run in parallel after implementation, subject to machine resources

---

## Parallel Example: User Story 1

```bash
# Read-only confirmations can be parallel:
Task: "Inspect local reportPhase in packages/backend/src/services/import-run-service.ts"
Task: "Inspect remote phase handling in packages/backend/src/services/remote-run-service.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Confirm the seam and remote reference behavior
2. Write the forced-race regression test and watch it fail
3. Apply the warn-and-discard containment in local `reportPhase`
4. Prove no unhandled rejection/process crash remains

### Incremental Delivery

1. Add terminal-row integrity assertions
2. Prove active-run telemetry still appears
3. Run backend and documentation verification
4. Use existing importer e2e coverage/CI for workload-level validation
