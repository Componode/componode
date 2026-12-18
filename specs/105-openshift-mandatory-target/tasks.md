---

description: "Task list for OpenShift Mandatory Hub-Managed Target"
---

# Tasks: OpenShift Mandatory Hub-Managed Target

**Input**: Design documents from `/specs/105-openshift-mandatory-target/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/
**Tests**: Required (constitution VI, AGENTS.md): failing test first, then implementation; Playwright coverage included.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [x] T001 Confirm `.specify/feature.json` points at `specs/105-openshift-mandatory-target` and branch `105-openshift-mandatory-target`; record call sites in research.md R8: `settings-service.ts` (`DEFAULT_SETTINGS`, `updateSettings`), `importer-config-service.ts` (create at ~line 420, update at ~line 495, `assertHubOpenshiftConfig` calls), `routes/settings.ts`, `ux/app/settings/workspace.tsx`, `importer-form.tsx` connection mode, importer list/detail components, `docs/api.md` error table

## Phase 2: Foundational (blocks all stories)

- [x] T002 [P] Failing core test in `packages/core/test/schemas/settings-require-openshift-target.test.ts`: `updateSettingsSchema` accepts boolean `requireOpenshiftTarget`, rejects non-boolean and unknown keys
- [x] T003 [P] Add `requireOpenshiftTarget: z.boolean().optional()` to `updateSettingsSchema` in `packages/core/src/schemas/settings.ts` and `requireOpenshiftTarget: boolean` to `AppSettings` in `packages/core/src/contracts/app-settings.ts`
- [x] T004 [P] Add `TARGET_REQUIRED` to `ERROR_CODES` in `packages/core/src/constants/error-codes.ts` (core test asserting it exists); rebuild core (`npx tsc -p .` in `packages/core`) so backend tests see it
- [x] T005 Failing backend integration test `packages/backend/test/integration/openshift-mandatory-target-settings.test.ts`: default `false` in `GET /settings`; `PATCH /settings {requireOpenshiftTarget:true}` persists; audit row `settings`/`updated` carries `requireOpenshiftTargetPrevious` and `nonCompliantOpenshiftConfigs`; non-admin gets 403; unknown key rejected
- [x] T006 Add `requireOpenshiftTarget: false` to `DEFAULT_SETTINGS` and the audit extras (previous value + non-compliant count) in `updateSettings` in `packages/backend/src/services/settings-service.ts`; add `getRequireOpenshiftTarget(executor)` reading the `app_settings` row from the given executor (default false)
- [x] T007 Add `countNonCompliantOpenshiftConfigs(executor)` (Kysely count: `importerName='openshift'`, `agentId IS NULL`, `scope ->> 'endpoint' IS NOT NULL`; no `sql.raw`) and `assertOpenshiftTargetPolicy({ before, after }, executor)` to `packages/backend/src/services/openshift-target-service.ts` per `contracts/importer-config-enforcement.md` (throws 400 `TARGET_REQUIRED`)

**Checkpoint**: setting exists, is audited, policy function exists.

## Phase 3: User Story 1 — Administrator requires registered targets (P1)

- [x] T008 [US1] Failing integration tests `packages/backend/test/integration/openshift-mandatory-target-config.test.ts`: setting off → typed address accepted (unchanged); on → create with `endpoint` 400 `TARGET_REQUIRED`, create with `targetId` 201; update changing endpoint to another address 400; update switching to target 200; Agent→Hub switch with typed address 400
- [x] T009 [US1] Call `assertOpenshiftTargetPolicy` inside the save transaction of `createImporterConfig` and `updateImporterConfig` in `packages/backend/src/services/importer-config-service.ts` (OpenShift, effective `agentId` null; `before` = existing agentId + `scope.endpoint` on update), reading the setting via the transaction
- [x] T010 [P] [US1] `GET /api/v1/settings/importer-policy` in `packages/backend/src/routes/settings.ts` returning `{ policy: { requireOpenshiftTarget, nonCompliantConfigCount } }` (count 0 when off); route tests: admin 200, non-admin 403, anonymous 401
- [x] T011 [P] [US1] `docs/openapi.yaml` (CRLF-aware): `requireOpenshiftTarget` on `AppSettings`/PATCH body, `/settings/importer-policy`, `TARGET_REQUIRED` on the config create/update 400 description; run `pnpm docs:api`; register nothing new in `api-docs-contract.test.ts` (same route plugin) and confirm it passes

**Checkpoint**: API enforcement works; MVP.

## Phase 4: User Story 2 — Importer form guides users to targets (P2)

- [x] T012 [P] [US2] Failing frontend tests `packages/frontend/src/test/unit/importer-form-mandatory-target.test.tsx`: policy on → no typed-address option and explanatory note; no enabled target → "ask an administrator to register one"; policy off → both options as before; Agent-bound OpenShift form unchanged
- [x] T013 [US2] `useImporterPolicy()` in `packages/frontend/src/api/hooks/settings.ts`; extend `AppSettings` type in `packages/frontend/src/api/types.ts`
- [x] T014 [US2] Importer form (`packages/frontend/src/ux/components/importers/importer-form.tsx`): accept `requireOpenshiftTarget`; when on (OpenShift, Hub executor) hide the "Type the API address" option and show the note and empty-state; pass the value from `app/importers/new.tsx` and `$id.edit.tsx` (policy load failure never blocks the form)

## Phase 5: User Story 3 — Existing address-carrying configs stay visible and convertible (P2)

- [x] T015 [P] [US3] Failing backend test (in `openshift-mandatory-target-config.test.ts`): existing address config + setting turned on → still triggers and completes a run; label/schedule/enabled updates succeed; same-endpoint update succeeds; conversion to a target keeps the same Source and does not retire Components
- [x] T016 [P] [US3] Failing frontend tests: non-compliant config shows a flag in the importer list and detail; edit form shows the current address read-only with a warning plus the target picker; unrelated edit submits unchanged scope
- [x] T017 [US3] Importer list/detail flag "Typed address — not allowed by workspace policy" (derived from policy + `scope.endpoint` + `agentId`), and the edit-form conversion UX in `importer-form.tsx`
- [x] T018 [US3] Settings page Importers section: switch + non-compliant count + link to the importers list in `packages/frontend/src/ux/app/settings/workspace.tsx` (tests: toggling calls `PATCH /settings`; count shown; hint when no OpenShift target exists)

## Phase 6: User Story 4 — Audit and reversibility (P3)

- [x] T019 [P] [US4] Backend test: toggling on then off yields two Activity entries with actor, previous value and count; turning off restores typed-address saves and leaves existing configs byte-identical; viewer/editor cannot PATCH the setting
- [x] T020 [P] [US4] Playwright `playwright/tests/importers/openshift-mandatory-target.spec.ts` per `quickstart.md` (default off, turn on, refusal, grandfathered run, conversion keeps Source, Agent exemption, turn off, UI flag); role-matrix: non-admin `GET /settings/importer-policy` 403 in `playwright/tests/auth/role-matrix.spec.ts`

## Phase 7: Polish

- [x] T021 ADR-138 Amendment 10 (workspace policy; amends Amendment 9 item 1; `TARGET_REQUIRED`), back-pointers `**Amended by**` on ADR-138 A9 and ADR-071, update `researches/architecture-decisions.md`
- [x] T022 [P] Docs: `docs/importers/openshift.md` ("Requiring Hub-managed targets" section: setting, migration path from typed addresses, common failures `TARGET_REQUIRED`), `docs/credentials-and-access.md`, `docs/using-the-catalog.md` Settings mention, `docs/api.md` error table via `pnpm docs:api`; run `docs:importers`, `docs:schema`
- [x] T023 [P] `.changeset/openshift-mandatory-target.md` (minor: core, backend, frontend); `docs/roadmap.md`: add `105-openshift-mandatory-target` under Shipped and revise Next item 3 (Agent-local registry remains); flip `spec.md` Status to `Shipped` in the ship commit
- [x] T024 Documentation impact gate: `docs:oracle:check`, `docs:api:check`, `docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`
- [x] T025 Full verification for changed packages (core, backend, frontend): `pnpm lint && pnpm typecheck && pnpm test && pnpm build`; root `pnpm build`; `cd playwright && pnpm e2e --grep "mandatory|role matrix|admin journeys"`

## Dependencies & Execution Order

- Phase 2 blocks everything: T002→T003, T004 in parallel; T005→T006→T007.
- US1 (T008–T011) needs Phase 2; T010 and T011 parallel after T006.
- US2 (T012–T014) needs T010 (policy endpoint) and T003 types.
- US3 (T015–T018) needs US1 + T013; US4 needs US1.
- Polish last; T021–T023 parallel.

## Implementation Strategy

MVP = Phases 1–3 (setting + enforcement + policy read). Then US2 (form), US3 (visibility/conversion), US4 (audit/Playwright), then polish and verification.

## Phase 5: Review

- [x] T026 code-review: spec (MEDIUM) Warn on the workspace settings page when the policy is on and no enabled OpenShift target exists, with a unit test (`packages/frontend/src/ux/app/settings/workspace.tsx`)
- [x] T027 code-review: standards Read the audit "previous" value inside the save transaction before the upsert (`packages/backend/src/services/settings-service.ts`)
- [x] T028 code-review: spec (LOW) Count only non-empty typed endpoints so the derived count matches the save check and UI flag (`packages/backend/src/services/openshift-policy-service.ts`)

## Phase 6: Review (round 2)

- [x] T029 code-review: standards (judgement) Define "typed OpenShift address" once in core (`typedOpenshiftEndpoint`, `OPENSHIFT_IMPORTER_NAME`) and use it in the policy service, importer form and UI flag helper
- [x] T030 code-review: standards (judgement) Add `toOpenshiftConnection` in the policy service so the config service stops hand-building before/after shapes
- [x] T031 code-review: standards Re-indent the `workspace.tsx` fragment and the `connectionMode` ternary; group imports
- [x] T032 code-review: spec (LOW) Hold the new/edit importer form on a skeleton while the policy loads, falling back to unrestricted when the read fails, with a page test
- [x] T033 code-review: spec (LOW) Add tests: Agent to Hub switch with a target, update omitting scope, trailing-slash address change, concurrent toggles, and the core predicate
- [x] T034 code-review: spec (LOW) Reconcile FR-015 with research R7: ADR-138 Amendment 10 + back-pointers, no ADR-122 change (spec.md)
- [x] T035 code-review: standards (judgement) Gate the admin-only policy read on the admin role (no 403 toast for editors/viewers), skip the loading guard when disabled, and tidy the repeated setting guard in workspace.tsx
