# Tasks: OpenShift Pod-Image SBOM and Declared-Edge Carrier

**Input**: Design documents from `/specs/098-openshift-sbom-declared-edges/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R12), data-model.md, contracts/importer-config.md, quickstart.md

**Tests**: Included — constitution VI (test-first) is non-negotiable: every surface sequences a failing test before its implementation. FR-016 requires `validateDiscoveredAsset` on every emitted asset in importer tests; FR-019 requires Playwright coverage.

**Organization**: Grouped by user story so each can be implemented and tested independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: US1 (pod-image SBOM inventory), US2 (declared edges), US3 (degradation safety), US4 (docs/RBAC)

All importer paths are under `packages/importer-openshift/`; core under `packages/core/`.

---

## Phase 1: Setup — harden the shared registry resolver (research R5)

**Purpose**: FR-013. The resolver is shared by Docker/Kubernetes/OpenShift, so it is hardened once in `core`, backward-compatibly, before any OpenShift code calls it.

- [x] T001 [P] `packages/core/test/utils/oci-referrers.test.ts` — extend with failing tests (stub `globalThis.fetch`): (a) a request exceeding `REGISTRY_TIMEOUT_MS` (15 000 ms, use fake timers) rejects with a timeout error carrying no URL query; (b) a response body larger than `REGISTRY_MAX_BYTES` (8 MiB) is rejected while streaming, not buffered; (c) a 3xx response is an error with `.status` set and is never followed (`redirect: "manual"` asserted on the fetch init); (d) a `WWW-Authenticate` realm that is `http:` or carries userinfo is refused (anonymous token never fetched) and the request surfaces the original 401 as `FORBIDDEN`; (e) the bearer token is sent only to the registry host that issued the challenge; (f) `fetchImageBom(ref, { signal })` aborts when the signal aborts; (g) existing behavior unchanged when no options are passed (referrers → manifest → blob chain, CycloneDX + SPDX, `edges` still returned)
- [x] T002 `packages/core/src/utils/oci-referrers.ts` — implement T001: export `REGISTRY_TIMEOUT_MS = 15_000` and `REGISTRY_MAX_BYTES = 8 * 1024 * 1024`; `makeRegistryClient(registry, options?: { signal?: AbortSignal })` wraps every `fetch` (registry and token realm) with `AbortSignal.any([options.signal, AbortSignal.timeout(REGISTRY_TIMEOUT_MS)])`, `redirect: "manual"`, 3xx → error with `.status`, size cap via streamed read; realm must parse as `https:` with empty username/password; `fetchReferrersBom(ref, options?)` and `fetchImageBom(repoDigest, options?: { signal?: AbortSignal })` thread the option; error messages never include query strings or response bodies; re-export the new option type from `packages/core/src/index.ts`
- [x] T003 Run `pnpm --filter @componode/core test && pnpm --filter @componode/importer-docker test && pnpm --filter @componode/importer-kubernetes test` — existing carriers stay green unchanged (SC-006 regression guard)

**Checkpoint**: core resolver hardened; Docker and Kubernetes suites unchanged and green.

---

## Phase 2: Foundational — config, manifest, asset mapping (blocks all stories)

**Purpose**: The config/manifest surface and the mapping hook every story needs.

- [x] T004 [P] `test/config.test.ts` — extend with failing tests: `includePodImageSbom` and `importDeclaredEdges` default `false`; `importDeclaredEdges: true` without `includePodImageSbom: true` is rejected with the issue on path `["importDeclaredEdges"]` and message "Declared-edge import requires the pod-image SBOM inventory"; both `true` accepted; unknown keys still rejected (`.strict()`); `openshiftConfigSchema.partial()` still parses (testSecrets precedent — the refine must not break `.partial()`, so apply it via `.superRefine` on the full schema export and keep a separate un-refined `baseSchema` for `.partial()`); the `importDeclaredEdges` describe string equals verbatim "Import declared dependencies as catalog edges. Imported dependencies are added to the catalog without review. You can hide any edge later."; no TLS-skip, registry-credential or target-registry field exists
- [x] T005 `src/config.ts` — add the two booleans (default `false`, describe strings per contracts/importer-config.md), keep `.strict()`, add the dependent-toggle refinement; export the un-refined base object for `testSecrets` if needed. Update `src/importer.ts` `testSecrets` to keep using the partial form
- [x] T006 [P] `test/mapping.test.ts` — failing tests: `workloadAsset(ctx, project, labels, workload, bom?)` with no `bom` returns an asset identical to today (no `bomEntries`, no `relationships`, no `details.capabilities`); with `bom = { entries, marker }` sets `bomEntries` and `details.capabilities.bomInventory = marker` and no `relationships`; with `bom = { marker }` (marker-only) sets the marker only and neither field; every variant passes `validateDiscoveredAsset`
- [x] T007 `src/mapping.ts` — extend `workloadAsset` with the optional `bom` parameter per T006 (a plain data argument; relationship construction stays in the importer, mirroring Kubernetes). No behavior change when omitted
- [x] T008 `src/manifest.ts` + `test/` manifest assertion in `test/config.test.ts` — `version: "1.1.0"`, `declaredEdgesConfigKey: "importDeclaredEdges"`; `secrets` unchanged (`token`, optional `caCert`)
- [x] T009 Verify FR-014 / research R9: `grep -rn "declaredEdgesConfigKey" packages/backend/src packages/frontend/src packages/agent/src` and confirm no allowlist enumerates carrier importer names; record the result in `specs/098-openshift-sbom-declared-edges/research.md` under a new "R9 verification result" line. If an enumeration exists, add the OpenShift entry plus a test in the owning package and note it in plan.md

**Checkpoint**: config + manifest + mapping tests green; backend untouched (or the gap recorded).

---

## Phase 3: User Story 1 — Pod-image SBOM inventory on workloads (P1) 🎯 MVP

**Goal**: With `includePodImageSbom` ON, each workload carrying resolvable running images gains `bomEntries`; OFF output and traffic are unchanged.

**Independent Test**: `pnpm --filter @componode/importer-openshift test` — a recording `ApiReader` plus a stubbed registry produce `bomEntries` for all five kinds, once-per-digest fetch, union across images, and OFF-mode makes zero pod/registry requests.

### Tests for User Story 1 (write first, confirm failing)

- [x] T010 [P] [US1] `test/pod-images.test.ts` — NEW failing tests for `collectProjectPodImages(api, project, workloads, signal)`: (a) Pod → ReplicaSet → Deployment, Pod → ReplicationController → DeploymentConfig, Pod → Job → CronJob, Pod → StatefulSet, Pod → DaemonSet each map to the imported workload key `{Kind}/{name}`; (b) pods whose owner chain ends at a kind/name not among the imported workloads are ignored; orphan pods ignored; (c) digest taken from `status.containerStatuses[].imageID` and `initContainerStatuses[].imageID`, `docker-pullable://repo@sha256:…`, `cri-o` plain `repo@sha256:…`, and `scheme://` stripped via `parseRepoDigest`; a digest-pinned `spec.containers[].image` is used when `imageID` is absent; tag-only image with no parseable `imageID` ⇒ `digestRef: null`; (d) images deduplicated per workload by spec image; (e) paginated lists use the existing `ApiReader.list` and request exactly `pods`, `replicasets`, `replicationcontrollers`, `jobs` for the Project (path assertions: `/api/v1/namespaces/{p}/pods`, `/apis/apps/v1/namespaces/{p}/replicasets`, `/api/v1/namespaces/{p}/replicationcontrollers`, `/apis/batch/v1/namespaces/{p}/jobs`) and nothing else; (f) the controller lists are skipped when the Project has no pods
- [x] T011 [P] [US1] `test/pod-sbom.test.ts` — NEW failing tests for `buildPodImageBoms(imagesByWorkload, { fetchImageBom, signal })`: (a) each distinct digest fetched exactly once across workloads; (b) entries from several images are unioned per workload, each restamped `evidenceDetail = "openshift:pod-spec:image:{spec image}"`; (c) CycloneDX and SPDX fixtures (reuse core fixtures) produce equivalent entry sets; (d) `edges` present ⇔ `entries` present, union deduped on `(from,to)`, target-side `SPDX_EDGE_SUBJECT` resolved to `docker-image:{digestRef}`, source-side sentinel intact (Kubernetes `k8s-pods.ts` contract); (e) marker is `OK` when ≥1 image resolved, otherwise the worst of the failures (rank OK < UNAVAILABLE < FORBIDDEN < ERROR); (f) image with `digestRef: null` degrades `UNAVAILABLE` without a fetch; (g) the `MAX_DISTINCT_IMAGES = 500` cap: images beyond it (deterministic first-seen order) degrade `UNAVAILABLE` "image budget exhausted" with no fetch; (h) fetch concurrency never exceeds 4 and each fetch receives the run signal
- [x] T012 [P] [US1] `test/importer.test.ts` — failing importer-level tests (`mockApi` factory + stubbed `fetchImageBom` injected via a new constructor option): (a) opted-in run over the baseline fixtures yields `bomEntries` on Deployment, DeploymentConfig, StatefulSet, DaemonSet and CronJob workloads and on no Project/Route/PVC/Cluster asset; (b) every yielded asset passes `validateDiscoveredAsset` (FR-016); (c) OFF run records zero pod/ReplicaSet/ReplicationController/Job requests and zero registry calls and equals the 097 output deep-equal; (d) opted-in workload with a scaled-to-zero Deployment (no pods) yields marker-free output identical to OFF for that workload — no `bomEntries`; (e) Projects excluded by `projectInclude`/`projectExclude`/`includeSystemProjects: false` never get pod requests; (f) second identical run output is deep-equal (idempotent)

