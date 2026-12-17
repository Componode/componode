---

description: "Task list for the OpenShift importer (inventory)"
---

# Tasks: OpenShift importer (inventory)

**Input**: `/specs/097-openshift-importer/` — plan.md, spec.md, research.md (R1–R10), data-model.md, contracts/, quickstart.md. Ratified in ADR-138 (+ Amendment 1).

**Tests**: REQUIRED (constitution VI test-first; AGENTS.md: every importer test exercises `validateDiscoveredAsset`; every spec ships Playwright coverage). Write each test, see it fail, then implement.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: different files, no dependency on an incomplete task
- Test locations: importer `packages/importer-openshift/test/`, core `packages/core/test/`, backend `packages/backend/test/{unit,integration}/`, frontend `packages/frontend/src/test/unit/`, e2e `playwright/tests/importers/`

## Phase 1: Setup

- [X] T001 Confirm branch `097-openshift-importer` is checked out and `.specify/feature.json` points at `specs/097-openshift-importer`; run `pnpm install` and a baseline `pnpm --filter @componode/core test`
- [X] T002 Scaffold `packages/importer-openshift/` mirroring `packages/importer-kubernetes/`: `package.json` (name `@componode/importer-openshift`, `private`, `type: module`, same `exports` map incl. `./manifest` and `./importer`, deps `@componode/core: workspace:*` and `zod` at the same `^` range as kubernetes, devDeps `typescript`/`vitest` same ranges), `tsconfig.json`, empty `src/index.ts`; run `pnpm install` to update `pnpm-lock.yaml`
- [X] T003 [P] Add `"OPENSHIFT"` to `COMPONENT_PROVIDERS`, to `COMPONENT_PROVIDER_GROUPS.platforms`, and a `COMPONENT_PROVIDER_META` entry (`label: "OpenShift"`, `description: "Projects, workloads and routes discovered from an OpenShift cluster"`) in `packages/core/src/constants/component-providers.ts`; update the core provider unit test in `packages/core/test/` that asserts the provider list
- [X] T004 [P] Add `"@componode/importer-openshift"` to `IMPORTER_PACKAGES` in `packages/core/src/importer-registry.ts` and update any test asserting the count (10 → 11)
- [X] T005 [P] Add `"@componode/importer-openshift": "workspace:*"` to `packages/backend/package.json` and `packages/agent/package.json`; add `COPY packages/importer-openshift/package.json packages/importer-openshift/` next to the kubernetes line in `Dockerfile` and `Dockerfile.agent`; refresh `pnpm-lock.yaml`

---

## Phase 2: Foundational (blocks all stories)

**⚠️ No story work starts until this phase is complete.**

