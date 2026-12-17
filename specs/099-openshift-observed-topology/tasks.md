# Tasks: OpenShift Observed Topology

**Input**: Design documents from `/specs/099-openshift-observed-topology/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R10), data-model.md, contracts/importer-config.md, quickstart.md

**Tests**: Included — constitution VI (test-first) is non-negotiable: every surface sequences a failing test before its implementation. FR-027 requires `validateDiscoveredAsset` on every emitted asset in importer tests, Hub + remote-agent ingestion coverage, and Playwright coverage of the changed surface.

**Organization**: Grouped by user story so each can be implemented and tested independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: US1 (opt-in emission of Route attachments), US2 (fail-closed admission and degradation), US3 (rollout control: docs, RBAC, ADRs), US4 (existing surfaces and contracts stay stable)

All importer paths are under `packages/importer-openshift/`; backend under `packages/backend/`.

**Encoding warning**: `src/importer.ts` contains one legacy non-UTF-8 byte in a comment above `testSecrets`; the Edit/Write tools refuse the file. Change it with a byte-preserving script (for example a Python `bytes` replace run through Bash) and confirm with `git diff` that only the intended lines changed.

---

## Phase 1: Setup — verify the seams (research R8)

- [x] T001 Verify backend/agent/frontend genericity: `grep -rn "importObservedTopology" packages/backend/src packages/agent/src packages/frontend/src` and confirm `import-run-service.ts`, `remote-run-service.ts`, and `observed-topology-shared.ts` read `scope.importObservedTopology` without gating on importer name or provider; confirm `component-topology.tsx` and `product-supporting-infrastructure.tsx` have no provider gating. Record the result under a new "R8 verification result" line in `specs/099-openshift-observed-topology/research.md`. If any allowlist enumerates carriers, add OpenShift plus a test in the owning package and note it in plan.md.

**Checkpoint**: seams confirmed generic (or the gap recorded and scheduled).

---

## Phase 2: Foundational — config, version, shared pod read, mapping hook (blocks all stories)

- [x] T002 [P] `test/config.test.ts` — extend with failing tests: `importObservedTopology` defaults `false`; `true` accepted with and without `includePodImageSbom`; non-boolean (`"yes"`, `1`) rejected; unknown keys still rejected (`.strict()`); an existing 098 config parses unchanged; `openshiftConfigBase.partial()` still parses; no new secret, TLS-skip, registry, or target field exists.
- [x] T003 `src/config.ts` — add `importObservedTopology: z.boolean().default(false)` to `openshiftConfigBase` with the description from contracts/importer-config.md; no refine; keep `.strict()`.
- [x] T004 [P] `test/pod-images.test.ts` — add failing tests for a new exported `readProjectPods(api, project, workloads, signal)` returning `{ pods, outcome }` where each pod carries `{ workloadKey: string | null, labels, live, raw }`: owner-chain resolution identical to spec 098 (Pod→ReplicaSet→Deployment, Pod→ReplicationController→DeploymentConfig, Pod→Job→CronJob, direct StatefulSet/DaemonSet, never by name); `live` is false for phase `Succeeded`/`Failed` or a set `deletionTimestamp`; zero pods short-circuits without controller lists; any list failure returns `{ pods: [], outcome }` with a status-class-only message and 401/TLS/abort still throw; plus a test that `collectProjectPodImages` still returns the same images/outcome as before (all existing assertions unchanged).
- [x] T005 `src/pod-images.ts` — extract the pod + ReplicaSet/ReplicationController/Job read and `resolveKey` logic into exported `readProjectPods`; reimplement `collectProjectPodImages` as a thin consumer (images derived from the returned pods); keep exports, messages, and behavior byte-identical for spec 098 (FR-020, research R3).
- [x] T006 [P] `test/mapping.test.ts` — failing tests: `workloadAsset(ctx, project, labels, w, bom?, topology?)` with no `topology` argument returns an asset identical to today (instance has no `observedTopology`); with `topology = { entries }` sets `instances[0].observedTopology` to the sorted entries (including `[]`) and no capability marker; with `topology = { marker }` omits `observedTopology` and sets `details.capabilities.observedTopology = marker` alongside any existing `bomInventory` marker; every variant passes `validateDiscoveredAsset`.
- [x] T007 `src/mapping.ts` — extend `workloadAsset` with the optional `topology` parameter per T006 (plain data: `{ entries?: { type: "ATTACHED_TO"; targetExternalId: string }[]; marker?: CapabilityMarker }`); merge `capabilities` without clobbering `bomInventory`; no behavior change when omitted.
- [x] T008 `src/manifest.ts` + `src/importer.ts` (byte-safe edit) + `test/config.test.ts` — set manifest `version` and the importer class `version` to `"1.2.0"`; assert the manifest version, that `secrets`, `declaredEdgesConfigKey`, `reportsSourceIdentity`, and `autoGroups` are unchanged, and that the manifest `configSchema` JSON includes `importObservedTopology` as a boolean with default `false`.

**Checkpoint**: config + shared pod read + mapping hook green; spec 098 tests unchanged and passing.

---

## Phase 3: User Story 1 — Operators opt in and see which Routes front each workload (Priority: P1)

**Goal**: with the option on, each workload instance reports the Routes currently reaching it via Route backend → Service selector → live pod → owning workload.

**Independent Test**: run importer fixtures with the option off and on across primary/alternate backends, multi-workload Services, multi-Route workloads, and re-runs; every emitted asset passes `validateDiscoveredAsset`.

- [x] T009 [P] [US1] `test/route-exposure.test.ts` — NEW failing tests for the pure resolver `resolveRouteExposure({ identity, project, routes, services, pods })` returning `Map<workloadKey, string[]>` of sorted, de-duplicated Route `externalId`s (built with `buildExternalId(identity, { kind: "Route", name, project })`): (a) one Route → one Service → pods of one Deployment → one entry; (b) primary + `alternateBackends` Services fronting different workloads → both attached; (c) one Service selecting pods of two workloads (DeploymentConfig + Deployment, StatefulSet + DaemonSet) → both attached; (d) one workload behind two Routes → two entries; (e) a pod selected by several Services/Routes → union; (f) a rollout with pods from two ReplicaSets of one Deployment → one entry; (g) selector uses a pod-only runtime label absent from the workload template → still matches (research R2); (h) a workload with no matching pod → present in the map with `[]` (scaled to zero ⇒ empty set); (i) output ordering is deterministic.
- [x] T010 [US1] `src/route-exposure.ts` — implement `listProjectServices(api, project, signal)` (one `GET /api/v1/namespaces/{project}/services` `list`, kind label `services`, status-class-only outcome via the same mapping shape as `pod-images.ts`) and the pure `resolveRouteExposure` per plan Design note 3: backends = `spec.to` + `spec.alternateBackends[]`; kind `Service` or absent; weight absent ⇒ 100; Services indexed by name within the Project; qualifying selector rules and pod liveness per research R5. No logging of selectors or label values.
- [x] T011 [P] [US1] `test/importer.test.ts` + `test/pod-fixtures.ts` — failing importer-level tests using the injectable `ApiFactory` with Services, labelled pods, Routes with `to`/`alternateBackends`, and the option on: workload instances carry `observedTopology` ATTACHED_TO entries whose `targetExternalId` equals the yielded Route asset's `externalId`; empty arrays when nothing reaches a workload; **every** yielded asset passes `validateDiscoveredAsset`; entries target only Routes yielded in the same run; re-running the same fixture yields identical declarations; CronJob/Job and StatefulSet/DaemonSet owner chains work.
- [x] T012 [US1] `src/importer.ts` (byte-safe edit) — when `parsed.importObservedTopology`: per Project call `readProjectPods` once (shared with the SBOM pass when `includePodImageSbom` is also on — refactor the SBOM branch to consume the same result, FR-020), `listProjectServices`, then `resolveRouteExposure`; pass `{ entries }` for every workload of a fully-read Project to `workloadAsset`; yield Routes in the same Project loop as today; log one `openshift observed topology` info line with counts and marker status only (no names, selectors, labels, tokens).
- [x] T013 [P] [US1] `packages/backend/test/integration/observed-topology.test.ts` — add an OpenShift-shaped case (subject: CONTAINER workload instance with `ATTACHED_TO` to a `NETWORK` Route component, `provider: OPENSHIFT`) exercised through both the Hub completion path and the remote-agent completion path: claims are written when `scope.importObservedTopology` is true, refreshed on re-run, replaced on change, cleared by `[]`, preserved when the field is absent, and hidden (not deleted) when the option is disabled. No `packages/backend/src` change expected; if the test exposes one, stop and record it in plan.md before changing source.
- [x] T014 [P] [US1] `playwright/mocks/openshift/server.ts` — add scenario `topology`: Project `shop` with Services (`web` selecting `app=web`; `api` selecting `app=api`), a Route with `to: web` and `alternateBackends: [api]` (weights 100/50), a second Route to `web`, workloads `web` (Deployment) and `api` (Deployment) whose labelled pods are owned through ReplicaSets, and `services` list responses in every other scenario returning `[]`; update the scenario header comment and sanitized request log (path/method/scenario only).
- [x] T015 [US1] `playwright/tests/importers/openshift-observed-topology.spec.ts` — NEW: create an OpenShift importer config with `importObservedTopology` off and run it (workload Topology tab shows no rows); enable the option via the importer edit form (schema-driven boolean) and run again; assert the `web` workload's Topology tab lists both Routes with provenance, the `api` workload lists one, a Route Component's Topology tab lists the attached workloads under observed workloads, and re-running keeps one row per fact. Follow existing helpers/fixtures used by `openshift-sbom-declared-edges.spec.ts`.

**Checkpoint**: US1 independently testable — unit, backend, and e2e green.

---

## Phase 4: User Story 2 — Anything not explicitly resolvable is never reported (Priority: P1)

**Goal**: fail-closed admission and non-failing degradation; no partial authoritative sets.

**Independent Test**: negative-case fixtures emit nothing unsupported; unreadable chains omit the field with a marker and never fail the run.

- [x] T016 [P] [US2] `test/route-exposure.test.ts` — extend with failing negative tests: Service without selector, with empty selector, and `spec.type: ExternalName` select nothing; Route backend naming a missing Service yields nothing and does not affect other workloads; backend `kind` other than `Service` ignored; weight `0` excluded while absent weight counts; a Route/Service/workload sharing only a name, host fragment, annotation, or port yields nothing; terminated (`Succeeded`/`Failed`) and `deletionTimestamp` pods yield nothing; a not-ready but running pod still counts; pods owned by a bare Pod, an unowned Job, or an unsupported kind contribute nothing and do not alter other workloads' sets; selector values must all match (superset labels match, subset do not).
- [x] T017 [P] [US2] `test/pod-degradation.test.ts` — extend with failing tests (option on, `includePodImageSbom` off and on): Services list 403 ⇒ run succeeds, every workload in that Project omits `observedTopology` and carries `details.capabilities.observedTopology = { status: "FORBIDDEN", message }`, Routes/PVC/workload inventory unchanged; Services 404 ⇒ `UNAVAILABLE`; pod/ReplicaSet/ReplicationController/Job list 403/404/500 or incomplete ⇒ same omit-plus-marker with `OK` never reported; the Cluster asset carries `capabilities.observedTopology` with the worst marker; one degraded Project does not affect a fully-read sibling Project; 401, a TLS failure, and abort still fail/cancel; with both options on, a pod-read failure degrades both the SBOM and topology markers from the one read.
- [x] T018 [P] [US2] `test/pod-redaction.test.ts` / `test/redaction.test.ts` — failing tests: tokens, cluster error bodies, selectors, label values, pod IPs, and Service cluster IPs never appear in emitted assets, markers, error messages, or logger calls with the option on; Service/pod fields outside the data-model allowlist are never copied into `details`/`rawConfig`.
- [x] T019 [US2] `src/route-exposure.ts` + `src/importer.ts` (byte-safe edit) — implement the degradation paths from T016–T018: a non-OK Services outcome or non-OK shared pod outcome produces `{ marker }` for every workload of the Project and folds into a run-level worst marker (reuse `worstMarker`) written to the Cluster `capabilities.observedTopology` (only when the option is on, always `OK` or a worse marker); propagate 401/TLS/abort via the existing `mustPropagate` path; messages are status-class-only.
- [x] T020 [US2] `test/importer.test.ts` — failing-then-passing assertion that a same-run-only target rule holds: topology never names a Route that was not yielded in the run (Project excluded by filters, Route API `404`/not served ⇒ every workload reports `[]`, `routes` capability marker unchanged), and a selector-matching Service in a different Project never attaches a workload.

**Checkpoint**: US2 independently testable — negative and degradation suites green; US1 still green.

---

## Phase 5: User Story 3 — Administrators understand and control the rollout and its new access (Priority: P2)

**Goal**: documented option, extra permission, honest copy, and ratified decisions.

**Independent Test**: a new administrator can enable the option from the form and guide, grant the one new permission, and toggle it off without losing inventory.

- [x] T021 [P] [US3] `test/rbac-coverage.test.ts` — extend (failing first): run with `importObservedTopology: true` (and again with both opt-ins) via `runDetailed`; assert every recorded request is granted by the documented ClusterRole including `services` (core group, `list`), still nothing on `secrets`/`configmaps`/`serviceaccounts`/`imagestreams`/`buildconfigs`, no write or `watch` verbs; with the option off assert no `services` request is recorded (SC-002).
- [x] T022 [US3] `docs/importers/openshift.md` — add an "Optional: observed topology" section (default off; the single `ATTACHED_TO` relation and its direction; the Route → Service → live pod → workload chain and that pods are matched by labels and mapped by owner references; scaled-to-zero ⇒ no attachment; exclusions: Services not imported, no mounts or placement, readiness ignored, nothing inferred from names/ports/traffic; failure markers and that the run still succeeds; what disabling does — rows hidden, not deleted); add the `services` rule to the ClusterRole block and update the comment/prose so pods/controllers read "used when `includePodImageSbom` or `importObservedTopology` is on"; add a Common-failures row for the `observedTopology` marker; update the "Not imported yet" paragraph. Then run `pnpm --filter @componode/backend docs:importers` so the generated field table gains the new option.
- [x] T023 [P] [US3] `researches/adrs/ADR-136-observed-component-topology.md` — append `## Amendment 3 — OpenShift carrier (spec 099)`: OpenShift is the second carrier; `ATTACHED_TO` may target a `NETWORK` Route component and then means the workload instance is currently reached through that Route (live-pod evidence, relation set still exactly three); add the `**Amended by**` back-pointer line.
- [x] T024 [P] [US3] `researches/adrs/ADR-138-openshift-importer.md` — append `## Amendment 4 — Observed topology carrier (spec 099)`: opt-in `importObservedTopology`; chain and evidence basis (Service selector vs live pod labels, owner-reference mapping); weight-zero/ExternalName/selector-less rules; scaled-to-zero ⇒ empty set; Services read-only and not imported; added `services` `list` permission; enrichment failure policy (scoped extension of Amendment 3 item 4); version `1.2.0`; follow-ups unchanged (Route TLS, mounts/placement, Operators/ImageStreams/BuildConfigs, Hub-managed targets, registry credential). Add the `**Amended by**` back-pointer and update `researches/architecture-decisions.md` amends lists for ADR-136 and ADR-138.
- [x] T025 [US3] `playwright/tests/importers/openshift-observed-topology.spec.ts` — add the rollout-control scenarios: the importer form shows the observed-topology boolean off by default with its help text; disabling the option after claims exist hides the Topology rows without deleting inventory; the `services-forbidden` mock scenario (add it to `playwright/mocks/openshift/server.ts`, Services list answers 403) leaves the run `COMPLETED`, inventory intact, prior topology rows preserved, and shows the `observedTopology` capability marker on the Cluster.