### Implementation for User Story 1

- [x] T013 [US1] `src/pod-images.ts` — NEW: `collectProjectPodImages` per T010. Consumes `ApiReader.list` only; builds the owner index from `ownerReferences` (≤2 hops, kind+name keys, no name parsing); returns `Map<workloadKey, Map<specImage, digestRef | null>>` plus a per-Project outcome (`ok` | `{ status: "FORBIDDEN"|"UNAVAILABLE"|"ERROR", message }`) — failures are caught here and mapped (403→FORBIDDEN, 404→UNAVAILABLE, others→ERROR; 401, TLS and abort errors rethrow); messages built from kind + status class only, never body, token or path query
- [x] T014 [US1] `src/pod-sbom.ts` — NEW: `buildPodImageBoms` per T011, porting the `collectPodImageBoms` assembly from `packages/importer-kubernetes/src/k8s-pods.ts` (no import from another importer — ADR-065): run-level `bomByDigest` cache shared across Projects, `prefetchOrdered` concurrency 4, `MAX_DISTINCT_IMAGES = 500`, worst-marker ranking, evidence restamp, edge union with target `SUBJECT` resolved
- [x] T015 [US1] `src/importer.ts` — wire the pass: when `parsed.includePodImageSbom`, after `discovery.listProjectResources(name)` call `collectProjectPodImages`, resolve each Project's digests through `buildPodImageBoms`, and pass the per-workload `PodImageBom` to `workloadAsset`; accept an injectable `fetchImageBom` in the constructor (default: core `fetchImageBom` bound to `{ signal: context.signal }`) for unit tests; when OFF, never construct the enrichment (no extra requests); `context.logger.info` counts only (workloads with images, digests fetched, images degraded) — no refs with credentials, no bodies
- [x] T016 [US1] Run `pnpm --filter @componode/importer-openshift test && pnpm --filter @componode/importer-openshift typecheck && pnpm --filter @componode/importer-openshift lint` — T010–T012 green

