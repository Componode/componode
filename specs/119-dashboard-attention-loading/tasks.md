# Tasks: spec 119

Read `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/api.md`
first. Test-first throughout: write the failing test, then the code.
Paths are under `packages/` unless stated.

## Phase 1: Foundational

- [X] T001 Add to `core/src/constants/` (export from the package index): `ATTENTION_KINDS` (rank order in data-model.md), `SOURCE_FRESHNESS_STATES`, `RUN_ERROR_TYPES` (every run/run-error `errorType` literal the backend and agent write today, including codes the agent protocol and NACK mapping produce, plus `RUNTIME_ERROR`). Contracts for `AttentionItem`, `SourceFreshness`, dashboard inventory and gaps in `core/src/contracts/`; Zod `.strict()` query schemas in `core/src/schemas/`, following the ADR-130 list schemas (CSV params like spec 015)
- [X] T002 Unit tests, then `backend/src/services/freshness-service.ts`: pure `deriveFreshness(...)` per data-model.md table and research.md D1 (node-cron matcher; tests cover hourly, weekly, month-end day-of-month, day-of-month with day-of-week, invalid cron, boundary where the second time equals now), and set-based `freshnessByConfig()` / `freshnessBySource()`

## Phase 2: US1 attention (P1)

- [X] T003 [US1] Backend integration tests in `backend/test/integration/` for `GET /dashboard/attention`: one row per item with failure count, latest time, owner; merged kinds and kind filter; totals over all matches; role filtering (VIEWER, EDITOR, ADMIN; no credential/agent rows; general failure reason for non-ADMIN); affected products; `importerIssues`; strict query validation
- [X] T004 [US1] `backend/src/services/attention-service.ts` (set-based, constant query count) and the route in `backend/src/routes/dashboard.ts`; move attention code out of `dashboard-service.ts`, reusing `failureReason` and `computeHealthForProducts`
- [X] T005 [US1] Frontend: `frontend/src/api/hooks/dashboard.ts`, mappers, `ux/components/dashboard/attention-list.tsx` (failure count, owner, affected products, true total, "View all" link) and new page `ux/app/attention.tsx` at `/attention` (kind filter, search, sort, pagination, URL state via `useListState`, `useClampPage`, error / forbidden / empty states); add `attention` to `SEGMENT_LABELS`. Unit tests first

## Phase 3: US2 numbers and panels (P2)

- [X] T006 [US2] Backend integration tests then `dashboard-service.ts`: `GET /dashboard/summary` returns inventory only with FR-003 populations (retired products, libraries, gone-only components, `GONE` instances, deltas), and new `GET /dashboard/gaps` (coverage + freshness counts). Update existing tests of the old summary shape
- [X] T007 [US2] Frontend `ux/app/index.tsx` and `ux/components/dashboard/`: order attention, catalog gaps, inventory; each panel has its own loading/error/forbidden state (`ForbiddenState` on 403); ratios as "n of d", "no eligible records" for d=0; instance and GONE figures are not links; libraries link `/components?category=LIBRARY`; active importers link `/importers?enabled=true`; importer-issue figure comes from the attention read, shows nothing healthy when that read fails, and links `/attention?kind=FAILED_RUN,STALE_SOURCE,OFFLINE_AGENT`; no `useAllImporterConfigs`; page copy claims no "since your last visit". Verify each link's default list filter equals the counted population. Unit tests first

## Phase 4: US3 freshness (P2)

- [X] T008 [US3] Backend tests then: `freshness` on importer config list rows and importer source list/detail, `freshness` CSV filter on both lists, `STALE_SOURCE` covered in attention tests; freshness never changes product health (test)
- [X] T009 [US3] Frontend: freshness badge with age on importer card, `ux/app/sources/index.tsx` and `sources/$id.tsx`, freshness filter on both lists; dashboard gaps counts link to the filtered lists (`/sources?freshness=stale` etc., `/importers?freshness=NEVER_IMPORTED`; use the API enum values in URLs). Unit tests first

## Phase 5: US4 bounded loading (P3)

- [X] T010 [US4] Backend tests then: importer config list rows gain `lastRun` and `credentials` (`null` for non-ADMIN; test); `GET /agents` `status` accepts CSV; `GET /products/{slug}` component refs gain provider, resourceType, instanceCount, componentGroups, lastSeenAt (batched, same values as the components list)
- [X] T011 [US4] Frontend tests that record every request and fail on a full-collection sweep, unopened-tab read or per-row read for dashboard, sidebar badges, importer list, product detail; then: importer list drops dashboard and credential reads; sidebar agent badge uses one `pageSize=1` status-filtered read; product detail drops `useAllComponents` and enables suggestions/history only when their tab is open
- [X] T012 [US4] Test that `routes.tsx` statically imports no `ux/app` page module, then route splitting with `React.lazy` + `Suspense` inside the shell (research.md D5); fix affected tests

