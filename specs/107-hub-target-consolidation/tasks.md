# Tasks: Hub Target Registry Generalisation

**Input**: `/specs/107-hub-target-consolidation/` (spec, plan, research, data-model, contracts, quickstart); ADR-139
**Tests**: Required (constitution VI): failing test first in each story; Playwright per AGENTS.md.

## Format: `- [ ] T### [P?] [US?] Description with file path`

## Phase 1: Setup

- [x] T001 Confirm branch `107-hub-target-consolidation` and `.specify/feature.json`; record a green baseline: `pnpm --filter @componode/core test`, backend `vitest run test/unit test/integration/docker-targets.test.ts test/integration/openshift-targets.test.ts test/integration/hub-targets-kind-migration.test.ts`, frontend `pnpm test`.

## Phase 2: Foundational (core registry, rename, shared service) — blocks all stories

- [x] T002 [P] Write failing tests `packages/core/test/hub-target-kind.test.ts`: built-in specs for DOCKER (`docker_target`, slug `docker`, `testRequiresConfig:false`, `probe:true`) and OPENSHIFT (`openshift_target`, slug `openshift`, `testRequiresConfig:true`, `probe:false`); `getHubTargetKindSpec`, `isHubTargetKind`, `registerHubTargetKind` (adds a fixture kind, idempotent for an identical spec, rejects a conflicting duplicate and a non-UPPER_SNAKE kind); `HUB_TARGET_KINDS` still lists the built-ins.
- [x] T003 Implement the registry in `packages/core/src/constants/hub-target-kind.ts` (`HubTargetKindSpec`, built-ins, `getHubTargetKindSpecs`, `getHubTargetKindSpec`, `isHubTargetKind`, `registerHubTargetKind`; `HubTargetKind` becomes `(typeof HUB_TARGET_KINDS)[number] | (string & {})`); export from `packages/core/src/index.ts`; make `HUB_TARGET_KIND_LABEL` and `manifestTargetKind` in `packages/core/src/importer-target-ref.ts` read the registry; widen `ImporterManifest.targetKind` to `string` and add `targetAlternativeKey?: string` in `packages/core/src/importer-registry.ts`.
- [x] T004 [P] Write failing tests `packages/core/test/hub-target-schemas.test.ts` for the generic schemas: `createHubTargetSchema` (requires a registered `kind`, strict, rejects unknown kind), `updateHubTargetSchema`, `testHubTargetSchema` (`configId` optional uuid, strict), `probeHubTargetSchema` (`kind`, `profile`, `secrets` xor `credentialId`, 64 KB cap as in the Docker probe).
- [x] T005 Implement the generic schemas in `packages/core/src/schemas/hub-target.ts` (per-kind schemas in `docker-target.ts`/`openshift-target.ts` stay for the aliases) and export them plus `HubTarget`/`HubTargetKindInfo` types from `packages/core/src/index.ts`.
- [x] T006 [P] Write failing migration test `packages/backend/test/integration/hub-targets-rename-migration.test.ts`: migrate to 041 with a Docker and an OpenShift target row and a config referencing each, apply 042, assert rows/IDs/timestamps preserved, `hub_targets` exists and `docker_targets` does not, constraint and index names match `data-model.md` (`pg_constraint`, `pg_indexes`), kind CHECK still rejects an unknown kind, `down` restores the old names with data intact (follow the existing `hub-targets-kind-migration.test.ts` pattern).
- [x] T007 Add migration `packages/backend/src/db/migrations/042_hub_targets_rename.ts` (reversible `ALTER TABLE … RENAME TO`, `RENAME CONSTRAINT`, `ALTER INDEX … RENAME TO`, via Kysely schema API / parameter-free DDL — no `sql.raw` of user input) and register it with the migration list; rename `docker_targets` → `hub_targets` and `DockerTargetRow` → `HubTargetRow` in `packages/backend/src/db/types.ts`; fix `hub-targets-kind-migration.test.ts` to migrate only to 041.
- [x] T008 Rename every `docker_targets` reference to `hub_targets` in `packages/backend/src/services/hub-target-service.ts` (queries, `SORT_COLUMNS`, comments) and `packages/backend/src/services/audit-query-service.ts` (name lookup table, type union); replace `KINDS` with the core registry (`getHubTargetKindSpec`); update backend tests that query the table (`config-agent-binding.test.ts`, `docker-import.test.ts`, `docker-targets.test.ts`, `openshift-targets.test.ts`); run the existing target suites green.
- [x] T009 [P] Update non-code references to the table name: `docs/architecture.md`, `playwright/data/table-coverage.ts`, `playwright/data/fixture-matrix.md`, `playwright/research/repository-facts.md`; regenerate schema docs (`pnpm --filter @componode/backend docs:schema`).

