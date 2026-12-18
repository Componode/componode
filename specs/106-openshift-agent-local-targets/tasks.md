# Tasks: OpenShift Agent-Local Target Registry

**Input**: Design documents in `/specs/106-openshift-agent-local-targets/`
**Tests**: Required (constitution VI, test-first): each story writes failing tests before implementation; Playwright coverage per AGENTS.md.

## Format: `- [ ] T### [P?] [US?] Description with file path`

## Phase 1: Setup

- [x] T001 Confirm branch `106-openshift-agent-local-targets` is checked out and `.specify/feature.json` points at `specs/106-openshift-agent-local-targets`; run `pnpm install` and a baseline `pnpm --filter @componode/core test` to record a green start.

## Phase 2: Foundational (blocks all stories)

- [x] T002 [P] Write failing tests in `packages/core/test/importer-target-ref.test.ts`: `agentTargetRefKey(manifest, scope)` returns the key for a required reference; for an optional reference returns the key only when `scope[key]` is neither `undefined` nor `null`; returns `null` for null/undefined manifest and for manifests without `targetRefKey`; a blank string scope value on an optional reference still returns the key.
- [x] T003 [P] Write failing tests in `packages/core/test/` (new `target-registry.test.ts`, or extend an existing registry test) proving `parseTargetRegistry` accepts a profile without `transport` (e.g. `{ endpoint: "https://api.example.com:6443" }`) and still rejects non-object profiles, `version != 1`, unknown envelope keys, and empty/oversized (>200 char) target IDs.
- [x] T004 Implement the scope-aware `agentTargetRefKey(manifest, scope?)` in `packages/core/src/importer-target-ref.ts` (optional reference → resolved on the Agent iff the scope carries it; required → unchanged); update the doc comment; keep the export in `packages/core/src/index.ts`.
- [x] T005 Make `transport` optional in `targetProfileSchema` in `packages/core/src/utils/target-registry.ts` (keep `.loose()`; update the doc comment: the envelope guarantees shape only). Confirm the Docker profile schema in `packages/importer-docker/src/target-profile.ts` still requires `transport`, adding a test in `packages/importer-docker/test/` if none asserts it.
- [x] T006 Bump the OpenShift manifest `version` to `1.8.0` in `packages/importer-openshift/src/manifest.ts`, update its header comment (optional target reference now resolved Hub-side for Hub-run and Agent-side for Agent-run), and reword the `targetId` `.describe(...)` in `packages/importer-openshift/src/config.ts` to cover both Hub-managed targets and Agent registry IDs; fix `packages/importer-openshift/test/` and `packages/agent/test/openshift-executor.test.ts` version assertions (`1.7.0` → `1.8.0`) and the "Hub registry only" comment.

**Checkpoint**: `pnpm --filter @componode/core test` and `--filter @componode/importer-openshift test` green.

## Phase 3: User Story 1 — Agent operator allowlists a cluster; Agent-run import uses it (P1) 🎯 MVP

**Goal**: An Agent-run OpenShift configuration selecting `targetId` resolves it from `openshift-targets.json` and imports; every failure is fail-closed and non-secret.
**Independent Test**: Provision a registry file, save an Agent-run config with `targetId`, run it; then an unknown ID, a missing file and a malformed file each fail with `TARGET_RESOLUTION_FAILED`.

