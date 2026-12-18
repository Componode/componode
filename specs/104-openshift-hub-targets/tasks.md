# Tasks: Hub-Managed OpenShift Targets

**Input**: `/specs/104-openshift-hub-targets/` (plan, spec, research R1–R8, data-model, contracts, quickstart)

**Tests**: Included — test-first (constitution VI): each story's failing tests precede implementation. Importer tests exercise `validateDiscoveredAsset`. Playwright coverage is a task (AGENTS.md).

**Organization**: US1 = registry CRUD (admin), US2 = import through a target, US3 = test/disable, US4 = delete + audit, US5 = no regression.

## Format: `[ID] [P?] [Story] Description`

Paths: core `packages/core/`, importer `packages/importer-openshift/`, backend `packages/backend/`, frontend `packages/frontend/`. **Encoding warning**: `packages/importer-openshift/src/importer.ts` has non-UTF-8 bytes — edit with a byte-safe Python read/replace/write (`errors="surrogateescape"`, preserve line endings); check `git diff --stat`.

---

## Phase 1: Setup

- [x] T001 Read `packages/backend/test/integration/docker-targets.test.ts`, `packages/frontend/src/test/unit/importer-form-docker-target.test.tsx` and `packages/agent/src/executor.ts:128-150`; record in `research.md` R9 the test helpers to extend and confirm the Agent executor/handshake ignores an absent optional target key
- [x] T002 Locate every `docker_target` audit entity-type registration (`packages/backend/src/services/audit-query-service.ts`, `packages/frontend/src/ux/lib/entity-type-labels.ts`, core audit types) and every `targetRefKey` consumer (`import-run-service.ts:1256,1312,1683`, `credential-service.ts:513`, `remote-run-service.ts:1155`, `importer-form.tsx:153`); record the list in `research.md` R10

---

## Phase 2: Foundational (blocks all stories)

- [x] T003 [P] `packages/core/test/` — failing tests: `HUB_TARGET_KINDS` is `["DOCKER","OPENSHIFT"]`; `createOpenshiftTargetSchema` is strict, requires `targetId` (trimmed, 1–200), `label` (trimmed, 1–100), optional `description` (≤1000), `profile`; `updateOpenshiftTargetSchema` accepts only `label`/`description`; `testOpenshiftTargetSchema` requires `configId` uuid; `listOpenshiftTargetsQuerySchema` sorts `name|targetId|enabled|createdAt`; manifest type accepts `targetKind`/`targetRefOptional`
- [x] T004 `packages/core/src/schemas/openshift-target.ts` (+ export in `packages/core/src/index.ts`), `packages/core/src/schemas/docker-target.ts` (export `HUB_TARGET_KINDS`), `packages/core/src/importer-registry.ts` (`targetKind?: "DOCKER"|"OPENSHIFT"`, `targetRefOptional?: boolean` with doc comments) — make T003 pass; add `openshift_target` to the core audit entity-type list found in T002
- [x] T005 [P] `packages/backend/test/` — failing migration test for 041: `kind` column exists NOT NULL default `'DOCKER'`, CHECK rejects other values, existing Docker rows backfill to `DOCKER`, `docker_targets_kind_idx` exists, down-migration throws while an `OPENSHIFT` row exists and otherwise drops column and index
- [x] T006 `packages/backend/src/db/migrations/041_hub_targets_kind.ts` (CHECK generated from `HUB_TARGET_KINDS` with `sql.lit`, no native enum) and `packages/backend/src/db/types.ts` (`DockerTargetRow.kind`); run `pnpm --filter @componode/backend docs:schema` to regenerate schema docs
- [x] T007 [P] `packages/importer-openshift/test/target-profile.test.ts` — failing tests: `openshiftTargetProfileSchema` is strict `{endpoint}`; accepts `https://api.c.example:6443`; rejects http, userinfo, query, fragment, empty, >2048 chars, extra keys
- [x] T008 `packages/importer-openshift/src/target-profile.ts` — `openshiftTargetProfileSchema` (reuse `isSafeEndpoint` moved out of `config.ts` into a shared export); make T007 pass
- [x] T009 Refactor `packages/backend/src/services/docker-target-service.ts` into kind-parameterised `packages/backend/src/services/hub-target-service.ts` (list/get/create/update/enable/disable/delete/test/resolve; every query filtered by `kind`; `validateProfile(kind, profile)` uses `getManifest(kind === "DOCKER" ? "docker" : "openshift").targetProfileSchema`; cancel/in-use queries select `importerName` by kind) and keep `docker-target-service.ts` as a thin `DOCKER`-kind wrapper with unchanged exported names/signatures; existing `docker-targets.test.ts` and `docker-import.test.ts` MUST pass unchanged
- [x] T010 Generalise manifest-driven target resolution in `packages/backend/src/services/import-run-service.ts` (`:1256` block and `:1683` dispatch gate), `packages/backend/src/services/credential-service.ts:513`: resolve by `manifest.targetKind ?? "DOCKER"`, skip when `targetRefOptional` and `scope[targetRefKey]` is absent, replace the `importerName === "docker"` dispatch gate with "manifest declares `targetRefKey` and the key is present (or not optional)"; Docker behavior unchanged