**Checkpoint**: backend + core suites green with the renamed table and the registry in place; no behavior change yet.

## Phase 3: User Story 1 — Existing workflows unchanged (P1) 🎯 MVP

**Goal**: aliases keep identical behavior over shared code; facades gone; data safe.
**Independent Test**: existing Docker/OpenShift target suites (API/UI/e2e) pass; upgrade test from T006 passes.

- [x] T010 [P] [US1] Write failing alias-parity tests `packages/backend/test/integration/target-alias-parity.test.ts`: for each of Docker and OpenShift, per-kind create/list/get/patch/enable/disable/test/delete return the same shapes as before (Docker detail has no `usage`; OpenShift detail has `usage.configCount`; Docker test body optional, OpenShift requires `configId`), cross-kind isolation (a Docker target is 404 on `/openshift-targets/:id` and vice versa), RBAC (viewer/editor 403, anonymous 401), and `POST /docker-targets/probe` validation outcome.
- [x] T011 [US1] Add the shared route factory `registerKindAliasRoutes(app, kind, opts)` in `packages/backend/src/routes/target-route-helpers.ts` (per-kind Zod schemas, `includeUsage`, optional `probe`), and rewrite `packages/backend/src/routes/docker-targets.ts` and `packages/backend/src/routes/openshift-targets.ts` to thin registrations over it, calling `hub-target-service` directly with a fixed kind (probe → generic `probeTarget`); keep every path, permission and message.
- [x] T012 [US1] Move the Docker probe into `hub-target-service.ts` as `probeTarget(kind, input)` (capability-gated by `getHubTargetKindSpec(kind).capabilities.probe`, `400 VALIDATION_FAILED` otherwise), preserving the exact behavior of `probeDockerTarget` (no rows, no audit).
- [x] T013 [US1] Delete `packages/backend/src/services/docker-target-service.ts` and `packages/backend/src/services/openshift-target-service.ts`; repoint `import-run-service.ts`, `credential-service.ts`, `importer-config-service.ts` to `hub-target-service` (`resolveHubTargetProfile(kind, targetId, executor)` argument order, `profileSecretKeys`); update `packages/backend/test/integration/auto-component-groups.test.ts` and `packages/backend/test/unit/docker-targets.test.ts` (module mocks/imports) accordingly.
- [x] T014 [US1] Run the full backend target-related suites (`docker-targets`, `openshift-targets`, `openshift-target-config`, `openshift-mandatory-target`, `docker-import`, `hub-targets-*`, `credential-test-remote`, `remote-run`, `api-docs-contract`) and fix regressions.

**Checkpoint**: US1 complete — alias behavior proven unchanged.

## Phase 4: User Story 3 — New kind with no code outside its definition (P1)

**Goal**: generic save-time check, metadata endpoint, generic API, fixture kind proof (placed before US2 UI because the UI depends on the generic API).
**Independent Test**: fixture-kind lifecycle test passes through `/hub-targets`.