- [x] T007 [P] [US1] Write failing tests in `packages/agent/test/openshift-executor.test.ts` (use the temp `SECRETS_DIR` pattern from `packages/agent/test/executor.test.ts`): job with `scope.targetId` + registry entry → importer receives the resolved `{ endpoint }` via `context.resolveTarget` and run completes; unknown ID, absent file, invalid-JSON file, malformed envelope → NACK with `TARGET_RESOLUTION_FAILED` prefix and no path/address/contents in the message; job with `scope.endpoint` only and no registry file still runs (unchanged); blank `targetId` string → `TARGET_RESOLUTION_FAILED`.
- [x] T008 [P] [US1] Write failing tests in `packages/agent/test/credential-test.test.ts`: OpenShift credential test with `scope.targetId` resolves the profile and passes it to `testSecrets`; unknown/unprovisioned registry replies `ok:false` with `TARGET_RESOLUTION_FAILED:` and no secret/path leakage; `scope.endpoint` only → unchanged.
- [x] T009 [P] [US1] Write failing tests in `packages/backend/test/unit/remote-run-service.test.ts`: `jobGate`/job context for an Agent-bound OpenShift config whose scope carries `targetId` sets `targetRefKey: "targetId"` and `missingTarget: false`; a blank `targetId` sets `missingTarget: true` → `TARGET_RESOLUTION_FAILED`; an endpoint-only scope sets `targetRefKey: null`; Docker (required reference) behavior unchanged.
- [x] T010 [P] [US1] Write failing tests in `packages/backend/test/integration/openshift-target-config.test.ts` (new Agent cases): `POST /importer-configs` openshift with `agentId` and `scope.targetId` is accepted (no Hub target existence check, none enabled/disabled lookups); `scope` with both `endpoint` and `targetId` or neither still `400 VALIDATION_FAILED`; `PUT` switching Hub target config to an Agent keeps working with `scope.targetId` and does not require a Hub target row; Hub-run behavior unchanged. Remove or invert the existing "Agent-bound config may not carry targetId" assertion.
- [x] T011 [US1] Update the Agent job preflight in `packages/agent/src/executor.ts` (around the `agentTargetRefKey(manifest)` call at ~line 139) to call `agentTargetRefKey(manifest, payload.scope)`; keep `job.targetRefKey` semantics so `resolveTarget` works; update the stale "Hub-registry only" comment.
- [x] T012 [US1] Update the Agent credential-test preflight in `packages/agent/src/client.ts` (~line 159) to `agentTargetRefKey(manifest, payload.scope)`; verify the reply for an absent optional reference is unchanged.
- [x] T013 [US1] Update `packages/backend/src/services/remote-run-service.ts` (~line 1158) to `agentTargetRefKey(manifest, config.scope)` and fix the stale spec 104 comment; confirm `missingTarget` computation handles blank strings.
- [x] T014 [US1] Remove `assertNoHubTargetOnAgent` and its two call sites in `packages/backend/src/services/importer-config-service.ts` (create ~line 413/416 and update path); confirm `assertHubOpenshiftConfig` and credential checks remain Hub-run-only (`!agentId`) and that an Agent-bound `targetId` is only shape-validated by the importer config schema.
- [x] T015 [US1] Verify the Hub in-process dispatch gate in `packages/backend/src/services/import-run-service.ts` (~lines 1259 and 1688) applies only to Hub-run configs (`!config.agentId`) so an Agent-bound `targetId` is never resolved against the Hub registry; add a regression test in `packages/backend/test/integration/openshift-target-config.test.ts` if not covered.
- [x] T016 [US1] Add a no-leak test in `packages/agent/test/openshift-executor.test.ts`: no frame the Agent sends to the Hub during a run that resolved a registry target contains the resolved address (SC-004; the Hub only ever receives frames, so this is the enforceable boundary).

**Checkpoint**: US1 backend + agent suites green; an Agent-run config can import by target ID.

## Phase 4: User Story 2 — Mandatory-target policy covers Agent-run configurations (P1)

**Goal**: With `requireOpenshiftTarget` on, no Agent-run OpenShift config can be saved with a typed endpoint; existing ones are grandfathered, flagged and counted.
**Independent Test**: Policy on → Agent-run typed endpoint refused, Agent-run `targetId` accepted, existing Agent typed config still runs and is counted.