- [X] T006 Write failing integration test: migration `040` rebuilds `components_provider_check` so a component with provider `OPENSHIFT` inserts and an unknown provider is rejected; `down` restores the previous list and fails safely while `OPENSHIFT` rows exist, in `packages/backend/test/integration/openshift-provider-migration.test.ts` (follow the 015/036 migration tests)
- [X] T007 Implement `packages/backend/src/db/migrations/040_openshift_provider.ts` (drop `components_provider_check`, re-add from `COMPONENT_PROVIDERS`; `down` re-adds the list without `OPENSHIFT` and aborts if rows exist) following `036_ecosystem_providers.ts`
- [X] T008 [P] Write failing tests for `config.ts` in `packages/importer-openshift/test/config.test.ts`: `endpoint` is a required `https:` URL (rejects `http:`, userinfo, query, fragment); `projectInclude`/`projectExclude` default `[]`; `includeSystemProjects` default `false`; `environmentLabel` default `"environment"`; `environmentMap` default `{}` and values must be valid `Environment` members; `autoGroup` default `true`; optional `sourceKey` (trimmed, min 1); unknown keys rejected (`.strict()`)
- [X] T009 Implement `packages/importer-openshift/src/config.ts` (`openshiftConfigSchema`, `OpenshiftConfig`) and `src/manifest.ts` per `contracts/importer-contract.md` (no `targetRefKey`, no `targetProfileSchema`, no `declaredEdgesConfigKey`; `secrets`: `token` required, `caCert` optional; `autoGroups: "source"`, `autoAppGroups: true`, `reportsSourceIdentity: true`, `version: "1.0.0"`); export both from `src/index.ts`
- [X] T010 [P] Write failing tests for the REST client in `packages/importer-openshift/test/client.test.ts` using a local `node:https` test server with throwaway certs generated at test time (reuse the helper pattern from `packages/core/test/helpers/tls-fixture.ts`): sends `Authorization: Bearer` only to the configured host; trusts a supplied `caCert`; **fails** (no fallback) on an untrusted certificate; never follows a 3xx redirect (surfaces it as an error); pages with `limit=500` and `continue` until exhausted; fails on a truncated/`410 Gone` continue token with `incomplete list for {kind}`; aborts on `AbortSignal`; enforces a 30 s request timeout, an 8 MiB per-response cap, and a run request budget of 20 000 (`request budget exceeded`); error messages and thrown objects never contain the token, the response body, or userinfo
- [X] T011 Implement `packages/importer-openshift/src/client.ts`: `OpenshiftClient` over `node:https` (`rejectUnauthorized` always true, optional `ca`), `get(path)`, `list(path, {kind})` async iterator with `continue` pagination, a typed `ClusterRequestError { status, kind }` carrying no body, per-request timeout, size cap and shared budget counter; no `fetch`, no new dependency
- [X] T012 [P] Write failing tests for discovery policy in `packages/importer-openshift/test/discovery.test.ts` against a stubbed client: 404 on `deploymentconfigs`/`routes` → empty list + `capabilities.{deploymentConfigs|routes} = { status: "UNAVAILABLE", message }`; 403 or incomplete list on projects/deployments/statefulsets/daemonsets/cronjobs/routes/PVCs → throws a non-secret `forbidden: cannot list {kind} in {project|cluster}` error; 403/404 on `clusterversions`/`infrastructures` → marker (`FORBIDDEN`/`UNAVAILABLE`) and `undefined` result; Projects list falls back to `/api/v1/namespaces` on 404 of `project.openshift.io`
- [X] T013 Implement `packages/importer-openshift/src/discovery.ts` per `research.md` R3/R4: `readCluster()`, `listProjects()`, `listWorkloads(project)`, `listRoutes(project)`, `listClaims(project)` — per-Project lists, at most 4 concurrent Project streams, apply the 404/403/incomplete policy exactly as in T012

**Checkpoint**: provider migration, config/manifest, client and discovery policy ready.

---

## Phase 3: User Story 1 — See an OpenShift cluster's applications in the catalog (P1) 🎯 MVP

**Goal**: A run yields Cluster, Project, workload, Route and PVC Components with one aggregate Instance per workload.

**Independent Test**: Run the importer against a stubbed cluster; every kind appears with the right category/provider/resourceType/externalId and the status table in `data-model.md` holds.

