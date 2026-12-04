# Tasks: Component Topology Inspection

**Input**: Design documents from `/specs/093-component-topology-inspection/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Test-first is mandatory by constitution and AGENTS.md. Write or extend failing tests before implementation for every changed surface.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1-US4)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm the generated design artifacts and branch baseline before test-first implementation.

- [x] T001 Review `specs/093-component-topology-inspection/spec.md`, `plan.md`, `research.md`, `data-model.md`, and `contracts/` on branch `093-component-topology-inspection`; confirm no additional scaffolding is needed because the pnpm monorepo already exists.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Add the clarified additive subject-Component read contract that all topology inspection stories depend on.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Tests for foundational contract ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T002 [P] Extend `packages/backend/test/integration/observed-topology.test.ts` so forward and reverse reads assert every claim carries required `subjectComponent` identity (`id`, `name`, `slug`, `category`, `provider`, `resourceType`, `lifecycle`) consistent with `subjectInstance.componentId`.
- [x] T003 [P] Extend the direct API/browser fixture expectations in `playwright/tests/api/observed-topology.spec.ts` so reverse API rows require `subjectComponent` and the former “no Topology tab” assertion is rewritten as positive Component-topology visibility while Product surfaces remain unchanged.

### Foundational implementation

- [x] T004 Add required `subjectComponent: ObservedTopologyComponentRef` to `ObservedTopologyClaimItem` in `packages/core/src/contracts/observed-topology.ts`.
- [x] T005 Enrich `packages/backend/src/services/observed-topology-service.ts` by joining the subject instance's owning Component once, selecting its reference fields, and populating `subjectComponent` in grouped rows without changing pagination, visibility, lifecycle, or hidden-count semantics.
- [x] T006 Update `docs/openapi.yaml` for the additive `subjectComponent` field and regenerate `docs/api.md` with `pnpm --filter @componode/backend docs:api`; verify `pnpm --filter @componode/backend docs:api:check`.

**Checkpoint**: Foundation ready — the read contract exposes owning-Component identity without N+1 lookups.

---

## Phase 3: User Story 1 - Inspect the observed infrastructure beneath a workload Component (Priority: P1) 🎯 MVP

**Goal**: Forward topology inspection shows current placement, attachment, and destination-qualified mount facts for a workload Component's instances with provenance and target navigation.

**Independent Test**: Open a workload Component's `?tab=topology`, remain in **Instance topology**, and verify rows, relation phrases, instance attribution, target links, mount destinations, corroborating provenance, pagination, and read-only behavior.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T007 [P] [US1] Add mapper coverage in `packages/frontend/src/test/unit/ux-mappers.test.ts` for `mapObservedTopology`: row keys, relation ordering/data preservation, destination, subjectComponent/targetComponent references, provenance entries, latest observed time, pagination, and hidden count.
- [x] T008 [P] [US1] Create `packages/frontend/src/test/unit/component-topology.test.tsx` with forward-mode tests for factual relation phrases, multiple instances, distinct mount destinations, target links, accessible provenance expansion, corroboration entries, standard pagination, absent authoring/suppression controls, and the default **Instance topology** direction.
- [x] T009 [P] [US1] Create `playwright/tests/journeys/component-topology.spec.ts` with a direct-database fixture proving `?tab=topology` deep-link forward rendering for a workload Component, visible target navigation text, factual mount/attachment labels, and no Product Supporting-infrastructure surface.

### Implementation for User Story 1

- [x] T010 [P] [US1] Add observed-topology API/view types to `packages/frontend/src/api/types.ts` and `packages/frontend/src/ux/lib/view-types.ts` matching `specs/093-component-topology-inspection/data-model.md`.
- [x] T011 [US1] Implement `mapObservedTopology` in `packages/frontend/src/api/mappers/catalog.ts` as the sole API-to-view conversion seam, including stable row keys and latest visible `lastObservedAt` computation.
- [x] T012 [US1] Implement `useObservedTopology` in `packages/frontend/src/api/hooks/components.ts` keyed by component id, direction, includeGone, page, and pageSize with lazy enabled behavior and previous-data retention.
- [x] T013 [US1] Create `packages/frontend/src/ux/components/catalog/component-topology.tsx`: query-owning panel, direction control (`Instance topology` default), factual table, subject-instance attribution, forward target links, mount destination, provenance expansion with Source/run links, hidden-count notice, standard loading/error/empty states, and `ListPagination`.
- [x] T014 [US1] Integrate the Topology tab into `packages/frontend/src/ux/components/catalog/component-detail.tsx`, preserving Overview/Relationships/Packages behavior and canonical validated-tab deep-linking.

**Checkpoint**: User Story 1 is independently functional for workload forward inspection.

---

## Phase 4: User Story 2 - Inspect which workload instances target an infrastructure Component (Priority: P1)

**Goal**: Reverse topology inspection shows bounded workload-instance observations targeting an infrastructure Component, with owning-Component navigation and non-causal explanatory copy.

**Independent Test**: Open an infrastructure Component's Topology tab, choose **Observed workloads**, inspect owning-Component links, factual copy, stable totals, and pagination through high fan-out.

### Tests for User Story 2 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T015 [P] [US2] Extend `packages/frontend/src/test/unit/component-topology.test.tsx` for reverse mode: **Observed workloads** selection/reset behavior, owning Component name+slug link from `subjectComponent`, subject instance attribution, explanatory non-causal copy, total/range text, and page controls.
- [x] T016 [P] [US2] Extend `playwright/tests/journeys/component-topology.spec.ts` with reverse inspection on a network/volume/engine fixture, including a multi-page high-fan-out fixture or explicit pagination-control proof and navigation affordance to the owning workload Component.

### Implementation for User Story 2

- [x] T017 [US2] Complete reverse-mode rendering in `packages/frontend/src/ux/components/catalog/component-topology.tsx`: explicit direction copy, subject owning-Component links using `subjectComponent.slug`, stable pagination reset, and no causality/impact wording.
- [X] T018 [US2] Fix any backend/frontend contract drift uncovered by reverse tests in `packages/backend/src/services/observed-topology-service.ts`, `packages/frontend/src/api/mappers/catalog.ts`, or `packages/frontend/src/ux/components/catalog/component-topology.tsx` without adding per-row lookups.

**Checkpoint**: User Stories 1 and 2 both work independently.

---

## Phase 5: User Story 3 - Understand empty, hidden, gone, and unavailable topology honestly (Priority: P1)

**Goal**: Topology state semantics distinguish visible rows, hidden evidence, true visible-empty reads, gone subjects, errors, forbidden, and not-found outcomes.

**Independent Test**: Exercise visible-empty, hidden-count, default gone exclusion, explicit include-gone, load error/retry, forbidden, and missing-component states in unit and browser coverage.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T019 [P] [US3] Extend `packages/frontend/src/test/unit/component-topology.test.tsx` for empty copy, hidden-only and hidden-plus-visible notices, gone excluded by default, explicit include-gone labeling and page reset, error retry, forbidden, and not-found rendering.
- [x] T020 [P] [US3] Extend `playwright/tests/journeys/component-topology.spec.ts` for hidden-count behavior after disabling the bound config and include-gone behavior after marking the subject instance `GONE`, while verifying hidden rows are not exposed.

### Implementation for User Story 3

- [x] T021 [US3] Complete state handling in `packages/frontend/src/ux/components/catalog/component-topology.tsx`: direction-specific honest empty copy, factual hidden-count notice, include-gone control and status labeling, retryable errors, and standard forbidden/not-found states.
- [x] T022 [US3] Ensure query-key and local UI state in `packages/frontend/src/ux/components/catalog/component-topology.tsx` reset page/expansion correctly on direction/include-gone changes and never leak hidden rows.

**Checkpoint**: State semantics are independently trustworthy.

---

## Phase 6: User Story 4 - Return to and share a focused topology view (Priority: P2)

**Goal**: `?tab=topology` is a first-class shareable Component detail tab with keyboard/screen-reader operability and no regressions to existing detail/product surfaces.

**Independent Test**: Open the deep link, navigate tabs and controls by keyboard, verify fallback behavior for invalid tabs, and regression-check Overview, Relationships, Packages, and Product detail.

### Tests for User Story 4 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T023 [P] [US4] Extend `packages/frontend/src/test/unit/component-observation.test.tsx` or a focused detail test to assert the Topology tab is present, deep-linkable through the validated tab list, keyboard reachable, and existing tabs remain intact.
- [x] T024 [P] [US4] Extend `playwright/tests/journeys/component-topology.spec.ts` for direct `?tab=topology` loading, keyboard/accessible control names where practical, and unchanged Product detail/curated Relationships/BOM responses or visible surfaces.

### Implementation for User Story 4

- [X] T025 [US4] Fix any tab ordering, deep-link, focus, accessible-name, responsive overflow, or regression issues in `packages/frontend/src/ux/components/catalog/component-detail.tsx` and `packages/frontend/src/ux/components/catalog/component-topology.tsx`.

**Checkpoint**: All user stories are independently functional.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, durable decisions, regression completeness, and ship preparation.

- [x] T026 [P] Update `docs/using-the-catalog.md` to replace the API-only observed-topology paragraph with the Component Topology tab, forward/reverse meanings, provenance, hidden/empty/gone semantics, and distinction from curated relationships.
- [x] T027 [P] Update `docs/ux.md` canonical Component detail tabs and any relevant state/pattern guidance for the Topology tab.
- [x] T028 [P] Amend `researches/adrs/ADR-136-observed-component-topology.md` with the spec-093 Component inspection UI decision and update `researches/architecture-decisions.md` consistently.
- [X] T029 [P] Run documentation impact regeneration/checks: `pnpm --filter @componode/backend docs:api`, then `docs:api:check`, `docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`, and `docs:oracle:check`; fix all drift in owning sources.
- [X] T030 Run focused verification from `specs/093-component-topology-inspection/quickstart.md`, then package verification for `core`, `backend`, and `frontend` (`pnpm lint && pnpm typecheck && pnpm test && pnpm build` in each) plus root `pnpm build`.
- [X] T031 Run targeted Playwright coverage with `cd playwright && pnpm e2e -- --grep "component topology|docker observed topology"`; fix failures without modifying application source from test-only branches.
- [X] T032 Perform final spec/contract fidelity review against FR-001 through FR-031, update `docs/roadmap.md` only in the ship commit, flip `specs/093-component-topology-inspection/spec.md` Status to `Shipped` in the ship commit, and prepare the final verification/PR evidence.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies.
- **Foundational (Phase 2)**: Depends on Setup and blocks all user stories because reverse-row identity requires `subjectComponent`.
- **User Stories (Phases 3-6)**: Depend on Foundational completion; US1 builds the shared panel, US2/US3/US4 increment it.
- **Polish (Phase 7)**: Depends on all user stories.

### User Story Dependencies

- **US1**: Depends on foundational contract; creates the shared table/panel.
- **US2**: Depends on US1 panel structure but remains independently testable through reverse mode.
- **US3**: Depends on US1 panel structure and US2 direction reset behavior; independently testable through state matrix.
- **US4**: Depends on the integrated tab from US1 and validates cross-cutting navigation/accessibility/regressions.

### Parallel Opportunities

- T002/T003 can be written in parallel.
- T007/T008/T009 can be written in parallel.
- T015/T016 can be written in parallel.
- T019/T020 can be written in parallel.
- T023/T024 can be written in parallel.
- T026/T027/T028 can be written in parallel.

## Parallel Example: User Story 1

```bash
Task: "Add mapper coverage in packages/frontend/src/test/unit/ux-mappers.test.ts"
Task: "Create packages/frontend/src/test/unit/component-topology.test.tsx"
Task: "Create playwright/tests/journeys/component-topology.spec.ts"
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Setup and Foundational contract enrichment.
2. Complete User Story 1 forward inspection.
3. Validate `?tab=topology` independently before reverse/state refinements.

### Incremental Delivery

1. Foundation enables bounded owning-Component identity.
2. US1 delivers the first user-visible inspection value.
3. US2 adds shared-infrastructure investigation.
4. US3 hardens trust semantics.
5. US4 completes shareability/accessibility/regression confidence.
6. Polish ships docs, ADR fidelity, verification, and PR evidence.