**Checkpoint**: US1 independently shippable — workloads carry BOM entries; no edges emitted.

---

## Phase 4: User Story 2 — Declared dependency edges (P1)

**Goal**: With `importDeclaredEdges` ON (requires `includePodImageSbom`), bom-bearing workloads carry `relationships[]` and run-wide `LIBRARY` assets are yielded.

**Independent Test**: opted-in importer test run emits workload→package and package→package declarations resolving through the shared helpers, `LIBRARY` assets once per identity with the run-wide edge union, authoritative-empty `relationships` for graph-less SBOMs, and none of it when the switch is OFF.

### Tests for User Story 2

- [x] T017 [P] [US2] `test/declared-edges.test.ts` — NEW failing importer-level tests mirroring `packages/importer-kubernetes/test/declared-edges.test.ts` (research precedent): (a) workload `relationships` = `SUBJECT → pkg` edges as `{ type: "DEPENDS_ON", targetExternalId: <normalized purl identity> }` resolved onto the workload's own externalId; `pkg → SUBJECT` yields `targetExternalId === "docker-image:{digestRef}"`; (b) one `LIBRARY` asset per unique normalized purl per run carrying the **run-wide union** — two workloads/images sharing package P where only the second SBOM declares `P → Q` ⇒ the single P yield carries `P → Q` (Docker T013 regression guard); (c) graph-less SBOM ⇒ workload `relationships` present and `[]`, `LIBRARY` assets yielded without `relationships`; (d) degraded/no-image workloads (no pods, registry failure, pods list forbidden) ⇒ `relationships` absent and no `LIBRARY` contribution; (e) partial coverage — one resolving + one failing image ⇒ `bomEntries` + `relationships` for the resolved set only; (f) `includePodImageSbom` ON + `importDeclaredEdges` OFF ⇒ `bomEntries` only, zero `relationships`, zero `LIBRARY`; (g) every emitted asset incl. `LIBRARY` passes `validateDiscoveredAsset`; (h) libraries yield after all Project assets and before the Cluster asset; (i) LIBRARY identity/slug equal core helper output (`pkg-{type}-{name}`)