- [X] T014 [P] [US1] Write failing tests for the status mapper in `packages/importer-openshift/test/status.test.ts` covering every row of the `data-model.md` status table: desired 0 → `STOPPED`; ready ≥ desired → `RUNNING`; `ready 0 < desired` → `ERROR`; `0 < ready < desired` → `ERROR` only if `Available=False` or `Progressing=False`, else `RUNNING`; DaemonSet uses `desiredNumberScheduled`/`numberReady`; CronJob `suspend: true` → `STOPPED` else `RUNNING`; Route `Admitted=True` → `RUNNING`, all `Admitted=False` → `ERROR`, none → `null`; `spec.replicas` absent defaults to 1
- [X] T015 [US1] Implement `packages/importer-openshift/src/status.ts` (`workloadStatus(kind, obj)`, `routeStatus(obj)`) to pass T014
- [X] T016 [P] [US1] Write failing tests for asset mapping in `packages/importer-openshift/test/mapping.test.ts`, each asserting `validateDiscoveredAsset(asset)` is true: Cluster/Project (`CONTAINER_ORCHESTRATION`, `instances: []`); Deployment/DeploymentConfig/StatefulSet/DaemonSet/CronJob (`CONTAINER`, `resourceType` = Kind, exactly one Instance, `externalId` `{identity}::{project}:{Kind}/{name}`, DeploymentConfig `details.deprecated === true`); Route (`NETWORK`, Instance `url` `https://{host}` or `http://{host}` when no TLS, none when no host); PVC (`STORAGE`, `instances: []`, details `storageClass`/`accessModes`/`requestedStorage`/`phase`/`volumeMode` only); a DeploymentConfig and a Deployment with the same name are distinct; no asset ever has an Instance per pod; **data minimization (research R6)**: `details.labels` ≤ 20 keys with each value ≤ 256 chars, `rawConfig.conditions` ≤ 10 entries, no annotation other than `openshift.io/display-name` and `openshift.io/description`, no env vars, args, commands or volume sources anywhere in the output
- [X] T017 [US1] Implement `packages/importer-openshift/src/mapping.ts` (`clusterAsset`, `projectAsset`, `workloadAsset`, `routeAsset`, `claimAsset`) to pass T016, using `slugify` for `slug` and `qualifyExternalId`
- [X] T018 [US1] Write failing importer-level test in `packages/importer-openshift/test/importer.test.ts` with a stubbed client: `reportSourceIdentity` is called (and awaited) before the first yield; yield order per Project (Project, workloads, Routes, PVCs) and then the Cluster last (so its capability markers are complete); phases reported (`Initializing`, `Resolving cluster`, `Listing projects`, `Processing {project}`, `Completed`); `signal.aborted` stops the run; a 403 on any inventory kind throws after zero Components were reported as complete (the generator rejects); every yielded asset passes `validateDiscoveredAsset`; no request is ever made for `secrets`, `configmaps` or `pods`
- [X] T019 [US1] Implement `packages/importer-openshift/src/importer.ts` (`OpenshiftImporter`, `name = "openshift"`, `version = "1.0.0"`) wiring discovery → mapping and export it from `src/index.ts`; make T018 pass
- [X] T020 [P] [US1] Build the mock cluster `playwright/mocks/openshift/server.ts` (mirror `playwright/mocks/kubernetes/server.ts` and `mocks/lib/mock.ts`): TLS endpoint serving `clusterversions/version`, `infrastructures/cluster`, `projects` (2 app Projects + `openshift-monitoring`), per-Project Deployments (one scaled to 0, one with `Available=False`), a DeploymentConfig, StatefulSet, DaemonSet, CronJob, Routes (edge TLS and plain), PVCs, with `limit`/`continue` pagination; records every requested path so tests can assert no `secrets`/`configmaps`/`pods` request; control scenarios `baseline`, `routes-absent` (Route group 404), `routes-forbidden` (403), `unauthorized` (401), `no-cluster-info` (ClusterVersion/Infrastructure 403); the mock does not paginate (pagination is covered by the package client tests); add the `mock-openshift` service to `playwright/compose.test.yml` and the control wiring like `mock-kubernetes`
- [X] T021 [US1] Write `playwright/tests/importers/openshift-inventory.spec.ts`: create an OpenShift importer config + credentials through the API (`token`, `caCert`), trigger, wait for completion; assert Cluster/Project/workload/Route/PVC Components with correct category/provider/resourceType, exactly one Instance per workload with the status-table values, DeploymentConfig flagged deprecated, Route URL equals the Route host, no Instance per pod, and the mock saw no `secrets`/`configmaps`/`pods` request; add the importer to the list in `playwright/tests/importers/registry-coverage.spec.ts`
- [X] T022 [US1] Extend `playwright/scripts/validate-coverage.ts` (`IMPLEMENTED` += `'openshift'`; mock-directory mapping for `openshift`) and add an OpenShift row to `playwright/coverage-matrix.md`

**Checkpoint**: US1 delivers an importable inventory end to end against the mock.

---

## Phase 4: User Story 2 — Connect securely from the Hub or an Import Agent (P1)

**Goal**: Fail-closed TLS, redaction, correct failure policy, credential test, and equivalent Hub/Agent behaviour.

**Independent Test**: Untrusted certificate fails with no skip option; forbidden inventory kind fails the run without retiring inventory; token never appears in logs/errors/run history/raw config.