- [x] T017 [P] [US2] Write failing tests in `packages/backend/test/integration/openshift-mandatory-target.test.ts`: policy on → create/update Agent-run config with typed endpoint → `400 TARGET_REQUIRED`; with `targetId` → accepted; existing Agent-run typed config: label/schedule/pause edits accepted, endpoint change refused; Hub→Agent and Agent→Hub switch carrying a typed endpoint refused; `nonCompliantConfigCount` and the settings audit `nonCompliantOpenshiftConfigs` count Agent-run typed configs; policy off → everything accepted as before. Remove the old "Agent-bound exempt" assertions.
- [x] T018 [P] [US2] Write failing tests in `packages/frontend/src/test/unit/settings-importer-policy.test.tsx` and `packages/frontend/src/test/unit/importer-form-mandatory-target.test.tsx` for the new copy/behavior (count includes Agent-run configs; flag shown on Agent-run typed configs; Agent exemption text removed).
- [x] T019 [US2] In `packages/backend/src/services/openshift-policy-service.ts`: drop the `input.after.agentId` early return in `assertOpenshiftTargetPolicy`; make "unchanged" require the same executor kind (`Boolean(before?.agentId) === Boolean(after.agentId)`, and same agent for Agent-run is not required) and the same endpoint; drop the `agentId is null` filter in `countNonCompliantOpenshiftConfigs`; update comments (`Hub-run only` → both executors).
- [x] T020 [US2] Confirm the update path in `packages/backend/src/services/importer-config-service.ts` (~line 590) passes `existing.agentId` and the effective `agentId` into `toOpenshiftConnection` and still runs the policy inside the transaction; adjust if needed.
- [x] T021 [P] [US2] Update `packages/frontend/src/ux/lib/importer-policy.ts` to remove the Agent exemption from the non-compliant/flag helpers and ensure `importer-card.tsx`, `importer-detail.tsx`, `packages/frontend/src/ux/app/importers/index.tsx` and `$id.tsx` flag Agent-run typed-address configs; update the settings screen copy in `packages/frontend/src/ux/app/settings/workspace.tsx` (no "Agent-run configurations are exempt" text; the count covers both executors).

**Checkpoint**: policy tests green for both executors.

## Phase 5: User Story 3 — Importer form and credential test (P2)

**Goal**: The importer form accepts an Agent registry target ID when an Agent is selected; the credential test resolves it on the Agent.
**Independent Test**: Form with an Agent selected shows the target ID field; policy on hides the typed address; credential-test request carries `scope.targetId`.

- [x] T022 [P] [US3] Write failing tests in `packages/frontend/src/test/unit/importer-form-openshift-target.test.tsx`: with an Agent selected, a connection choice "Agent registry target" renders a free-text ID field (1–200 chars, trimmed) with help text naming the Agent's `openshift-targets.json`; submit sends `scope.targetId` and no `endpoint`; Hub target dropdown only appears for Hub; switching executor clears the selection and credentials; policy on + Agent selected → only the target ID option plus the policy note.
- [x] T023 [US3] Update `packages/frontend/src/ux/components/importers/importer-form.tsx` (connection section; `boundToAgent`, `TARGET_ALTERNATIVE_KEY`, `kindTargets`) to implement the Agent target ID field and policy behavior from T022, reusing existing form primitives; no new component library usage; validate with the same rule as the config schema.
- [x] T024 [P] [US3] Write failing backend test in `packages/backend/test/integration/credential-test-remote.test.ts`: a credential test for an Agent-bound OpenShift config forwards `scope.targetId` to the Agent frame unchanged and relays a `TARGET_RESOLUTION_FAILED:` failure reply without leakage.
- [x] T025 [US3] Fix whatever T024 reveals in `packages/backend/src/services/credential-service.ts` (remote test path) so `scope` reaches the Agent untouched for Agent-bound configs; no new endpoint.

**Checkpoint**: UI + credential-test flows green.

## Phase 6: User Story 4 — Operator documentation (P3)

**Goal**: A guide-following operator can provision the file and run an import; contracts, ADRs and roadmap are current.
**Independent Test**: `docs:*:check` scripts pass; guide steps match the quickstart.