**Checkpoint**: Docker suites green; migration applied; core/importer schemas exist.

---

## Phase 3: User Story 1 — Administrator registers a cluster (P1) 🎯 MVP

**Goal**: ADMIN can create/list/view/edit OpenShift targets; non-admins refused.
**Independent Test**: create an OpenShift target, list it with kind, edit its label; Docker targets unaffected.

- [x] T011 [P] [US1] `packages/backend/test/integration/openshift-targets.test.ts` — failing tests: create 201 with `kind: "OPENSHIFT"` enabled; http/userinfo/malformed endpoint → 400 `VALIDATION_FAILED`; duplicate `targetId` (also across a Docker target) → 409 `CONFLICT`; PATCH only label/description, unknown field rejected; GET list paginates/sorts/searches and excludes Docker rows; `/docker-targets` list excludes OpenShift rows and `GET /docker-targets/:id` of an OpenShift row → 404 `TARGET_NOT_FOUND`; non-ADMIN → 403 on every verb; unauthenticated → 401
- [x] T012 [US1] `packages/backend/src/services/openshift-target-service.ts` + `packages/backend/src/routes/openshift-targets.ts` (`GET/POST /openshift-targets`, `GET/PATCH /openshift-targets/:id`; permissions `importer:target:read|create|update`; Zod strict via core schemas, `validationFailed` helper); register in `packages/backend/src/app.ts`; detail response adds `usage: {configCount}` (count of `importer_configs` with `importerName='openshift'` and `scope->>'targetId'` = selector, parameterised Kysely, no `sql.raw`); make T011 pass
- [x] T013 [US1] `docs/openapi.yaml` — add the `/openshift-targets` paths and `OpenshiftTarget` schema, add additive `kind` to the Docker target schema, set `x-permission` per verb; run `pnpm --filter @componode/backend docs:api` and fix `packages/backend/test/unit/api-docs-contract.test.ts` expectations
- [x] T014 [P] [US1] `packages/frontend/src/test/unit/openshift-targets-ui.test.tsx` — failing tests: targets list shows a kind switch (Docker | OpenShift) and the OpenShift list renders label, targetId, endpoint, status; create form validates https endpoint client-side and posts `{targetId,label,description,profile:{endpoint}}`; detail edits only label/description; management buttons hidden for non-ADMIN
- [x] T015 [US1] `packages/frontend/src/api/hooks/openshift-targets.ts` (list/get/create/update/enable/disable/test/delete hooks mirroring `docker-targets.ts`), kind switch on `packages/frontend/src/ux/app/docker-targets/index.tsx`, `new.tsx`, `$id.tsx` (and `nav.ts`/`routes.tsx` label "Targets"), `packages/frontend/src/api/types.ts` (`OpenshiftTarget`, `DockerTarget.kind`); copy follows `CONTEXT.md` vocabulary; make T014 pass
- [x] T016 [P] [US1] `playwright/tests/importers/openshift-targets.spec.ts` — create, list-with-kind, edit label, invalid endpoint, non-admin has no controls

**Checkpoint**: US1 independently demonstrable.

---

## Phase 4: User Story 2 — Import through a selected target (P1)