- [X] T023 [P] [US2] Write failing tests for `testSecrets` in `packages/importer-openshift/test/test-secrets.test.ts`: success against a reachable cluster with the token; 401 → `{ ok: false, error }` non-secret; TLS failure → non-secret error; the token and CA never appear in the result
- [X] T024 [US2] Implement `testSecrets(secrets, config)` on `OpenshiftImporter` (authenticated `GET /version`, optional CA) in `packages/importer-openshift/src/importer.ts`
- [X] T025 [P] [US2] Write failing redaction test in `packages/importer-openshift/test/redaction.test.ts`: for every failure path (401, 403, 404, TLS, redirect, timeout, budget, incomplete list) capture the logger calls, thrown message and `rawConfig`/`details` of any yielded asset and assert none contain the token, the CA PEM, a response body marker string, or `user:pass@` URL userinfo
- [X] T026 [US2] Fix any leak found by T025 in `packages/importer-openshift/src/client.ts` / `discovery.ts` so errors carry only kind, status class and host
- [X] T027 [P] [US2] Write failing backend integration test in `packages/backend/test/integration/openshift-import.test.ts` (pattern: `docker-import.test.ts`) using the importer with an injected stub client: a completed run creates Components; a following run where `routes` returns 403 **fails** and leaves every previously imported Component `ACTIVE`; a run where the Route API is 404 completes and retires prior Routes (authoritatively empty)
- [X] T028 [P] [US2] Write failing agent test in `packages/agent/test/openshift-executor.test.ts`: the agent registry resolves the `openshift` manifest/importer from `IMPORTER_PACKAGES`, the manifest declares no `targetRefKey` (so no target preflight), and the handshake importer set equals the backend's
- [X] T029 [US2] Make T027/T028 pass (registration is done in T004/T005; fix only what the tests expose in `packages/importer-openshift/src/*`)
- [X] T030 [US2] Write `playwright/tests/importers/openshift-failures.spec.ts`: `routes-forbidden` (run fails, previously imported Components still `ACTIVE`), `routes-absent` (run completes, Route Components retire, Cluster `details.capabilities.routes.status === "UNAVAILABLE"`), `unauthorized`, a CA that does not sign the endpoint (run fails closed — the app container also trusts the workload CA, so a missing `caCert` would not fail), `http` endpoint rejected at save, and `no-cluster-info` (identity falls back to the pinned `sourceKey`); no secret, token or CA text in any run record

**Checkpoint**: US2 secure-connection and failure-policy behaviours proven.

---

## Phase 5: User Story 3 — Stable identity across URL changes (P1)

**Goal**: Source identity is the cluster ID; fallbacks work; no collisions between clusters.

**Independent Test**: Re-pointing the endpoint at the same cluster yields zero duplicated/retired Components.

- [X] T031 [P] [US3] Write failing tests in `packages/importer-openshift/test/identity.test.ts`: identity is `ClusterVersion.spec.clusterID`; when unreadable it is `sourceKey` if set, else `canonicalizeSourceIdentity(endpoint)`; `externalId` is `{identity}::{project}:{kind}/{name}` and cluster-scoped objects omit the project segment (`Cluster/cluster`); two clusters with identical Project/workload names never collide; the reported `externalIdentity` and the id prefix are identical
- [X] T032 [US3] Implement `packages/importer-openshift/src/identity.ts` (`resolveIdentity`, `buildExternalId`) and use it in `importer.ts`/`mapping.ts`; call `context.reportSourceIdentity({ externalIdentity, label })` with label = the cluster `Infrastructure` name when available
- [X] T033 [US3] Add a Playwright scenario to `playwright/tests/importers/openshift-inventory.spec.ts`: run, change the config `endpoint` to a second hostname served by the same mock cluster (same cluster ID), run again, assert the Component set is unchanged (no duplicates, none `RETIRED`); (a second cluster with a different ID is covered at package level by `identity.test.ts`)

**Checkpoint**: US3 identity rules proven.

---

## Phase 6: User Story 4 — Group and label what was found (P2)

**Goal**: Source group + per-Project app groups, environment mapping, Project scoping.

**Independent Test**: Labelled/unlabelled workloads and platform Projects produce the expected groups, environments and exclusions.