- [x] T026 [P] [US4] Update `docs/importers/openshift.md`: new section "Using an Agent-local target" (file path `${SECRETS_DIR}/openshift-targets.json`, envelope example, immutable IDs, per-Agent scope, `TARGET_RESOLUTION_FAILED` failures table, converting a typed-address Agent config without losing the Source); revise the mandatory-target section (Agent-run configs are no longer exempt).
- [x] T027 [P] [US4] Update `docs/deployment.md` (the OpenShift and Agent registry paragraphs near the `docker-targets.json` mention and "Agent-run OpenShift configurations are unaffected") and `docs/credentials-and-access.md` if it describes the exemption; keep `docs:oracle:check` enumerations satisfied.
- [x] T028 [P] [US4] Update description text in `docs/openapi.yaml` for importer-config create/update and `GET /settings/importer-policy` (typed-address refusal and count now cover Agent-run configurations); regenerate `docs/api.md` with `pnpm --filter @componode/backend docs:api`; no route/permission changes.
- [x] T029 [P] [US4] Write ADR text: append `## Amendment 11 — Agent-local OpenShift target registry (spec 106)` to `researches/adrs/ADR-138-openshift-importer.md` (Agent-run `targetId`, registry file, policy drops Agent exemption, manifest 1.8.0, no protocol bump; amends Amendment 9 item 2 and Amendment 10 items 2/6); append `## Amendment 10 — Optional profile transport; scope-aware Agent resolution (spec 106)` to `researches/adrs/ADR-116-remote-import-agents.md`; add `**Amended by**` back-pointers to ADR-116, ADR-138 A9/A10, ADR-122 if it asserts Agent-local registries are Docker-only; update the ADR-116 and ADR-138 rows in `researches/architecture-decisions.md`.
- [x] T030 [US4] Regenerate importer docs (`pnpm --filter @componode/backend docs:importers`) after the manifest bump and commit generated regions; run `docs:sidebar:check` and `docs:oracle:check`.

## Phase 7: Playwright & Polish

- [x] T031 [P] Add Playwright coverage in `playwright/tests/importers/openshift-agent-targets.spec.ts` (pattern: `openshift-mandatory-target.spec.ts`, `openshift-targets.spec.ts`): API-level and form flows for saving an Agent-run config with a target ID, `TARGET_REQUIRED` for an Agent-run typed endpoint with the policy on, grandfathered Agent-run config flagged/counted, and form behavior with an Agent selected. Use the existing mock-agent/e2e fixtures; if the stack cannot run a real Agent, cover the save/policy/form surfaces and note the run path is covered by agent/backend tests.
- [x] T032 Update `docs/roadmap.md`: add `106-openshift-agent-local-targets` under Shipped, remove OpenShift hardening item 3 from Next, renumber the remaining Next items; set `spec.md` Status to `Shipped` in the ship commit only.
- [x] T033 Run `pnpm lint && pnpm typecheck && pnpm test && pnpm build` for changed packages (core, importer-openshift, importer-docker if touched, agent, backend, frontend) and the `docs:*:check` scripts; run `pnpm e2e --grep openshift` in `playwright/`; fix failures.
- [x] T034 Walk `quickstart.md` against the implementation and fix any drift in docs or code.

## Dependencies & Order

- Phase 2 (T002–T006) blocks everything. T002/T003 parallel; T004 after T002; T005 after T003; T006 independent.
- US1 (T007–T016) and US2 (T017–T021) both depend on Phase 2; US2's T019 touches the same service file area as T014 only in `importer-config-service.ts` (T020), so run T014 before T020. US3 depends on US1 (T011–T013) for credential-test behavior. US4 docs can start after US1/US2 behavior is settled; T030 after T006.
- Tests precede their implementation within each story.

## Parallel Examples

- Phase 2: T002 ‖ T003 ‖ T006.
- US1 tests: T007 ‖ T008 ‖ T009 ‖ T010.
- US4 docs: T026 ‖ T027 ‖ T028 ‖ T029.

## Implementation Strategy

MVP = Phase 2 + US1 (Agent resolves by target ID). Then US2 (policy completeness, the stated motivation), US3 (UX), US4 (docs), then Playwright and the verification gate. No migration, protocol bump or new permission.

## Phase 8: Review

- [x] T035 Repair invalid UTF-8 (lone `0x97` em-dash bytes written by an edit script) in `packages/core/src/importer-target-ref.ts`, `packages/backend/src/services/openshift-policy-service.ts`, `packages/agent/test/openshift-executor.test.ts` and `packages/backend/test/integration/openshift-mandatory-target.test.ts` (code-review: standards)
- [x] T036 Add the changeset `.changeset/openshift-agent-local-targets.md` required for every user-facing change per `docs/release.md` and the precedent in `.changeset/openshift-mandatory-target.md` (code-review: standards)