## Phase 6: Follow-ups

- [X] T013 F1, F2: tests then `backend/src/services/role-redaction.ts` and run-error list service per research.md D6; confirm first that an unknown agent `errorType` reaches a VIEWER today
- [X] T014 F3: test then `frontend/src/app.tsx` handles `AUTH_FORBIDDEN`; search for other `FORBIDDEN` checks
- [X] T015 F4: make `tls-certificate-import.test.ts` US4 wait for the dependency edge (test-only)
- [X] T016 F5: read the certificate attention tests in `playwright/tests/importers/`, confirm the cause, and read the kind-filtered worklist instead
- [X] T017 Mark F1-F5 in place in section 15 of `researches/ux_frontend_evolution_research.md` (fixed in spec 119, or why not)

## Phase 7: Polish

- [X] T018 Playwright in `playwright/tests/journeys/`: dashboard and attention per role (VIEWER, EDITOR, ADMIN), numbers match linked lists, panel failure isolation (route interception), freshness filters, request bounds on dashboard / importer list / product detail; update every existing spec that reads `attention`, `lastRuns` or `coverage` from the old summary
- [X] T019 `docs/openapi.yaml` for all contracts/api.md changes, run `docs:api`; update `docs/using-the-catalog.md`, `docs/credentials-and-access.md` if role behaviour is described there, `docs/ux.md`, `docs/roadmap.md` (ship step 2, revise Next)
- [X] T020 ADR-142 Amendment 2 (attention kinds incl. `STALE_SOURCE`, two endpoints, freshness states and filters, run error type list), ADR-119 amendment for the Source read `freshness`; back-pointers on every amended ADR and `researches/architecture-decisions.md`; check ADR-137 wording on the dashboard attention contract
- [X] T021 `.changeset/` naming `"componode"` (minor): dashboard totals can drop after upgrade and why; summary read shape changed
- [X] T022 Record after-figures (build chunk sizes, dashboard request count and JSON bytes) in `quickstart.md`

## Dependencies

Phase 1 → Phases 2-5 in order (shared files); Phase 6 independent; Phase 7 last.

## Phase 8: Convergence

- [X] T023 Keep the importer list's loaded rows when a background refetch fails, in `packages/frontend/src/ux/app/importers/index.tsx` per edge case "failed background refresh" (partial)
- [X] T024 Never show "nothing needs attention" for a page past the end while it is being clamped, in `packages/frontend/src/ux/app/attention.tsx` per edge case "page past the end" (partial)
- [X] T025 Offer `OFFLINE_AGENT` and `CREDENTIAL_EXPIRING` kind filter options to ADMIN only, in `packages/frontend/src/ux/app/attention.tsx` per FR-001 (partial)
- [X] T026 Say in FR-016 of `specs/119-dashboard-attention-loading/spec.md` that auth pages and the settings frame stay eager, per research D5 (contradicts)

## Phase 9: Review

- [X] T027 Dashboard, sidebar and importer list refresh after mutations: invalidate `["dashboard"]` on every successful mutation (`packages/frontend/src/app.tsx`), and the importer-config list after "Run now" (`api/hooks/importers.ts`) (code-review: spec)
- [X] T028 `sort=latest` keeps rows without a time last in both orders, in `packages/backend/src/services/attention-service.ts` (code-review: spec)
- [X] T029 A merged row's `at` is the newest time across its reasons (FR-010), in `attention-service.ts`; update `data-model.md`, and say there that a library with failing instances still raises a row (code-review: spec)
- [X] T030 `getSource` derives freshness for one Source without scanning all Sources, in `packages/backend/src/services/importer-source-service.ts` / `freshness-service.ts` (code-review: standards)
- [X] T031 Note in `docs/openapi.yaml` that `agentName` on run rows is ADMIN only; merge the duplicate imports in `ux-shell.tsx` and `api/types.ts` (code-review: standards)
- [X] T032 State in `spec.md` that recent activity stays an ADMIN-only panel (spec 117), so FR-001's common layout covers attention, gaps and inventory (code-review: spec)