- [X] T034 [P] [US4] Write failing tests in `packages/importer-openshift/test/filter.test.ts`: `*`/`?` globs, case-sensitive, include-empty means all, exclude wins over include, default excludes `openshift-*`, `kube-*` and `default` unless `includeSystemProjects` is true, the Cluster Component is emitted regardless; no regex is built from user input unescaped (ReDoS guard — a 10 000-char pattern completes in < 50 ms)
- [X] T035 [US4] Implement `packages/importer-openshift/src/filter.ts` (hand-written glob matcher, no dependency) and apply it in `importer.ts` before per-Project listing
- [X] T036 [P] [US4] Write failing tests in `packages/importer-openshift/test/environment.test.ts`: `environmentLabel` read from the object's labels first, then its Project's labels; value mapped through `environmentMap`; unmapped or absent → `OTHER`; Project names like `payments-prod` are never parsed
- [X] T037 [US4] Implement `packages/importer-openshift/src/environment.ts` and use it for every Instance `environment` in `mapping.ts`
- [X] T038 [P] [US4] Write failing backend unit test in `packages/backend/test/unit/source-group-openshift.test.ts`: `getSourceGroupStrategy("openshift")` defined; `slugBase` `openshift-cluster-{12-hex}`; `groupName` prefers Source label then the `Cluster` Component name then identity; app kind `project` extracts `details.project` and returns `[]` for the Cluster Component; `autoGroupKey` `project:{name}`; slug `openshift-app-{slug}-{12-hex}`
- [X] T039 [US4] Add the `openshift` entry (and `engineComponentName` = the `Cluster` resourceType member) to `STRATEGIES` in `packages/backend/src/services/source-group-service.ts`
- [X] T040 [US4] Extend `packages/backend/test/integration/auto-component-groups.test.ts`: an OpenShift source gets one source group and one app group per included Project containing that Project's workloads/Routes/PVCs/Project Component; `autoGroup: false` freezes groups; a Component also reported by a second source is not in the source group (sole-reporter rule)
- [X] T041 [P] [US4] Frontend: add `"OPENSHIFT"` to the `Provider` union and provider metadata (`{ label: "OpenShift", short: "OCP" }`) and `"openshift"` to `IMPORTER_NAMES` in `packages/frontend/src/ux/lib/domain.ts`; map `openshift: "OPENSHIFT"` in `packages/frontend/src/api/mappers/operations.ts`; add `openshift: ["environmentMap", "environmentLabel", "sourceKey"]` to `ADVANCED_SCOPE_KEYS` in `packages/frontend/src/ux/components/importers/importer-form.tsx`; add/extend the unit tests in `packages/frontend/src/test/unit/` for the mapper and importer form
- [X] T042 [US4] Add Playwright scenarios to `openshift-inventory.spec.ts`: default run excludes `openshift-monitoring` while the Cluster Component is present; `includeSystemProjects: true` imports it; include/exclude globs; environment label/map and fallback `OTHER`; source group + per-Project app groups visible via the groups API/UI; `autoGroup: false` freezing is covered by backend integration `openshift-auto-groups.test.ts`; the OpenShift importer form renders from the schema (endpoint, Advanced fields, no skip-TLS control)

**Checkpoint**: US4 grouping, environment and scoping proven.

---

## Phase 7: User Story 5 — Understand and operate it from the docs (P2)

**Goal**: A complete guide, sidebar entry, regenerated docs and count updates.

**Independent Test**: A reader follows the guide to a first import; all `docs:*:check` scripts pass.