**Checkpoint**: US3 independently testable; docs, ADRs, RBAC proof, and rollout e2e done.

---

## Phase 6: User Story 4 — Existing surfaces and contracts stay stable (Priority: P3)

**Goal**: option-off is byte-identical; existing UI renders OpenShift attachments through current paths.

**Independent Test**: opt-off fixtures and non-OpenShift suites unchanged; the Product disclosure shows the Route.

- [x] T026 [P] [US4] `test/importer.test.ts` — failing-then-passing regression: with the option off (absent and explicit `false`) the yielded assets are deep-equal to the spec 098 baseline for the same fixtures (no `observedTopology`, no `observedTopology` capability on workloads or Cluster) and the fake cluster records **no** `services` request and no extra pod request when `includePodImageSbom` is also off; with `includePodImageSbom` on and topology off, pod/controller requests are exactly the 098 set.
- [x] T027 [P] [US4] `playwright/tests/importers/openshift-observed-topology.spec.ts` — add: a Product depending on the `web` workload shows the Route under **Components → Supporting infrastructure** as a distinct supporting target with factual copy; the Route and its attached workloads show hidden/empty states honestly when the option is disabled; no new topology authoring, suppression, or traversal controls appear on these surfaces.
- [x] T028 [US4] `packages/frontend/src/ux/components/catalog/component-topology.tsx` and `product-supporting-infrastructure.tsx` — review the factual copy ("network attachments") against Route targets; change nothing unless it is wrong. If a copy tweak is required, add the failing frontend unit test first, keep wording factual, and record it in plan.md; otherwise record "no change required" in `research.md` R8.
- [x] T029 [P] [US4] Regression sweep: run `pnpm --filter @componode/importer-docker test`, `pnpm --filter @componode/importer-kubernetes test`, `pnpm --filter @componode/core test`, and `pnpm --filter @componode/backend test:unit` unchanged and green (FR-023, SC-007).

