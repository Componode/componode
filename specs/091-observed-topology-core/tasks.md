# Tasks: Observed Topology Core

**Input**: Design documents from `/specs/091-observed-topology-core/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Organization**: Tasks are grouped by user story. Test tasks precede implementation per the constitution's test-first rule.

## Phase 1: Setup (Shared Infrastructure)

- [x] T001 Confirm branch `091-observed-topology-core` and feature artifacts under `specs/091-observed-topology-core/`
- [x] T002 [P] Inspect existing importer-run, remote-run, Component read, migration, and documentation surfaces listed in `specs/091-observed-topology-core/plan.md`

---

## Phase 2: Foundational (Blocking Prerequisites)

- [x] T003 Write failing core validation tests for `observedTopology` presence-sensitive union shape in `packages/core/test/validation-discovered-asset.test.ts` (or the existing nearest validation test file)
- [x] T004 Implement observed topology constants and `DiscoveredObservedTopology` types in `packages/core/src/constants/observed-topology.ts` and `packages/core/src/contracts/discovered-asset.ts`
- [x] T005 Implement validation for the optional instance field in `packages/core/src/validation/discovered-asset.ts` and export contract types/constants from `packages/core/src/index.ts` and contract index files
- [x] T006 Write failing migration/type tests for the three typed tables in `packages/backend/test/integration/migrations.test.ts` or a new focused migration test
- [x] T007 Implement migration `packages/backend/src/db/migrations/039_observed_topology_claims.ts` with typed tables, UUID keys, FKs, unique claim identities, `MOUNTS.destination` non-empty constraint, and subject/target/source indexes
- [x] T008 Add row types and DB mappings for `observed_runs_on_claims`, `observed_attached_to_claims`, and `observed_mounts_claims` in `packages/backend/src/db/types.ts`

**Checkpoint**: Contract and schema foundation ready.

---

## Phase 3: User Story 1 - The catalog accepts precise instance-scoped topology facts (Priority: P1) — MVP

**Goal**: Valid same-run topology declarations can be ingested as typed claims without confusing them with curated dependencies.

**Independent Test**: Synthetic source-attributed runs write correct claims, collapse duplicates, drop self-references, reject malformed assets without failing runs, and preserve prior claims for unresolved-target sets.

### Tests for User Story 1

- [x] T009 [P] [US1] Write failing ingestion tests for valid placement/attachment/mount claims, authoritative empty sets, duplicates, self-references, unresolved targets, cross-run targets, and malformed payloads in `packages/backend/test/integration/observed-topology.test.ts`
- [x] T010 [P] [US1] Write failing unit tests for pure declaration normalization/resolution helpers in `packages/backend/test/unit/observed-topology-pass.test.ts`

### Implementation for User Story 1

- [x] T011 [US1] Extend `processAsset` return data with per-instance ids and topology declarations in `packages/backend/src/services/import-run-service.ts`
- [x] T012 [US1] Implement normalization, same-run resolution, upsert/replacement, and structured counts in `packages/backend/src/services/observed-topology-pass.ts`
- [x] T013 [US1] Stage declarations and invoke the completed-run topology pass in the in-process worker in `packages/backend/src/services/import-run-service.ts`, gated by `scope.importObservedTopology === true` for writes while always allowing subject-disappearance deletion
- [x] T014 [US1] Stage declarations and invoke the same pass on remote-agent completion in `packages/backend/src/services/remote-run-service.ts`, preserving hub/remote parity
- [x] T015 [US1] Add structured completion-pass logging without secrets or sensitive config in `packages/backend/src/services/import-run-service.ts` and `packages/backend/src/services/remote-run-service.ts`

**Checkpoint**: US1 ingestion independently passes integration tests.

---

## Phase 4: User Story 2 - Current topology survives failure honestly and reconciles authoritative change (Priority: P1)

**Goal**: Claims refresh, replace, preserve, and retire according to per-subject authoritative semantics and terminal run state.

**Independent Test**: Repeated synthetic runs cover unchanged refresh, replacement, absent-field preservation, disappeared subjects, empty inventories, recreated instances, failed/cancelled runs, and activity-feed silence.

### Tests for User Story 2

- [x] T016 [P] [US2] Add failing reconciliation matrix tests to `packages/backend/test/integration/observed-topology.test.ts`
- [x] T017 [P] [US2] Add failing remote-run parity coverage to `packages/backend/test/integration/remote-run.test.ts` or a focused remote topology integration test

### Implementation for User Story 2

- [x] T018 [US2] Implement disappeared-subject deletion using current active Source→instance membership in `packages/backend/src/services/observed-topology-pass.ts`
- [x] T019 [US2] Implement unchanged-upsert refresh semantics preserving `createdAt` and refreshing `importRunId`/`lastObservedAt` in `packages/backend/src/services/observed-topology-pass.ts`
- [x] T020 [US2] Ensure failed, cancelled, interrupted, lost-agent, and non-completed confirmations never invoke the pass in `packages/backend/src/services/import-run-service.ts` and `packages/backend/src/services/remote-run-service.ts`
- [x] T021 [US2] Verify no `entity_changes`/activity-feed writes occur for topology insertion, refresh, or retirement in `packages/backend/test/integration/observed-topology.test.ts`

**Checkpoint**: US1 and US2 reconciliation semantics pass.

---

## Phase 5: User Story 3 - Topology visibility follows the Source's current enablement (Priority: P1)

**Goal**: Current binding and Source lifecycle control visibility without destroying reproducible facts.

**Independent Test**: Enabled, disabled, unbound, re-enabled, retired-source, and hidden-subject-reconciliation states produce specified visibility/deletion outcomes.

### Tests for User Story 3

- [x] T022 [P] [US3] Add failing visibility matrix tests for disabled, unbound, re-enabled, retired Source, and hidden disappeared subjects in `packages/backend/test/integration/observed-topology.test.ts`

### Implementation for User Story 3

- [x] T023 [US3] Implement current-binding visibility predicates using `importer_sources.boundConfigId`, `importer_configs.scope.importObservedTopology`, and Source status in `packages/backend/src/services/observed-topology-service.ts`
- [x] T024 [US3] Implement hidden-but-preserved claim counting without exposing hidden claim details in `packages/backend/src/services/observed-topology-service.ts`

**Checkpoint**: Visibility behavior passes independently.

---

## Phase 6: User Story 4 - API consumers can inspect bounded forward and reverse topology (Priority: P2)

**Goal**: Dedicated authenticated reads expose direct one-hop forward/reverse claims with provenance, instance attribution, default lifecycle exclusions, and pagination.

**Independent Test**: API tests exercise forward, reverse, high fan-out pagination, exact corroboration grouping, hidden rows, include-gone behavior, strict validation, auth, 404, and relationships-payload compatibility.

### Tests for User Story 4

- [x] T025 [P] [US4] Write failing API contract tests for query shape and response contract in `packages/backend/test/integration/observed-topology-api.test.ts`
- [x] T026 [P] [US4] Write failing regression assertion that `/components/{id}/relationships` remains unchanged in `packages/backend/test/integration/observed-topology-api.test.ts`

### Implementation for User Story 4

- [x] T027 [P] [US4] Implement API response contracts and query schema in `packages/core/src/contracts/observed-topology.ts` and `packages/core/src/schemas/components.ts`, with exports in `packages/core/src/index.ts`
- [x] T028 [US4] Implement paginated forward/reverse reads, exact visible corroboration grouping, provenance projection, hidden count, lifecycle filters, and deterministic ordering in `packages/backend/src/services/observed-topology-service.ts`
- [x] T029 [US4] Add authenticated side-effect-free `GET /components/:id/observed-topology` in `packages/backend/src/routes/components.ts`
- [x] T030 [US4] Update `docs/openapi.yaml` for the endpoint and regenerate `docs/api.md` with `pnpm --filter @componode/backend docs:api`

**Checkpoint**: Read API independently passes contract and integration tests.

---

## Phase 7: User Story 5 - Non-adopting importers and existing catalog behavior remain unchanged (Priority: P3)

**Goal**: The new seam is additive and does not affect existing importers, relationships, Product hierarchy, or Product health.

**Independent Test**: Existing regression suites plus focused non-adopting runs show unchanged behavior.

### Tests for User Story 5

- [x] T031 [P] [US5] Add a non-adopting/no-topology regression test to `packages/backend/test/integration/observed-topology.test.ts`
- [x] T032 [P] [US5] Add Product health/hierarchy regression assertions to `packages/backend/test/integration/product-health.test.ts` only if existing coverage does not already exercise the touched path

### Implementation for User Story 5

- [x] T033 [US5] Audit and adjust implementation so absent `observedTopology` has zero effect on non-adopting importers in `packages/backend/src/services/import-run-service.ts` and `packages/backend/src/services/remote-run-service.ts`

**Checkpoint**: Compatibility regression passes.

---

## Phase 8: Architecture, documentation, and workload coverage

- [x] T034 [P] Re-record ratified architecture decision in `researches/adrs/ADR-136-observed-component-topology.md`, scoped to the ratified overall model while identifying this spec as the core implementation slice
- [x] T035 [P] Add targeted back-pointers/amendment notes in `researches/adrs/ADR-048-graph-relationship-persistence.md`, `researches/adrs/ADR-057-discoveredasset-final-shape.md`, `researches/adrs/ADR-103-ux-ui-reference-adoption.md`, `researches/adrs/ADR-121-docker-importer.md`, `researches/adrs/ADR-128-component-relationship-read-view.md`, and `researches/architecture-decisions.md`
- [x] T036 [P] Add canonical Observed Component Topology vocabulary to `CONTEXT.md`
- [x] T037 [P] Update user-facing docs that cover backend/API catalog capability (`docs/using-the-catalog.md` or the nearest appropriate guide) without documenting unavailable UI or Docker carrier behavior
- [x] T038 Regenerate schema documentation with `pnpm --filter @componode/backend docs:schema` and verify generated importer docs remain unchanged with `docs:importers:check`
- [x] T039 Add targeted Playwright catalog-data/API integrity coverage for the observed topology read under `playwright/tests/api/` and run it with the documented workload command
- [x] T040 Update `docs/roadmap.md` entries for this feature and preserve every numbered spec entry in the correct lifecycle section

---

## Phase 9: Polish & Cross-Cutting Concerns

- [x] T041 Run core/backend lint, typecheck, unit tests, integration tests, and builds; fix failures
- [x] T042 Run all documentation checks: `docs:api:check`, `docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`, and `docs:oracle:check`
- [x] T043 Perform documentation impact gate audit against the final diff per `AGENTS.md`
- [x] T044 Flip `specs/091-observed-topology-core/spec.md` Status from Draft to Shipped only in the final ship commit

---

## Dependencies & Execution Order

- Phase 1–2 block all story work.
- US1, US2, and US3 are sequential in practice because they share the write/reconciliation service.
- US4 depends on the claim model and visibility predicates but its core contract types can be prepared in parallel with US3.
- US5 regression auditing follows the write-path implementation.
- Documentation and workload coverage follow implementation but must ship in the same change.

## Parallel Opportunities

- T003/T006 test authoring can proceed in parallel.
- T034/T035/T036 documentation tasks are parallelizable.
- T025/T026 API tests are parallelizable.
- T037/T038/T039 documentation/workload tasks are parallelizable after implementation.

## Implementation Strategy

MVP is Phases 1–3: contract, schema, and valid ingestion. Phases 4–6 complete the required correctness/read behavior. Phases 7–9 make the slice shippable.

## Phase 10: Convergence

- [x] T045 CRITICAL: Rework `packages/backend/src/services/observed-topology-service.ts` so forward/reverse reads are database-bounded rather than materializing all matching claim rows in memory per FR-022/SC-005 (partial)
- [x] T046 Add integration coverage for disappeared subjects, authoritative empty inventories, recreated instance identities, unchanged-provenance refresh, and activity-feed silence per FR-017/FR-018/FR-020/FR-021/US2 (missing)
- [x] T047 Add integration coverage for unbound configs, retired Sources, re-enablement, and hidden disappeared subjects per FR-023/FR-024/US3 (missing)
- [x] T048 Add API integration coverage for high-fan-out pagination, exact multi-source corroboration grouping, retired targets, includeGone behavior, strict validation, unauthenticated access, 404s, and relationships-payload compatibility per US4/SC-005 (missing)
- [x] T049 Add focused unit coverage for declaration normalization, duplicate collapse, self-reference drops, unresolved-target atomicity, and mount destination identity in `packages/backend/test/unit/observed-topology-pass.test.ts` per US1/FR-007/FR-008/FR-011 (missing)
- [x] T050 Add migration-focused assertions for table constraints, unique identities, foreign keys, and indexes in `packages/backend/test/integration/observed-topology.test.ts` or a migration test per T006/plan data model (missing)
- [x] T051 Run the targeted Playwright observed-topology spec and fix workload/test defects without modifying application code from the test branch per T039/AGENTS testing rules (partial)
- [x] T052 Audit and correct row-level versus grouped-claim semantics for `visibility.hiddenClaimCount` so the API cannot expose misleading counts when exact corroboration groups multiple rows per FR-013/FR-024 (partial)

## Phase 11: Review

- [x] T053 Replace UUID v4 generation in the new Playwright observed-topology fixture with UUID v7 identity generation per ADR-045 (code-review: standards)
- [x] T054 Add explicit cross-Source unresolved-target negative coverage so a target present in catalog through another Source but absent from the current run cannot resolve per FR-006/SC-002 (code-review: spec)