- [x] T015 [P] [US3] Write failing tests `packages/backend/test/integration/hub-targets-generic-api.test.ts` for the contract in `contracts/hub-targets-api.md`: `GET /hub-targets/kinds` (built-ins with capabilities and a JSON-Schema `profileSchema`), `POST /hub-targets` (each built-in kind, invalid profile, unknown kind, duplicate `targetId` across kinds → `409 CONFLICT`), `GET /:id` with `usage`, `PATCH`, `enable`/`disable` (disable cancels active Hub runs as today), `test` (OpenShift without `configId` → `TARGET_RESOLUTION_FAILED` result; Docker without config works), `DELETE` (`TARGET_IN_USE`), `POST /probe` (Docker ok; OpenShift refused), RBAC matrix, audit entries named per kind (`docker_target`, `openshift_target`), and that created targets appear through the matching alias.
- [x] T016 [US3] Implement the generic routes in `packages/backend/src/routes/hub-targets.ts` (`/hub-targets/kinds` and `/hub-targets/probe` registered before `/:id`), `listKinds()` in `hub-target-service.ts` (profile JSON Schema via `z.toJSONSchema` of the importer manifest's `targetProfileSchema`), and generic create/get-with-usage using the core registry; keep the existing list handler unchanged.
- [x] T017 [P] [US3] Write failing tests `packages/backend/test/integration/hub-target-config-check.test.ts` for `assertHubTargetConfig`: Docker (target required → `400 VALIDATION_FAILED` when `targetId` is not a string; missing/disabled/wrong-kind target errors; credentials must cover the profile `*Key` refs) and OpenShift (absent optional `targetId` passes; `token` required in linked stored credentials → `CREDENTIAL_MISSING_KEY`), outcomes identical to the old per-kind functions.
- [x] T018 [US3] Implement `assertHubTargetConfig(importerName, scope, credentialIds, executor)` in `hub-target-service.ts` (kind from manifest `targetKind`; required keys = manifest required `secrets` ∪ profile `*Key` refs; optional reference may be absent) and replace `assertHubDockerConfig`/`assertHubOpenshiftConfig` call sites in `importer-config-service.ts`.
- [x] T019 [P] [US3] Write the fixture-kind proof `packages/backend/test/integration/hub-targets-fixture-kind.test.ts`: register a `TEST_FIXTURE` kind with `registerHubTargetKind`, mock `importer-registry` so a `test-fixture` manifest declares `targetKind`, a Zod `targetProfileSchema` with a `*Key` field, and a fake importer `testSecrets`; helper widens the `hub_targets_kind_check` constraint on the test DB (stand-in for a real kind's migration); assert the full lifecycle through `/hub-targets` (create, list incl. `kind` filter, get, patch, enable, disable, test, delete), audit entries `test_fixture_target`, an importer configuration selecting the target passes `assertHubTargetConfig` and blocks delete (`TARGET_IN_USE`), and that no production file was needed for the kind (assert the alias paths do not exist for it).
- [x] T020 [US3] Fix whatever T019 reveals so a registered kind needs no other code (audit name lookup, `/hub-targets` kind filter schema, dispatch gate in `import-run-service.ts` using `manifestTargetKind`/registry labels, `credential-service.ts` target resolution).
- [x] T021 [US3] Update `docs/openapi.yaml` (add the `/hub-targets` operations and `/hub-targets/kinds`, mark `/docker-targets*` and `/openshift-targets*` as permanent aliases) and regenerate `docs/api.md` (`pnpm --filter @componode/backend docs:api`); ensure the ADR-104 route-contract test passes.

**Checkpoint**: backend complete; a new kind is a registry entry + manifest + migration.

## Phase 5: User Story 2 — One API and one admin UI (P1)

**Goal**: generic `/targets` pages with a schema-driven form and redirects; per-kind pages/hooks/forms deleted.
**Independent Test**: create each kind through the generic pages; old URLs redirect.

- [x] T022 [P] [US2] Write failing frontend tests: `packages/frontend/src/test/unit/hub-target-form.test.tsx` (form generated from a profile JSON Schema for OpenShift `{endpoint}` and for a fixture kind with a `*Key` field; Docker kind renders its override component; required/format validation), `hub-targets-pages.test.tsx` (list kind filter; `new` kind chooser then generated form; detail shows usage, enable/disable/test/delete; viewer cannot see admin pages), `target-redirects.test.tsx` (`/docker-targets`, `/docker-targets/:id`, `/docker-targets/new`, `/openshift-targets…` redirect to `/targets…`).
- [x] T023 [US2] Add `packages/frontend/src/api/hooks/hub-targets.ts` (kind-generic list/get/create/update/enable/disable/delete/test/probe over `/hub-targets`, `useHubTargetKinds`) and types (`HubTarget`, `HubTargetKindInfo`) in `packages/frontend/src/api/types.ts`; migrate remaining consumers of `hooks/docker-targets.ts`/`hooks/openshift-targets.ts` (importer pages, importer form, list adapters test `spec-068-list-adapters.test.ts`) to it.
- [x] T024 [US2] Add `packages/frontend/src/ux/components/admin/hub-target-form.tsx` (schema-driven field renderer reusing the importer form's JSON-Schema field mapping) and `packages/frontend/src/ux/components/admin/target-form-overrides.ts` (kind → override component; Docker override = the existing transport form moved from `docker-target-form.tsx`).
- [x] T025 [US2] Implement generic pages `packages/frontend/src/ux/app/targets/index.tsx` (extend: kind filter, link to `new`), `packages/frontend/src/ux/app/targets/new.tsx` (kind chooser from `useHubTargetKinds`, then the form, Docker probe button when the kind has the `probe` capability), `packages/frontend/src/ux/app/targets/$id.tsx` (detail, usage, enable/disable/test with config picker when `testRequiresConfig`, delete, edit label/description).
- [x] T026 [US2] Update `packages/frontend/src/routes.tsx`: register `targets/new` and `targets/:id`, and make `docker-targets`, `docker-targets/new`, `docker-targets/:id`, `openshift-targets`, `openshift-targets/new`, `openshift-targets/:id` redirect (`<Navigate replace>`) to the generic pages; keep ADMIN guard; update sidebar/nav links and any `ux("/docker-targets…")` usages.
- [x] T027 [US2] Delete `packages/frontend/src/ux/app/docker-targets/`, `packages/frontend/src/ux/app/openshift-targets/`, `packages/frontend/src/ux/components/admin/docker-target-form.tsx`, `openshift-target-form.tsx`, `target-kind-switch.tsx` (if unused), and `packages/frontend/src/api/hooks/docker-targets.ts`, `openshift-targets.ts`; update `openshift-targets-ui.test.tsx` and other tests that imported them.
- [x] T028 [US2] Make the fixture-kind frontend proof: in `hub-target-form.test.tsx`/`hub-targets-pages.test.tsx` register the fixture kind with `registerHubTargetKind` and a fake kinds response and assert the create flow works with no frontend production change.

## Phase 6: User Story 4 — Importer form without per-importer branches (P2)

- [x] T029 [P] [US4] Write failing tests in `packages/frontend/src/test/unit/importer-form-openshift-target.test.tsx` and `importer-form-docker-target.test.tsx`: the typed alternative field comes from `manifest.targetAlternativeKey` (OpenShift manifest declares `endpoint`; a fixture manifest declaring `host` offers `host`; a manifest without it offers none), kind labels come from the registry, existing OpenShift/Docker behavior unchanged.
- [x] T030 [US4] Add `targetAlternativeKey: "endpoint"` to `packages/importer-openshift/src/manifest.ts` (no version bump: the field is additive and Agents never read it, so existing Agents stay compatible; the importer routes already pass plain manifest fields through) and add `.meta({title, description})` to the profile schema so the generated form has a label; regenerate importer docs (`docs:importers`).
- [x] T031 [US4] Remove `TARGET_ALTERNATIVE_KEY` and the `targetKind === "OPENSHIFT"` branches from `packages/frontend/src/ux/components/importers/importer-form.tsx` (use `manifest.targetAlternativeKey` and registry labels); update `packages/frontend/src/api/types.ts` manifest typing.

## Phase 7: Documentation, Playwright, Polish

- [x] T032 [P] Add "Adding a target kind" to `docs/importer-development.md` (registry entry, manifest `targetKind`/`targetProfileSchema`/`targetAlternativeKey`, migration widening `hub_targets_kind_check`, tests: fixture-kind pattern, docs regeneration), and update `docs/importers/docker.md`, `docs/importers/openshift.md`, `docs/credentials-and-access.md`, `docs/architecture.md`, `docs/deployment.md` for the generic Targets page, canonical API and aliases; run `docs:sidebar:check` and `docs:oracle:check`.
- [x] T033 [P] Add Playwright coverage `playwright/tests/importers/hub-targets-generic.spec.ts` (+ extend existing `openshift-targets.spec.ts`/Docker target specs only for moved UI paths): generic API lifecycle for both kinds, `/targets` create via kind chooser, redirects from old UI paths, alias behavior parity, Docker probe via the generic page, RBAC.
- [x] T034 [P] Add changeset `.changeset/hub-target-consolidation.md` (`@componode/core`, `backend`, `frontend`, `importer-openshift`, `agent`: minor) and update `docs/roadmap.md` (Shipped `107-hub-target-consolidation`; remove the Hub target consolidation Next item; renumber).
- [x] T035 Run `pnpm lint && pnpm typecheck && pnpm test && pnpm build` for changed packages, all `docs:*:check` scripts, `pnpm e2e --grep "target"` in `playwright/`; fix failures. Flip `spec.md` Status to Shipped only in the ship commit.
- [x] T036 Walk `quickstart.md` against the implementation (including the migration up/down check) and fix drift.

## Dependencies & Order

- Phase 2 blocks everything: T002→T003, T004→T005, T006→T007→T008, T009 parallel.
- US1 (T010–T014) needs Phase 2. US3 (T015–T021) needs US1's shared service/route helpers (T011–T013). US2 UI (T022–T028) needs the generic API (T016) and the kinds endpoint. US4 (T029–T031) needs T003 and can run beside US2 but edits `importer-form.tsx`/`types.ts` (T023, T031 sequential).
- Tests precede implementation within each story.

## Parallel Examples

- Phase 2: T002 ‖ T004 ‖ T006 ‖ T009. US3 tests: T015 ‖ T017 ‖ T019. Docs: T032 ‖ T033 ‖ T034.

## Implementation Strategy

MVP = Phase 2 + US1 (rename + shared code, aliases proven identical). Then US3 (generic API and fixture proof), US2 (UI), US4 (importer form), docs/e2e. No behavior change for existing callers at any checkpoint.

## Notes

- Deviation from T030: the `importer-openshift` manifest stays at 1.8.0. `targetAlternativeKey` and the schema `meta` are additive and never read by Agents, so the lockstep handshake is unaffected.
- Playwright coverage lives in `playwright/tests/importers/hub-targets-generic.spec.ts` (T033).
- Converge/review passes were run inline (no sub-agents): no gaps found against spec, plan and tasks; no `sql.raw`, unsafe HTML, or leftover references to the deleted facades.