- [X] T043 [US5] Write `docs/importers/openshift.md` (front matter + sections per `contracts/configuration.md`): what is/is not imported; cluster-side setup (ServiceAccount, long-lived token Secret or `oc create token`, ClusterRole `list`-only over exactly the resources in the RBAC table and **nothing on `secrets`/`configmaps`**, ClusterRoleBinding); credentials `token`/`caCert`; every config field in a `<!-- GENERATED:contract -->` region; failure policy (403 fails, 404 = empty + marker); identity and reconciliation; environment mapping; auto-grouping and Project app groups; Hub vs Agent; common failures; supported-versions note (current Red Hat–supported 4.x; 4.12 best-effort API floor, not a support claim)
- [X] T044 [P] [US5] Add `{ text: "OpenShift", link: "/importers/openshift" }` to the Importers sidebar group in `docs-site/.vitepress/config.ts`; add OpenShift to the importer labels in `docs/architecture.md` (docs oracle) and to any importer list in `docs/quickstart.md`/`docs/using-the-catalog.md` that enumerates importers
- [X] T045 [US5] Run `pnpm --filter @componode/backend docs:importers` to regenerate the importer contract region and `docs/importers/index.md`; commit the generated output
- [X] T046 [P] [US5] Update `AGENTS.md`: importer count `10 → 11` in the Project Structure list (add `openshift`) and the Package dependencies bullets (backend and agent "all 11 importer packages"); keep the importer-contract bullet referencing the guide
- [X] T047 [US5] Run `pnpm --filter @componode/backend docs:importers:check docs:sidebar:check docs:oracle:check docs:api:check docs:schema:check`; fix any failure (also check whether `docs/openapi.yaml` enumerates providers or importer names and update it plus `docs:api` if so, ADR-104)

**Checkpoint**: US5 documentation gate passes.

---

## Phase 8: Polish & cross-cutting

- [X] T048 [P] Add `.changeset/openshift-importer.md` (`minor` for `@componode/core`, `@componode/backend`, `@componode/agent`, `@componode/frontend`, `@componode/importer-openshift`) describing the new importer, the `OPENSHIFT` provider, migration `040`, and noting the manifest `version` is `1.0.0`
- [X] T049 [P] Update `docs/roadmap.md`: mark `097-openshift-importer` under **Shipped** and add the follow-up specs to **Next** — OpenShift SBOM + declared edges, observed topology, Route TLS tracking, managed OpenShift targets (generalized target registry), Operators/ImageStreams/BuildConfigs; preserve every numbered spec entry
- [X] T050 Verify ADR fidelity: ADR-138 + Amendment 1 contain every contract surface (identity format, categories, status table, failure policy, config-carried connection); ADR-013/026/065/116/119/120 carry their Amendment + `Amended by ADR-138` back-pointers; `researches/architecture-decisions.md` lists ADR-138 and the amends
- [X] T051 Add a manual-verification task note to `quickstart.md` §4 results: run the importer against a real OpenShift cluster from the Hub and from an Import Agent, record the verified minimal RBAC in `docs/importers/openshift.md`, and flag any difference from the documented ClusterRole before merge
- [ ] T052 Flip `specs/097-openshift-importer/spec.md` `Status` `Draft` → `Shipped` in the ship commit
- [ ] T053 Run the full gate: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`, `pnpm audit --prod --audit-level=high`, the `docs:*:check` set, and `cd playwright && pnpm e2e --grep openshift`; record results

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2 → Phases 3–7 → Phase 8.**
- **Phase 2** blocks everything: T006→T007 (migration), T008→T009 (config/manifest), T010→T011 (client), T012→T013 (discovery; needs T011).
- **US1** (T014–T022) needs Phase 2. T015 before T017; T017 and T019 before T021; T020 before T021.
- **US2** (T023–T030) needs US1's importer (T019); T027/T028 can start once T019 exists.
- **US3** (T031–T033) needs T019; T032 touches `importer.ts`/`mapping.ts` — do after US1.
- **US4** (T034–T042) needs T019; T039 before T040; T041 is independent of the backend tasks.
- **US5** (T043–T047) needs the config schema (T009) for the generated region and all prior behaviour for accuracy; T045 after T043.
- **Phase 8** last; T052/T053 in the ship commit.

## Parallel opportunities

- Setup: T003, T004, T005 in parallel.
- Foundational: T008, T010, T012 test-writing in parallel (different files); T006 independent of the importer tests.
- US1: T014, T016, T020 in parallel.
- US2: T023, T025, T027, T028 in parallel.
- US4: T034, T036, T038, T041 in parallel.
- Docs: T044, T046 in parallel.

## Implementation strategy

- **MVP = Phases 1–3 (US1)**: inventory importable from the mock cluster. Then US2/US3 (both P1, safety and identity) before US4/US5 (P2).
- Deliver each story with its Playwright coverage before starting the next; the checkpoint after each phase is a runnable demo.