**Checkpoint**: all four stories green; opt-off identical.

---

## Phase 7: Polish & cross-cutting

- [x] T030 [P] `docs/roadmap.md` — add the `099-openshift-observed-topology` entry under Shipped and trim the observed-topology item from the OpenShift follow-ups in **Next** (keep Route TLS tracking, Operators/ImageStreams/BuildConfigs, Hub-managed targets, registry credential, and add mounts/placement as a possible later carrier slice).
- [x] T031 `specs/099-openshift-observed-topology/spec.md` — flip `Status` from `Draft` to `Shipped` in the ship commit.
- [x] T032 Documentation impact gate (AGENTS.md § Documentation): audit the final diff; run `pnpm --filter @componode/backend docs:api:check`, `docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`, `docs:oracle:check` (no `openapi.yaml`, schema, or sidebar change is expected).
- [x] T033 Verification: `pnpm lint && pnpm typecheck && pnpm test && pnpm build` for every changed package (at minimum `importer-openshift` and `backend`) plus the root build; then `cd playwright && pnpm e2e --grep "openshift"` (and the full suite before the PR).
- [x] T034 Run the quickstart (`specs/099-openshift-observed-topology/quickstart.md`) end to end and fix any drift between it and the shipped behavior.

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2**: T001 is quick and can overlap Phase 2 test-writing, but its result gates Phase 3's backend task (T013).
- **Phase 2** blocks all stories: T003 needs T002; T005 needs T004; T007 needs T006; T008 any time after T003.
- **US1 (Phase 3)** needs Phase 2. T009→T010; T011→T012; T013, T014 parallel; T015 needs T012 + T014.
- **US2 (Phase 4)** extends US1's module/importer wiring: T019 after T016–T018 (tests first) and after T010/T012.
- **US3 (Phase 5)**: T021 needs T012; T022 needs T003 (generated table) and the final behavior; T023/T024 parallel and independent of code; T025 needs T014.
- **US4 (Phase 6)**: T026 after T012; T027 after T015; T028 after T015.
- **Polish** last; T031/T030 land in the ship commit.