### Implementation for User Story 2

- [x] T018 [US2] `src/importer.ts` — when `parsed.importDeclaredEdges` and a workload received `bom.entries`: set `asset.relationships = dependsOnRels(edges with source SUBJECT → asset.externalId, asset.externalId)` using the core helpers (`dependsOnRels`, `indexBomEntries`, `buildLibraryAsset`, `SPDX_EDGE_SUBJECT`); feed run-level `libraryEntries`/`libraryEdges`; drain `buildLibraryAsset(purlIdentity, entry, dependsOnRels(allEdges, purlIdentity))` after the last Project and before the Cluster asset, validating each with `validateDiscoveredAsset`. Field presence rule: `relationships` present exactly when `bomEntries` present
- [x] T019 [US2] Run `pnpm --filter @componode/importer-openshift test` — T017 green; confirm T012 (OFF output unchanged) still green

**Checkpoint**: US1 + US2 complete at importer level.

---

## Phase 5: User Story 3 — Degradation never damages the catalog (P1)

**Goal**: Pod/registry/enrichment problems and non-completed runs never fail the run, retire data, or leak secrets.

**Independent Test**: importer tests across forbidden pods, failing registries, scale-to-zero and secret-redaction; plus request-path recorder proving the ClusterRole contract.

### Tests for User Story 3

- [x] T020 [P] [US3] `test/pod-degradation.test.ts` — NEW failing tests: (a) pod list 403 for a Project ⇒ run completes (no throw), that Project's workloads yield with no `bomEntries`/`relationships`, marker `FORBIDDEN`, other Projects still enriched; (b) pod list 404 ⇒ `UNAVAILABLE`; (c) expired continue token / truncated pod page / request-budget exhaustion on the pod lists ⇒ `ERROR` marker, no partial authoritative set, run completes; (d) a 401 or TLS error during enrichment still propagates and fails the run; (e) registry 401/403/404/5xx/timeout ⇒ per-image degrade with worst-wins marker, run completes; (f) workload keeps `OK` and `bomEntries` when ≥1 image resolves while a sibling fails, and the failed image's entries are absent (partial coverage authoritative); (g) abort signal mid-enrichment ends the run without yielding partial BOM data; (h) Cluster asset `capabilities.podImageSbom` reports the worst marker across Projects and is absent when OFF; (i) inventory failures (workload 403) still fail the run exactly as in 097 (ADR-138 A1 unchanged)
- [x] T021 [P] [US3] `test/redaction.test.ts` — extend: with enrichment ON and failing cluster/registry responses whose bodies/headers contain the token, CA text and a fake pull secret, assert none of them appears in thrown errors, markers, `details`, logger calls, or `rawConfig`; registry refs in markers never include query strings
- [x] T022 [P] [US3] `test/rbac-coverage.test.ts` — NEW: run an opted-in importer pass with a recording `ApiReader`; collect `{apiGroup, resource, verb}` for every request; parse the `ClusterRole` YAML from `docs/importers/openshift.md` (fenced block) and assert every request is granted by it, that no rule mentions `secrets`, `configmaps`, `serviceaccounts`, `imagestreams`, `buildconfigs`, that all verbs are `get`/`list`, and that the run made zero requests for those resources (SC-005, FR-011)
- [x] T023 [US3] `src/importer.ts` / `src/pod-images.ts` / `src/pod-sbom.ts` — fix whatever T020–T022 expose (this task exists because the degrade/redact paths are implemented across T013–T015; keep behavior changes minimal and covered). Add the Cluster asset `podImageSbom` capability marker in `src/mapping.ts` `clusterAsset` (accept the worst marker; omitted when `includePodImageSbom` is OFF)

