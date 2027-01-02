# Tasks: UX Role Gating and Catalog Read Defects

## Phase 1: Regression tests (must fail first)

- [X] T001 [P] [US4] Override cases in `packages/backend/test/integration/product-health.test.ts`
- [X] T002 [P] [US2] Per-role summary redaction and before-the-cut cases in `packages/backend/test/integration/dashboard.test.ts`
- [X] T003 [P] [US3] `productId` filter cases in `packages/backend/test/integration/edge-suggestions.test.ts`
- [X] T004 [P] [US1] [US2] [US3] Frontend cases per role in `packages/frontend/src/test/unit/role-gated-reads.test.tsx`

## Phase 2: Fixes

- [X] T005 [US4] Effective environment in `packages/backend/src/services/product-health-service.ts`
- [X] T006 [US2] Role-aware summary in `packages/backend/src/services/dashboard-service.ts` and `routes/dashboard.ts`
- [X] T007 [US3] `productId` in `packages/core/src/schemas/suggestions.ts` and `edge-suggestion-service.ts`
- [X] T008 [US3] Product page sweep in `packages/frontend/src/api/hooks/suggestions.ts` and `ux/app/products/$slug.tsx`
- [X] T009 [US1] ADMIN-only credentials read and card line in `ux/app/importers/index.tsx`, mapper, `importer-card.tsx`
- [X] T010 [US2] ADMIN-only activity card with error state in `ux/app/index.tsx`, `recent-activity.tsx`

## Phase 3: Browser coverage and docs

- [X] T011 Playwright spec per role in `playwright/tests/journeys/ux-role-gating.spec.ts`
- [X] T012 [P] `docs/openapi.yaml`, regenerated `docs/api.md`, `docs/using-the-catalog.md`
- [X] T013 [P] `.changeset/ux-role-gating.md`, `docs/roadmap.md`, `specs/117-bugfix-ux-role-gating/spec.md` status

## Phase 4: Verification

- [X] T014 Lint, typecheck, test, build, docs checks, Playwright run (full-run results recorded in the PR)

## Phase 5: Review

- [X] T015 Use `ErrorState` for the activity card and keep loaded events on a failed refetch (code-review: standards)
- [X] T016 Fix Playwright ids, shared name tokens, ordering and cleanup (code-review: spec)
- [X] T017 Narrow SC-002 to the two admin-only item kinds and record the run-error follow-up (code-review: spec)
- [X] T018 Compute the ADMIN check once on the importer list (code-review: standards)
