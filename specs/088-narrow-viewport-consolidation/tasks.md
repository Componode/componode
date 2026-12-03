# Tasks: CI Speed Narrow Viewport Consolidation

**Input**: Design documents from `/specs/088-narrow-viewport-consolidation/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/playwright-viewport-gate.md, quickstart.md

**Tests**: Included. The test-first oracle is a static CI validator that must fail before topology implementation; behavioral validation uses the Playwright workload itself because this feature changes test infrastructure, not application behavior.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3, US4)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the baseline and failing validation oracle before topology edits

- [X] T001 Verify the pre-change Playwright inventory with `cd playwright && pnpm exec playwright test --list` and reconcile the counts with `specs/088-narrow-viewport-consolidation/research.md`
- [X] T002 Create the static viewport topology validator in `scripts/ci/validate-playwright-viewport-config.mjs` with checks for project removal, smoke preservation, responsive markers, stale narrow-conditioned logic, unchanged serial/retry settings, and no sharding
- [X] T003 Run `node scripts/ci/validate-playwright-viewport-config.mjs` before topology edits and capture the expected failure output for the PR notes while leaving `scripts/ci/validate-playwright-viewport-config.mjs` as the oracle
- [X] T004 Add the validator invocation to the existing static validation job in `.github/workflows/ci.yml` without changing job names, action pins, permissions, or the `e2e` job

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Ratify the viewport-boundary precision required before responsive test implementation

**⚠️ CRITICAL**: No User Story 2 drawer implementation can begin until this phase is complete

- [X] T005 Append Amendment 1 for sub-`md` drawer viewport precision to `researches/adrs/ADR-135-ci-speed-topology-and-test-parallelization.md`, stating that overflow coverage uses 768px while drawer activation follows ADR-108 below 768px (currently tested at 767px)
- [X] T006 Update the ADR-135 entry in `researches/architecture-decisions.md` so the index reflects the amendment without changing any other decision ordering or numbering

**Checkpoint**: ADR precision ratified — user story implementation can now begin

---

## Phase 3: User Story 1 - Broad narrow duplication is eliminated (Priority: P1) 🎯 MVP

**Goal**: Remove the broad `chromium-narrow` project so ordinary browser journeys execute once in the desktop project while the stable `e2e` gate remains intact

**Independent Test**: `cd playwright && pnpm exec playwright test --list` shows no `[chromium-narrow]` rows, while `[chromium-desktop]`, `[firefox-smoke]`, and `[webkit-smoke]` rows remain

### Implementation for User Story 1

- [X] T007 [US1] Remove the `chromium-narrow` project block, including its viewport and `testIgnore`, from `playwright/playwright.config.ts`
- [X] T008 [US1] Preserve `workers: 1`, `fullyParallel: false`, `retries: 1`, `chromium-desktop`, `firefox-smoke`, and `webkit-smoke` semantics in `playwright/playwright.config.ts`
- [X] T009 [US1] Verify `.github/workflows/ci.yml` still has exactly one unsharded `e2e` job and no narrow-project-specific workflow branch or command
- [X] T010 [US1] Run `cd playwright && pnpm exec playwright test --list` and record that `playwright/playwright.config.ts` produces zero narrow rows with desktop and smoke rows still present

**Checkpoint**: User Story 1 is structurally complete; remaining validator failures should concern responsive coverage or stale narrow-conditioned logic only

---

## Phase 4: User Story 2 - Supported narrow behavior remains explicitly covered (Priority: P1)

**Goal**: Preserve deliberate narrow-boundary coverage through explicit viewport-resizing tests inside `chromium-desktop`

**Independent Test**: The desktop project list/report contains a targeted navigation-drawer test at the sub-`md` activation width and horizontal-overflow assertions that explicitly exercise the narrow boundary

### Implementation for User Story 2

- [X] T011 [US2] Add a targeted shell/navigation-drawer journey in `playwright/tests/journeys/app-shell.spec.ts` that logs in, sets the viewport to 767×900, opens the drawer through the accessible `Toggle Sidebar` control, uses a primary navigation link such as `Components`, verifies navigation, and proves the drawer closes or no longer blocks content
- [X] T012 [US2] Update `playwright/tests/journeys/product-map.spec.ts` so the existing horizontal-overflow test explicitly measures at the desktop viewport and then resizes to 768px for the narrow overflow assertion in `chromium-desktop`
- [X] T013 [US2] Update `playwright/tests/journeys/component-relationships.spec.ts` comments/test structure only as needed so its existing explicit 768px overflow check is clearly intentional desktop-project responsive coverage rather than legacy narrow-project duplication
- [X] T014 [US2] Run the targeted workload validation `cd playwright && pnpm e2e -- --grep "navigation drawer|horizontal overflow"` and then `pnpm e2e:down`, fixing only test-structure defects; file application defects as issues instead of patching `packages/**` per AGENTS.md

**Checkpoint**: User Story 2 responsive coverage passes in the real workload and is identifiable in desktop-project reporting

---

## Phase 5: User Story 3 - Project-specific test workarounds are safely unwound (Priority: P2)

**Goal**: Remove narrow-conditioned fixture/slug/suppression selection while preserving importer-edge behavior coverage

**Independent Test**: No active Playwright test file branches on `chromium-narrow`; declared-edge suppression, provenance, reconciliation, and retirement scenarios still pass once in the desktop project

### Implementation for User Story 3

- [X] T015 [P] [US3] Simplify `playwright/tests/journeys/bom-importer-edges.spec.ts` so viewer/flag/editor scenarios use the fixed `LIB_SLUG` path, retain validation that both imported libraries exist as graph breadth, and rewrite comments that described narrow-project-specific suppression allocation
- [X] T016 [P] [US3] Simplify `playwright/tests/journeys/sbom-file-edges.spec.ts` so the editor suppression scenario uses the fixed `LODASH_SLUG` path, retain surviving-edge assertions, and rewrite comments that described narrow-project-specific suppression allocation
- [X] T017 [P] [US3] Simplify `playwright/tests/importers/docker-declared-edges.spec.ts` so it uses one fixed hide slug/name for the single Chromium project and updates comments about durable suppression collisions
- [X] T018 [P] [US3] Simplify `playwright/tests/importers/kubernetes-declared-edges.spec.ts` so it uses one fixed hide slug/name for the single Chromium project and updates comments about durable suppression collisions
- [X] T019 [US3] Update `playwright/mocks/docker-engine/server.ts` and `playwright/mocks/github/server.ts` comments only as needed so retained spare packages/edges are described as generic graph breadth rather than narrow-project scaffolding; do not remove fixture breadth unless a test proves it is unused
- [X] T020 [US3] Scan `playwright/tests`, `playwright/mocks`, and `playwright/playwright.config.ts` for `chromium-narrow` and narrow-project scaffolding references, then remove or rewrite stale references without weakening fixture coverage

**Checkpoint**: User Story 3 is complete when narrow-conditioned active logic is gone and the static validator no longer reports fixture workaround findings

---

## Phase 6: User Story 4 - Contributors can understand the new coverage contract (Priority: P2)

**Goal**: Document the consolidated browser-project and responsive-test authoring contract

**Independent Test**: Canonical Playwright and CI documentation accurately describe the remaining projects, explicit responsive coverage rule, and stable `e2e` gate

### Implementation for User Story 4

- [X] T021 [P] [US4] Update `playwright/tests/README.md` with the remaining project inventory and the rule that narrow/responsive behavior belongs in explicit viewport-resizing desktop tests rather than a broad narrow project
- [X] T022 [P] [US4] Update `playwright/coverage-matrix.md` with responsive-coverage governance for the shell/navigation drawer and horizontal-overflow surfaces
- [X] T023 [P] [US4] Update `docs/branching-and-releasing.md` so the CI gate topology accurately describes the consolidated single-stack e2e project set without introducing slice-4 sharding language
- [X] T024 [US4] Review `docs/ux.md` and update it only if current text implies broad mobile/tablet support or conflicts with the explicit narrow-test contract; otherwise leave it unchanged as the canonical UX scope statement

**Checkpoint**: User Story 4 documentation matches the implemented topology and points future contributors at explicit responsive tests

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Validate the whole feature, update shipping metadata, and preserve repository guardrails

- [X] T025 Run `node scripts/ci/validate-playwright-viewport-config.mjs` and `node scripts/ci/validate-ci-speed-config.mjs` from the repository root and fix all reported topology violations
- [X] T026 Run `cd playwright && pnpm exec playwright test --list` and verify zero `[chromium-narrow]` rows, unchanged smoke rows, and the new navigation-drawer row in `[chromium-desktop]`
- [X] T027 Run the complete workload with `cd playwright && pnpm e2e` (use `pnpm e2e:debug` only for diagnosis and `pnpm e2e:down` for cleanup) and confirm the consolidated suite passes without narrow duplication
- [X] T028 Run repository verification appropriate to changed files, at minimum `pnpm build`; if `packages/**` changes unexpectedly, run owning package lint/typecheck/test/build or revert the unintended package change
- [X] T029 Update `docs/roadmap.md` to mark `088-narrow-viewport-consolidation` shipped while preserving any still-unshipped CI-speed slices (including Docker build cache if it has not merged to `main`) and naming Playwright desktop sharding/smoke fan-out as the next CI-speed slice
- [X] T030 Flip `specs/088-narrow-viewport-consolidation/spec.md` status from `Draft` to `Shipped` only in the final ship commit after all validation and review loops pass

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — creates the failing oracle first
- **Foundational (Phase 2)**: Depends on Setup and blocks User Story 2 drawer implementation because it ratifies width precision
- **User Stories (Phases 3-6)**: US1 and the ADR precision enable the remaining stories; US2/US3/US4 touch different files but share the validator as a final oracle
- **Polish (Phase 7)**: Depends on all user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: Can start after Setup; no dependency on other stories
- **User Story 2 (P1)**: Depends on T005/T006 for width precision and is independently testable through responsive tests
- **User Story 3 (P2)**: Depends on US1 conceptually because single-project execution is what makes narrow-conditioned workarounds obsolete
- **User Story 4 (P2)**: Can be drafted in parallel with US2/US3 but must reflect their final behavior

### Within Each User Story

- Validator/test-oracle work precedes topology implementation
- Test-structure changes precede workload validation
- Documentation follows final behavior
- Story-level validation completes before final polish

### Parallel Opportunities

- T015, T016, T017, and T018 can proceed in parallel because they edit different test files
- T021, T022, and T023 can proceed in parallel because they edit different documentation files
- T001 and T002 can be prepared together, but T003 must occur before topology edits to preserve the failing-oracle evidence

---

## Parallel Example: User Story 3

```bash
# These importer-edge simplifications touch disjoint files and can proceed together:
Task: "Simplify playwright/tests/journeys/bom-importer-edges.spec.ts"
Task: "Simplify playwright/tests/journeys/sbom-file-edges.spec.ts"
Task: "Simplify playwright/tests/importers/docker-declared-edges.spec.ts"
Task: "Simplify playwright/tests/importers/kubernetes-declared-edges.spec.ts"
```

## Parallel Example: User Story 4

```bash
# These documentation updates touch disjoint canonical files and can proceed together:
Task: "Update playwright/tests/README.md"
Task: "Update playwright/coverage-matrix.md"
Task: "Update docs/branching-and-releasing.md"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: failing validator oracle
2. Complete Phase 2: ADR precision
3. Complete Phase 3: remove the duplicate narrow project
4. **STOP and VALIDATE**: `playwright test --list` shows no narrow rows

### Incremental Delivery

1. Add User Story 2 explicit responsive coverage and validate it in the workload
2. Add User Story 3 fixture-workaround simplification and validate importer-edge behavior
3. Add User Story 4 documentation
4. Complete full workload, static validators, repository build, roadmap, and ship-status updates

### Single-Agent Strategy

This run is executed by one agent, so tasks proceed sequentially even when marked [P]; [P] annotations preserve review clarity and future parallel execution opportunities.

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- T003 must fail before implementation; do not skip capturing that evidence
- Do not modify application source under `packages/**` for test failures; file issues instead per AGENTS.md
- Do not implement Playwright sharding, smoke fan-out, retry-policy changes, or wall-clock gates in this feature