**Checkpoint**: all P1 stories complete; degradation and secrecy proven in unit tests.

---

## Phase 6: User Story 4 — Docs, ADRs and RBAC (P2)

**Goal**: Guide, ADR amendment, generated docs and roadmap reflect the capability (FR-017, FR-018, FR-020).

**Independent Test**: `docs:importers:check`, `docs:oracle:check`, `docs:sidebar:check` pass; T022 passes against the updated guide.

- [x] T024 [US4] `docs/importers/openshift.md` — update prose (outside the `<!-- GENERATED -->` region): new "Pod-image SBOMs and declared edges" section (what is imported, both switches, review-bypass/hide-later semantics, `includePodImageSbom` requirement); update the documented `ClusterRole` YAML adding `pods`, `replicationcontrollers` (core), `replicasets` (apps), `jobs` (batch) with `get`,`list` and a comment that they are needed only when `includePodImageSbom` is ON; keep "no `secrets`" statement; document anonymous registry pull, private/internal-registry degradation, ImageStream behavior (objects never read; pod-reported digests used), Hub/Agent registry egress, markers and what each means, and the "failure to read pods never fails a run" rule; add common-failure rows
- [x] T025 [US4] Regenerate `docs:importers`: `pnpm --filter @componode/backend docs:importers` then `docs:importers:check`; never hand-edit the generated region
- [x] T026 [P] [US4] `researches/adrs/ADR-138-openshift-importer.md` — append `## Amendment 3 — Pod-image SBOM and declared-edge carrier (2026-12-17, spec 098)` covering: the four new read permissions, enrichment-not-inventory failure policy (scoped exception to Amendment 1), anonymous-only registry access and rejected cluster-sourced credentials, ImageStream objects out / resolved digests in, resolver hardening in core, explicit registry credentials as follow-up; list "Amends: ADR-138 items 4, 7, 12; refines ADR-057 A1 usage, ADR-131 evidence naming, ADR-133 carrier list"
- [x] T027 [P] [US4] Back-pointers per AGENTS.md ADR-fidelity: add `---` + `**Amended by**: ADR-138 Amendment 3` to ADR-133 (carrier note: OpenShift fifth carrier) and ADR-131/ADR-057 where refined; update the amends lists for ADR-138 / ADR-133 in `researches/architecture-decisions.md`
- [x] T028 [P] [US4] Check `docs/architecture.md`, `docs/importers/README`-style indexes, and `docs/ux.md` flag notes for lists of declared-edge carriers or pod-image-SBOM importers (`grep -rn "fourth carrier\|declared-edge carrier\|includePodImageSbom" docs`) and update every enumeration to include OpenShift; run `docs:oracle:check` and `docs:sidebar:check`

**Checkpoint**: docs gates green.

---

## Phase 7: Playwright coverage (FR-019, AGENTS.md testing rule)

- [x] T029 `playwright/mocks/openshift/server.ts` — add scenarios `sbom` and `pods-forbidden`: serve `pods`, `replicasets`, `replicationcontrollers`, `jobs` list endpoints for `pw-shop`/`pw-billing` workloads with owner references (Deployment `web` via ReplicaSet, DeploymentConfig `legacy` via ReplicationController, CronJob `nightly` via Job, StatefulSet `db`, DaemonSet `agent`) and `status.containerStatuses[].imageID` pointing at the docker-engine mock registry's SBOM image (same ref the Kubernetes mock uses); `baseline` serves empty pod lists (OFF/idempotency fixtures stay valid); `pods-forbidden` answers 403 on pod/controller lists only; request log records the list paths (no headers/bodies)
- [x] T030 `playwright/tests/importers/openshift-sbom-declared-edges.spec.ts` — NEW, modeled on `kubernetes-declared-edges.spec.ts` with its own config label/endpoint identity: (a) form shows both switches, edge switch hidden when flag `bomImporterEdges` is OFF, saving `importDeclaredEdges` without `includePodImageSbom` is rejected; (b) `sbom` scenario run: workload `web` gains BOM entries evidenced `openshift:pod-spec:image:`, importer-added `DEPENDS_ON` edges to LIBRARY components marked **Added by importer**, library→library edges exist; (c) identical re-run adds zero duplicates; (d) switching the mock to `pods-forbidden` and re-running completes, BOM rows and edges unchanged, Cluster component's `podImageSbom` marker is `FORBIDDEN`; (e) Hide an edge, re-run, edge stays hidden; (f) opt-ins OFF run produces no pod requests (mock request log) and no LIBRARY components from this config. Reuse helpers from the Kubernetes spec; no `packages/**` edits
- [x] T031 Run `cd playwright && pnpm e2e --grep openshift` — existing `openshift-inventory`/`openshift-failures` specs stay green; new spec green

