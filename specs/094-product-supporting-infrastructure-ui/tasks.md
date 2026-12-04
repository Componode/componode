# Tasks: Product Supporting Infrastructure UI

**Input**: Design documents from `/specs/094-product-supporting-infrastructure-ui/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Test-first is mandatory by constitution and AGENTS.md. Write or extend failing tests before implementation for every changed surface.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1-US4)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm the generated design artifacts and branch baseline before test-first implementation.

- [x] T001 Review `specs/094-product-supporting-infrastructure-ui/spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`, and `quickstart.md` on branch `094-product-supporting-infrastructure-ui`; confirm no additional project scaffolding is needed because the pnpm monorepo already exists.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Add the authenticated Product supporting-infrastructure summary contract that all UI stories depend on.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Tests for foundational contract ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T002 [P] Create `packages/backend/test/integration/product-supporting-infrastructure.test.ts` with route-contract coverage for `GET /products/:slug/supporting-infrastructure/summary`: authenticated success, session rejection, strict unknown-query rejection, malformed `includeGone` rejection, unknown-product `404 NOT_FOUND`, and no domain-state side effects.
- [x] T003 [P] Extend `packages/backend/test/integration/product-supporting-infrastructure.test.ts` with count-semantics fixtures proving the reachable set is “direct Components, current members of depended ComponentGroups, and Components inherited through composed child Products, deduplicated across paths”; verify `visibleTargetCount` is a count of **distinct visible target Components**, `hiddenClaimCount` mirrors detail-read visibility, retired targets are excluded, gone subjects follow `includeGone`, consumed-platform internals are absent, and zero-count reachable Components remain present.
- [x] T004 [P] Extend the backend OpenAPI route contract test coverage used for products so the new route is represented in `docs/openapi.yaml` with authenticated security metadata before implementation.

### Foundational implementation

- [x] T005 Add Product supporting-infrastructure summary contract types to `packages/core/src/contracts/` and export them from `packages/core/src/index.ts` exactly as designed in `contracts/supporting-infrastructure-api.md`: product identity, `includeGone`, scope totals, per-component `component`, `depSources`, `visibleTargetCount`, and `hiddenClaimCount`.
- [x] T006 Add a strict Product supporting-infrastructure summary query schema (`includeGone` boolean query param defaulting false, unknown fields rejected) to the appropriate `packages/core/src/schemas/` module and export it plus its input type from `packages/core/src/index.ts`.
- [x] T007 Implement `packages/backend/src/services/product-supporting-infrastructure-service.ts`: resolve Product by slug, compute the existing `productComponentScope(product.id)`, aggregate the three typed claim tables without `sql.raw()`/`sql.fragment()`, mirror observed-topology visibility exactly, return zero-count rows for every reachable Component, and compute scope totals from per-component entries.
- [x] T008 Additively widen `packages/backend/src/services/product-dep-scope.ts` only as needed so summary component references can carry `provider` and `resourceType` while preserving existing DIRECT/GROUP/INHERITED semantics and current consumers.
- [x] T009 Register `GET /products/:slug/supporting-infrastructure/summary` in `packages/backend/src/routes/products.ts` using `verifySession`, strict query validation, service delegation, standard `400 VALIDATION_FAILED`, and standard `404 NOT_FOUND`; do not add role write gates or side effects.
- [x] T010 Update `docs/openapi.yaml` for the new endpoint and response/query/error contract, regenerate `docs/api.md` with `pnpm --filter @componode/backend docs:api`, and verify `pnpm --filter @componode/backend docs:api:check`.

**Checkpoint**: Foundation ready — the summary contract exists and is tested independently of any UI.

---

## Phase 3: User Story 1 - Inspect the infrastructure supporting a Product Component (Priority: P1) 🎯 MVP

**Goal**: Users can expand a Product Component row and inspect current one-hop placement, attachment, and destination-qualified mount facts with instance attribution, target navigation, provenance, pagination, and read-only behavior.

**Independent Test**: Seed a Product with reachable Components whose instances report placement, attachment, and multi-destination mount facts. Open the Product Components tab, expand the relevant row, and verify the support panel end to end.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T011 [P] [US1] Extend `packages/frontend/src/test/unit/ux-mappers.test.ts` with summary mapping coverage: product identity, scope totals, component count map, `depSources` preservation, zero-count entries, hidden counts, and include-gone mode.
- [x] T012 [P] [US1] Create `packages/frontend/src/test/unit/product-supporting-infrastructure.test.tsx` covering collapsed distinct-target affordances, lazy expansion, factual phrases “runs on” / “attached to” / “mounts”, multiple instances, distinct mount destinations, target links, provenance expansion, corroboration entries, pagination, and absence of write/suppress/infer/impact controls.
- [x] T013 [P] [US1] Create `playwright/tests/journeys/product-supporting-infrastructure.spec.ts` with a direct-database fixture proving Product detail Components-tab expansion content, visible target navigation text, factual mount/attachment labels, summary counts, and no topology write/authoring affordance.

### Implementation for User Story 1

- [x] T014 [P] [US1] Add Product supporting-infrastructure API types to `packages/frontend/src/api/types.ts` and view types to `packages/frontend/src/ux/lib/view-types.ts` matching `specs/094-product-supporting-infrastructure-ui/data-model.md`.
- [x] T015 [US1] Implement the summary API hook in `packages/frontend/src/api/hooks/products.ts` and mapper in `packages/frontend/src/api/mappers/catalog.ts` as the sole API-to-view conversion seams, keyed by Product slug and include-gone mode.
- [x] T016 [US1] Extract reusable observed-topology row/provenance presentation from `packages/frontend/src/ux/components/catalog/component-topology.tsx` into a shared component under `packages/frontend/src/ux/components/catalog/` without changing the shipped Component Topology tab behavior.
- [x] T017 [US1] Create `packages/frontend/src/ux/components/products/product-supporting-infrastructure.tsx`: compact scope summary, lazy forward-only detail panel using `useObservedTopology`, factual table, provenance, hidden-count notice, honest empty state, error retry, and server-backed `ListPagination`.
- [x] T018 [US1] Integrate expansion into `packages/frontend/src/ux/components/products/product-detail.tsx` and `packages/frontend/src/ux/app/products/$slug.tsx`: preserve existing rows/tabs, load summary once per include-gone mode, mount detail panels only when expanded, and keep all interactions read-only.

**Checkpoint**: User Story 1 is independently functional for expanding and inspecting support facts.

---

## Phase 4: User Story 2 - Understand which Product Components contribute supporting infrastructure (Priority: P1)

**Goal**: Users can trust the Product scope through visible direct/group/inherited attribution, deduplication, scope-level counts, and explicit non-expansion of consumed platform internals.

**Independent Test**: Seed direct, group-expanded, multiply reachable, composed-child-inherited, and consumed-platform shapes; verify attribution labels, one row per Component, scope summary counts, and absence of platform-internal rows.

### Tests for User Story 2 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T019 [P] [US2] Extend `packages/frontend/src/test/unit/product-supporting-infrastructure.test.tsx` for `Direct`, `Group: {name}`, and `Inherited: {product name}` attribution display, declared-before-inherited preference, multi-path deduplication, no-visible-support counts, and hidden-count summary presentation.
- [x] T020 [P] [US2] Extend `playwright/tests/journeys/product-supporting-infrastructure.spec.ts` with direct/group/inherited fixtures, a consumed platform whose internal Component has topology but must not appear, scope summary text, and per-row attribution assertions.
- [x] T021 [P] [US2] Strengthen `packages/backend/test/integration/product-supporting-infrastructure.test.ts` for multiple-path deduplication, full `depSources` preservation, group membership expansion at read time, inherited composed-child attribution, and the rule that `CONSUMES_FROM` never expands platform internals.

### Implementation for User Story 2

- [x] T022 [US2] Update `mapDepComponent` in `packages/frontend/src/api/mappers/catalog.ts` and/or `ProductComponentRow` presentation in `packages/frontend/src/ux/components/products/product-detail.tsx` so attribution ordering prefers declared `DIRECT`/`GROUP` sources over `INHERITED` and renders readable labels without dropping multi-path truth.
- [x] T023 [US2] Complete summary presentation in `packages/frontend/src/ux/components/products/product-supporting-infrastructure.tsx` for “components with visible reported support” versus “no visible reported support”, hidden-count-only wording, and no health/confidence scoring.
- [x] T024 [US2] Fix any backend scope/count drift uncovered by tests in `packages/backend/src/services/product-supporting-infrastructure-service.ts` or `packages/backend/src/services/product-dep-scope.ts` without changing Product dependency semantics.

**Checkpoint**: User Stories 1 and 2 both work independently and the Product boundary is explicit.

---

## Phase 5: User Story 3 - Read empty, hidden, gone, and unavailable support states honestly (Priority: P1)

**Goal**: State semantics distinguish no Product dependencies, no visible support, hidden evidence, gone subjects, loading, errors, forbidden, and not-found outcomes.

**Independent Test**: Exercise no-dependency, no-visible-support, hidden-only, hidden-plus-visible, default gone exclusion, explicit include-gone, summary/detail errors with retry, forbidden, and missing Product states in unit and browser coverage.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T025 [P] [US3] Extend `packages/frontend/src/test/unit/product-supporting-infrastructure.test.tsx` for distinct no-dependencies/no-visible-support/hidden-only/hidden-plus-visible copy, default gone exclusion, include-gone `GONE` labeling, summary error retry, detail error retry, forbidden, and not-found behavior.
- [x] T026 [P] [US3] Extend `playwright/tests/journeys/product-supporting-infrastructure.spec.ts` for hidden-count behavior after disabling the bound config, hidden rows not rendering, empty copy, and include-gone behavior after marking subject instances `GONE`.

### Implementation for User Story 3

- [x] T027 [US3] Complete state handling in `packages/frontend/src/ux/components/products/product-supporting-infrastructure.tsx`: factual hidden-count notices, honest empty states, visible-plus-hidden coexistence, retryable inline errors, and standard forbidden/not-found treatment.
- [x] T028 [US3] Implement surface-level include-gone behavior across `packages/frontend/src/ux/components/products/product-detail.tsx` and `packages/frontend/src/ux/components/products/product-supporting-infrastructure.tsx` so summary/detail query keys stay consistent, pagination resets, stale rows cannot misrepresent the new visibility mode, and hidden rows never leak.

**Checkpoint**: State semantics are independently trustworthy.

---

## Phase 6: User Story 4 - Use the surface at operational scale without regressing Product detail (Priority: P2)

**Goal**: Expansion, pagination, keyboard operation, responsive layout, and existing Product detail tabs remain predictable for many Components and high-fan-out topology.

**Independent Test**: Seed enough claims for multiple pages, exercise keyboard expansion/pagination/provenance, inspect at 768px, and regression-check Overview, Map, Components, Packages, Dependencies, Activity, and Component Topology.

### Tests for User Story 4 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T029 [P] [US4] Extend `packages/frontend/src/test/unit/product-supporting-infrastructure.test.tsx` for accessible expansion/provenance/pagination names, `aria-expanded`/`aria-controls`, page reset behavior, no silent truncation, and responsive table structure.
- [x] T030 [P] [US4] Extend `playwright/tests/journeys/product-supporting-infrastructure.spec.ts` with a 26-claim high-fan-out fixture, accurate totals and next-page continuation, keyboard expansion where practical, 768px overflow regression, and preservation of adjacent Product/Component surfaces.

### Implementation for User Story 4

- [x] T031 [US4] Fix any accessibility, pagination-reset, overflow, or regression issues in `packages/frontend/src/ux/components/products/product-detail.tsx`, `packages/frontend/src/ux/components/products/product-supporting-infrastructure.tsx`, and shared observed-topology presentation under `packages/frontend/src/ux/components/catalog/`.

**Checkpoint**: All user stories are independently functional.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, durable decisions, regression completeness, and ship preparation.

- [x] T032 [P] Update `docs/using-the-catalog.md` with the Product Components-tab Supporting infrastructure journey, scope/attribution, one-hop observed meaning, hidden/empty/gone semantics, provenance/freshness, and distinction from curated dependencies and Product health.
- [x] T033 [P] Update `docs/ux.md` canonical Product detail Components-tab behavior and state/accessibility guidance for progressive Supporting infrastructure disclosure.
- [x] T034 [P] Amend `researches/adrs/ADR-136-observed-component-topology.md` with the spec-094 Product Supporting-infrastructure UI decision and update `researches/architecture-decisions.md` consistently.
- [x] T035 [P] Run documentation impact regeneration/checks: `pnpm --filter @componode/backend docs:api`, then `docs:api:check`, `docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`, and `docs:oracle:check`; fix all drift in owning sources.
- [x] T036 Run focused verification from `specs/094-product-supporting-infrastructure-ui/quickstart.md`, then package verification for `core`, `backend`, and `frontend` (`pnpm lint && pnpm typecheck && pnpm test && pnpm build` in each) plus root `pnpm build`.
- [x] T037 Run targeted Playwright coverage with `cd playwright && pnpm e2e -- --grep "product supporting infrastructure|component topology"`; fix failures without modifying application source from test-only branches.
- [x] T038 Perform final spec/contract fidelity review against FR-001 through FR-032, update `docs/roadmap.md` only in the ship commit, flip `specs/094-product-supporting-infrastructure-ui/spec.md` Status to `Shipped` in the ship commit, and prepare final verification/PR evidence.

---

## Phase 8: Review

**Purpose**: Address first-round `code-review` findings before the ship gate.

- [x] T039 [US3] (code-review: spec) Extend `playwright/tests/journeys/product-supporting-infrastructure.spec.ts` so browser coverage exercises a per-row supporting-infrastructure read failure with inline retry, and a state where visible rows and hidden claims coexist.
- [x] T040 [US4] (code-review: spec) Extend `playwright/tests/journeys/product-supporting-infrastructure.spec.ts` so browser coverage proves pagination reframes after include-gone/result-scope changes and multiple instances retain environment/operational-status attribution.
- [x] T041 [US3] (code-review: spec) Correct user-facing supporting-infrastructure copy so operational status and storage-mount wording remain factual and provider-neutral rather than implying health or Docker-specific volume semantics.
- [x] T042 (code-review: standards) Prevent the additive internal `provider`/`resourceType` scope fields from leaking into the existing `GET /products/:slug` ComponentDepRef response shape, with regression coverage that the documented response remains unchanged.
- [x] T043 (code-review: standards) Share the retired-target and gone-subject observed-topology filter expressions between the canonical detail read and Product aggregate so future visibility semantics cannot drift.
- [x] T044 (code-review: standards) Remove duplicated hidden-claim copy and narrow unnecessary exports/aliases in the shared observed-topology presentation and service modules; remove the dead summary `placeholderData` path.

---

## Phase 9: Review

**Purpose**: Address second-round `code-review` judgement findings before the ship gate.

- [x] T045 (code-review: standards) Remove the dead pagination-reset effect in `packages/frontend/src/ux/components/products/product-supporting-infrastructure.tsx`; row panels are keyed by Component and include-gone changes unmount them, so the effect cannot do meaningful work.
- [x] T046 (code-review: standards) Move factual observed-instance operational-status metadata out of the local table component into the canonical domain/status-badge seam rather than maintaining a parallel enum map.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies.
- **Foundational (Phase 2)**: Depends on Setup and blocks all user stories because collapsed affordances and scope counts require the summary contract.
- **User Stories (Phases 3-6)**: Depend on Foundational completion; US1 builds the shared surface, US2/US3/US4 increment it.
- **Polish (Phase 7)**: Depends on all user stories.

### User Story Dependencies

- **US1**: Depends on foundational summary contract; creates expansion and detail rendering.
- **US2**: Depends on US1 surface structure; independently testable through attribution/scope fixtures.
- **US3**: Depends on US1 surface structure; independently testable through the state matrix.
- **US4**: Depends on integrated US1-US3 behavior and validates cross-cutting scale/accessibility/regressions.

### Parallel Opportunities

- T002/T003/T004 can be written in parallel.
- T011/T012/T013 can be written in parallel.
- T019/T020/T021 can be written in parallel.
- T025/T026 can be written in parallel.
- T029/T030 can be written in parallel.
- T032/T033/T034/T035 can be written in parallel.

## Parallel Example: User Story 1

```bash
Task: "Extend packages/frontend/src/test/unit/ux-mappers.test.ts"
Task: "Create packages/frontend/src/test/unit/product-supporting-infrastructure.test.tsx"
Task: "Create playwright/tests/journeys/product-supporting-infrastructure.spec.ts"
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Setup and Foundational summary contract.
2. Complete User Story 1 expansion/inspection.
3. Validate the MVP independently before attribution/state/scale refinements.

### Incremental Delivery

1. Foundation enables bounded product-scope counts.
2. US1 delivers the first user-visible support inspection value.
3. US2 hardens Product-boundary attribution and trust.
4. US3 hardens evidence-state honesty.
5. US4 completes scale/accessibility/regression confidence.
6. Polish ships docs, ADR fidelity, verification, and PR evidence.