## Parallel Opportunities

- Phase 2: T002, T004, T006 (distinct test files) in parallel, then T003/T005/T007 in parallel.
- Phase 3: T009, T011, T013, T014 in parallel.
- Phase 4: T016, T017, T018 in parallel.
- Phase 5: T021, T023, T024 in parallel.
- Phase 6: T026, T027, T029 in parallel.

## Implementation Strategy

**MVP** = Phases 1–3 plus the degradation core of Phase 4 (T016–T019): without fail-closed admission and marker degradation the P1 story is not safe to ship, so US1 and US2 land together. Then US3 (docs, RBAC proof, ADRs) and US4 (regression + surface verification), then polish and ship.

---

## Phase 8: Convergence

- [x] T035 Add `.changeset/openshift-observed-topology.md` following the spec 098 precedent (`.changeset/openshift-sbom-declared-edges.md`): a minor bump for the affected packages describing the opt-in `importObservedTopology` OpenShift carrier, the added read-only `services` permission, and that Services are read but not imported, per plan: Release process / docs/release.md (missing)
- [x] T036 Track and verify the agent lockstep test fix: `packages/agent/test/openshift-executor.test.ts` pins the OpenShift manifest version (now `1.2.0`); confirm it passes and that no other test or doc pins `1.1.0` for `openshift` (`grep -rn "1.1.0" packages/*/test docs | grep -i openshift`), per T008 (partial)
- [x] T037 Complete the T033 verification that did not finish locally: run `pnpm --filter @componode/backend test:unit` and the OpenShift/topology/remote-run backend integration files (`vitest.integration.config.ts` with `observed-topology`, `remote-run`, `openshift-import`, `openshift-auto-groups`, `openshift-provider-migration`), confirm only the pre-existing `trust-proxy.test.ts` timeout (also failing on clean `main`) remains, then `pnpm lint`, `pnpm typecheck`, and `pnpm build` and mark T033 done, per T033 (partial)

---

## Phase 9: Review

- [x] T038 Replace the inline marker shape on `WorkloadTopology.marker` with the shared `BomCapabilityMarker` in `packages/importer-openshift/src/mapping.ts` (code-review: standards)
- [x] T039 Compute the workload key once per workload in `packages/importer-openshift/src/importer.ts` instead of repeating the `workloadKey(...)` expression (code-review: standards)
- [x] T040 Say "live pods" (not "running pods") in `docs/importers/openshift.md` where the doc describes which pods count (code-review: standards)
- [x] T041 Add the `topology` and `services-forbidden` mock scenarios to the OpenShift row of `playwright/coverage-matrix.md` (code-review: standards)