---

## Phase 8: Polish & cross-cutting

- [x] T032 [P] `docs/roadmap.md` — add `098-openshift-sbom-declared-edges` under **Shipped** (summary: fifth declared-edge carrier + third pod-image SBOM importer, new `pods`/controller read permissions, enrichment-only failure policy, anonymous registry access, resolver hardening, ADR-138 A3) and trim the "OpenShift follow-ups" Next entry to the remaining items (observed topology, Route TLS tracking, Operators/ImageStreams/BuildConfigs, Hub-managed targets, explicit registry credentials)
- [x] T033 [P] `packages/agent` — confirm the lockstep handshake needs no change (importer set unchanged; manifest version bump only): run `pnpm --filter @componode/agent test` and note any manifest-version assertions that need updating
- [x] T034 Add a changeset if the repo's release process requires one for importer/core changes (`docs/release.md`, `.changeset/`): patch/minor entries for `@componode/core` and `@componode/importer-openshift`
- [x] T035 Full verification per quickstart.md: `pnpm lint && pnpm typecheck && pnpm test && pnpm build`, then `pnpm --filter @componode/backend docs:api:check docs:importers:check docs:schema:check docs:sidebar:check docs:oracle:check`; confirm `git diff --stat main...HEAD -- packages/backend packages/frontend` is empty (SC-006)
- [x] T036 Flip `specs/098-openshift-sbom-declared-edges/spec.md` `Status` from `Draft` to `Shipped` in the ship commit (done at Stage 8, listed here so it is not forgotten)

---

## Dependencies & Execution Order

- **Phase 1 → Phase 2 → Phases 3–5 → Phase 6 → Phase 7 → Phase 8.**
- Phase 2 blocks all stories (config, manifest, mapping hook). T009 may run any time after T005.
- US1 (Phase 3) is the MVP and blocks US2 (needs `PodImageBom.edges` and the importer wiring). US3 tests (T020–T022) can be written alongside US1 but pass only after T013–T015; T022 additionally needs T024's ClusterRole block (write the YAML fragment in T024 first, or stub it, then finalize).
- US4 docs (T024–T028) depend on the final ClusterRole from T013's request set; T025 depends on T024 and T008.
- Playwright (Phase 7) depends on Phases 3–4 and the mock work in T029.

### Parallel opportunities

- T001 ∥ T004 ∥ T006 (different files)
- T010 ∥ T011 ∥ T012 (tests, different files); T013 ∥ T014 (modules, different files) before T015
- T017 ∥ T020 ∥ T021 ∥ T022
- T026 ∥ T027 ∥ T028; T032 ∥ T033

## Implementation Strategy

1. **MVP**: Phases 1–3 (resolver hardening → config → pod-image BOM inventory). Shippable on its own; no edge risk.
2. Add US2 (edges) — small, mostly inherited helpers.
3. US3 proves safety before any release; do not skip.
4. US4 + Playwright + roadmap close the AGENTS.md done-criteria.

Explicitly **out of scope**: observed topology (ADR-136), Route TLS tracking (ADR-137), Operators/ImageStreams/BuildConfigs, Hub-managed targets, explicit registry credentials, Syft SBOM generation.

## Phase 8: Review

- [x] T037 [code-review: standards] Align `OpenshiftImporter.version` with the manifest (`1.1.0`) in `packages/importer-openshift/src/importer.ts`.
- [x] T038 [code-review: standards] Index owner kinds through a `Map`, not a plain object, in `packages/importer-openshift/src/pod-images.ts`; add a prototype-name regression test.
- [x] T039 [code-review: spec] Keep the registry timeout and caller abort alive through the body read in `packages/core/src/utils/oci-referrers.ts`; add a stalled-body test.
- [x] T040 [code-review: standards] Record the registry-egress accepted risk in ADR-138 Amendment 3 (item 10).
- [x] T041 [code-review: standards] List the Docker and Kubernetes importers (patch) in `.changeset/openshift-sbom-declared-edges.md`.