**Goal**: an OpenShift config selects a target; Hub runs connect only to its endpoint; Source unchanged.
**Independent Test**: config with `scope.targetId` + STORED `token` runs against the stub cluster with the same Source as an address-carrying config.

- [x] T017 [P] [US2] `packages/importer-openshift/test/config.test.ts` — failing tests: `endpoint` XOR `targetId` (both → error on path `targetId`, neither → error); `targetId` trimmed 1–200; unknown keys still rejected; existing configs still parse
- [x] T018 [P] [US2] `packages/importer-openshift/test/importer.test.ts` + `test-secrets.test.ts` — failing tests: with `targetId`, `context.resolveTarget(targetId)` is called exactly once and the client base URL is the profile endpoint; no `resolveTarget` call when `endpoint` is set; Source identity fallback uses the canonical resolved endpoint; `testSecrets(secrets, config, profile)` uses `config.endpoint ?? profile.endpoint`; assets pass `validateDiscoveredAsset`; resolved-target 401/redirect cases never send the token elsewhere
- [x] T019 [US2] `packages/importer-openshift/src/config.ts` (`endpoint` optional, `targetId` added, exactly-one refine on both `openshiftConfigBase` consumers; keep `.strict()`), `packages/importer-openshift/src/importer.ts` (endpoint resolution via `context.resolveTarget`; `testSecrets` third parameter), `packages/importer-openshift/src/manifest.ts` (`targetRefKey: "targetId"`, `targetKind: "OPENSHIFT"`, `targetRefOptional: true`, `targetProfileSchema: openshiftTargetProfileSchema`, version `1.7.0`, update the header comment); make T017/T018 pass (byte-safe edit of `importer.ts`)
- [x] T020 [P] [US2] `packages/backend/test/integration/openshift-target-config.test.ts` — failing tests: create/update config with `targetId` succeeds with STORED credential holding `token`; missing token → 400 `CREDENTIAL_MISSING_KEY`; unknown target → 404 `TARGET_NOT_FOUND`; disabled → 409 `TARGET_DISABLED`; Docker target selected by an OpenShift config → 404 `TARGET_NOT_FOUND` (and vice-versa for Docker configs); `endpoint`+`targetId` → 400; Agent-bound config with `targetId` → 400; switching executor clears `targetId` and credential selections; run on Hub connects only to the target endpoint and reports the same Source as an address-carrying config (no duplicates, nothing retired); disabled-at-dispatch → run FAILED `errorType TARGET_DISABLED`
- [x] T021 [US2] `packages/backend/src/services/importer-config-service.ts` (`assertHubOpenshiftConfig` mirroring `assertHubDockerConfig`: skip when `scope.targetId` absent; kind-check, enabled-check, `token` coverage via `STORED` `keyHints`; call on create (`:423`) and update (`:550`) when `!agentId`; reject `targetId` when `agentId`; clear on executor switch), `packages/backend/src/services/hub-target-service.ts` (`resolveHubTargetProfile(targetId, executor, kind)` throws `TARGET_NOT_FOUND` on kind mismatch); make T020 pass
- [x] T022 [P] [US2] `packages/frontend/src/test/unit/importer-form-openshift-target.test.tsx` — failing tests: OpenShift form shows a "Connection" choice (Hub target | API address); target picker lists only enabled OpenShift targets; empty list shows guidance and keeps the address option; selecting a target clears `endpoint` and vice-versa; submit sends exactly one; no secret values rendered
- [x] T023 [US2] `packages/frontend/src/ux/components/importers/importer-form.tsx` (generalise the Docker-only `targetRefKey` handling at `:153`/`:442`/`:743` to `manifest.targetKind`; optional-target UI for `targetRefOptional`), `packages/frontend/src/ux/app/importers/new.tsx` and `$id.edit.tsx` (load OpenShift targets), `packages/frontend/src/api/types.ts` (`ImporterManifest.targetKind/targetRefOptional`); make T022 pass
- [x] T024 [P] [US2] `playwright/tests/importers/openshift-target-import.spec.ts` — create target + config via the picker with a stored credential against the stub cluster, run, assert components appear; move an address config onto a target and assert no duplicate Source

**Checkpoint**: US1 + US2 deliver the MVP.

---

## Phase 5: User Story 3 — Test and disable safely (P2)

**Goal**: sanitized read-only test; disable cancels runs with neutral reason.
**Independent Test**: test good/bad credentials; disable during a run.

- [x] T025 [P] [US3] `packages/backend/test/integration/openshift-targets.test.ts` (extend) — failing tests: `POST /openshift-targets/:id/test` with `configId` → `{ok:true}` only `GET /version` requested; 401 token → sanitized `error` without token/cert/path; unreachable/untrusted cert sanitized; missing/foreign `configId` → `{ok:false,error:"TARGET_RESOLUTION_FAILED"}`; disabled → `TARGET_DISABLED`; disable cancels an active Hub run with `cancelReason TARGET_DISABLED` and aborts an in-flight test; enable restores; re-dispatch after disable records `errorType TARGET_DISABLED`; test endpoint requires `importer:target:test`
- [x] T026 [US3] `packages/backend/src/services/hub-target-service.ts` + `openshift-target-service.ts` + `routes/openshift-targets.ts` (`POST …/enable|disable|test`; test uses config's STORED `token`/`caCert` with `getImporter("openshift").testSecrets(secrets, scope, profile)`; shared `activeTests` map keyed by kind+targetId; cancellation query selects `importerName="openshift"`); make T025 pass
- [x] T027 [P] [US3] `packages/frontend/src/test/unit/openshift-targets-ui.test.tsx` (extend) — failing tests: detail Test action (config picker), enable/disable with confirm, neutral "cancelled — target disabled" text in run history
- [x] T028 [US3] `packages/frontend/src/ux/app/docker-targets/$id.tsx` (test/enable/disable for OpenShift kind) and the run-history cancel-reason rendering (reuse existing `TARGET_DISABLED` copy); make T027 pass
- [x] T029 [P] [US3] `playwright/tests/importers/openshift-targets.spec.ts` (extend) — test success/failure and disable-cancels-run flows
- [x] T030 [US3] `docs/openapi.yaml` — add `…/enable|disable|test` paths; `pnpm --filter @componode/backend docs:api`

---

## Phase 6: User Story 4 — Safe deletion and audit (P2)

**Goal**: in-use delete refused; every action audited without secrets.
**Independent Test**: delete unreferenced (204) vs referenced (409); Activity feed entries.

- [x] T031 [P] [US4] `packages/backend/test/integration/openshift-targets.test.ts` (extend) — failing tests: delete referenced → 409 `TARGET_IN_USE`, unreferenced → 204; audit entries `openshift_target` `created|updated|enabled|disabled|tested|deleted` with `{targetId,label,profile}` and no `token`/`caCert`/credential payloads; audit query filters `entityType=openshift_target`
- [x] T032 [US4] `hub-target-service.ts`, `routes/openshift-targets.ts` (`DELETE`, `importer:target:delete`), `packages/backend/src/services/audit-query-service.ts` and `packages/frontend/src/ux/lib/entity-type-labels.ts` (label "OpenShift target"); `docs/openapi.yaml` DELETE path; make T031 pass
- [x] T033 [P] [US4] `packages/frontend/src/test/unit/openshift-targets-ui.test.tsx` (extend) + `playwright/tests/importers/openshift-targets.spec.ts` (extend) — referenced-delete refusal message, Activity feed entry visible
- [x] T034 [US4] `packages/frontend/src/ux/app/docker-targets/$id.tsx` — delete flow and "used by N configurations" usage list for OpenShift targets; make T033 pass

---

## Phase 7: User Story 5 — No regression (P2)

- [x] T035 [P] [US5] `packages/backend/test/integration/openshift-target-regression.test.ts` — an existing address-carrying OpenShift config runs unchanged with no `resolveTarget` call; an Agent-bound OpenShift config never consults the registry (handshake/`remote-run-service` preflight ignores absent optional key); Docker create/list/test/disable/delete unchanged; Docker config cannot select an OpenShift target
- [x] T036 [US5] `packages/agent/src/executor.ts` and `packages/agent/src/client.ts`, `packages/backend/src/services/remote-run-service.ts:1155` — honor `manifest.targetRefOptional` (absent key → no preflight, no NACK; present key on an Agent run → rejected at save by T021); `packages/agent/test/openshift-executor.test.ts` extended; make T035 pass
- [x] T037 [P] [US5] Run unchanged: `pnpm --filter @componode/backend test -- docker-targets docker-import`, `pnpm --filter @componode/importer-docker test`, `pnpm --filter @componode/agent test`, and the importer-openshift suite; fix only regressions introduced by this change

---

## Phase 8: Polish & cross-cutting

- [x] T038 [P] ADRs: `researches/adrs/ADR-122-docker-hub-execution.md` Amendment 2 (kind discriminator on `docker_targets`, per-kind API, additive `kind` on the Docker payload, historical table name); `researches/adrs/ADR-138-openshift-importer.md` Amendment 9 (optional Hub-managed target alternative to config-carried endpoint, `targetRefOptional`/`targetKind`, one-connection-source rule; amends Amendment 1 item 1); add `**Amended by ADR-138 A9**` back-pointer to ADR-122 and `**Amended by ADR-122 A2**` to ADR-138; amend ADR-056 (manifest fields) and ADR-052 (audit `openshift_target`) with back-pointers; update `researches/architecture-decisions.md` amends lists
- [x] T039 [P] Docs: `docs/importers/openshift.md` (remove "Not imported yet / follow-up" line; add "Using a Hub-managed target" section: admin registers target, credentials needed (`token`, `caCert`), config fields `targetId` vs `endpoint`, disabling behavior, common failures `TARGET_DISABLED`/`TARGET_IN_USE`/`CREDENTIAL_MISSING_KEY`), `docs/credentials-and-access.md`, `docs/deployment.md` (Administration → Targets), `docs/using-the-catalog.md` if the nav label changed, `docs-site/.vitepress/config.ts` only if a page is added; run `pnpm --filter @componode/backend docs:importers` and `docs:api`, `docs:schema`
- [x] T040 `.changeset/openshift-hub-targets.md` (minor: `@componode/core`, `@componode/importer-openshift`, `@componode/backend`, `@componode/frontend`, `@componode/agent` if touched); `docs/roadmap.md` — add `104-openshift-hub-targets` under **Shipped** and remove Next item 3 (revise Next); `specs/104-openshift-hub-targets/spec.md` Status `Draft` → `Shipped` in the ship commit
- [x] T041 Documentation impact gate: run `pnpm --filter @componode/backend docs:oracle:check docs:api:check docs:importers:check docs:schema:check docs:sidebar:check`
- [ ] T042 Full verification for changed packages: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`; run `cd playwright && pnpm e2e --grep "openshift"` and record results in the PR body

---

## Dependencies & Execution Order

- Phase 1 → Phase 2 (T003–T010 block everything). Within Phase 2: T003→T004; T005→T006; T007→T008; T009 needs T004+T006; T010 needs T009.
- US1 (T011–T016) needs Phase 2. US2 (T017–T024) needs T008, T010 and US1's service/routes (T012). US3 needs US2 (T021 config path) for `configId` tests; US4 needs US1; US5 may start after T010 but finishes after US2.
- Phase 8 last; T038/T039 may start once contracts settle (after US2).
- Test tasks precede their implementation tasks within each story.

## Parallel opportunities

- Phase 2: T003, T005, T007 in parallel.
- US2: T017, T018, T020, T022 in parallel (different files); T016/T024/T029 Playwright specs in parallel with unit work once routes exist.
- Phase 8: T038, T039 in parallel.

## Implementation strategy

MVP = Phase 1–2 + US1 + US2 (register a target, import through it). Then US3 (operability), US4 (delete/audit), US5 (regression proof), then polish. Commit per phase; Docker suites must stay green at every checkpoint.

## Phase 9: Convergence

- [x] T043 Show which importer configurations reference an OpenShift target: extend `GET /openshift-targets/{id}` `usage` with `configs: [{id, label}]` (bounded, e.g. 50) in `packages/backend/src/services/hub-target-service.ts`, `docs/openapi.yaml`, core schema, and list them (linked) on `packages/frontend/src/ux/app/openshift-targets/$id.tsx`, with a backend and a frontend test; the `docs/importers/openshift.md` claim then holds per FR-020 (partial)
  - Resolution: the detail page already lists the referencing configurations (Hub-bound configs with a matching `targetId`; Agent configs cannot carry `targetId`), so no API change was needed; no further work.
