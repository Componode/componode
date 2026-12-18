# Tasks: OpenShift Operators, ImageStreams and BuildConfigs

**Input**: Design documents from `/specs/102-openshift-operators-imagestreams-builds/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R8), data-model.md, quickstart.md

**Tests**: Included — constitution VI (test-first): each change is preceded by a failing test. Every importer unit test exercises `validateDiscoveredAsset`.

**Organization**: US1 = Operators, US2 = ImageStreams, US3 = BuildConfigs, US4 = safety, rollout, docs.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel (different files, no dependency on incomplete tasks)
- Importer paths are under `packages/importer-openshift/`.

**Encoding warning**: `src/importer.ts` may contain non-UTF-8 bytes; Edit/Write refuse such a file. Change it with a byte-safe Python read/replace/write (`errors="surrogateescape"`, preserve line endings), then check `git diff --stat`. Other files are edited normally.

---

## Phase 1: Setup — verify the seams

- [X] T001 Verify in `packages/backend/src/services/importer-edge-pass.ts` that a `DEPENDS_ON` edge declared from a workload/ImageStream/BuildConfig/Operator asset to another same-run asset is accepted for any category, and whether component `DEPENDS_ON` rejects cycles; record the result as R9 in `specs/102-openshift-operators-imagestreams-builds/research.md`.
- [X] T002 Check `src/importer.ts` for non-UTF-8 bytes (`python -c` with `errors="strict"`) and note it in `research.md` R6.

---

## Phase 2: Foundational — config, manifest, discovery (blocks all stories)

- [X] T003 [P] `test/config.test.ts` — failing tests: `importPlatformObjects` defaults `false`, accepts boolean, `importDeclaredEdges` is valid when only `importPlatformObjects` is on, still invalid when none of the three edge sources is on.
- [X] T004 `src/config.ts` — add `importPlatformObjects: z.boolean().default(false)` with a description naming Operators, ImageStreams, BuildConfigs and the extra read-only permissions; extend the `importDeclaredEdges` refine to accept it.
- [X] T005 [P] `test/discovery.test.ts` — failing tests: `listOperators()` lists `operators.coreos.com/v1alpha1` subscriptions and clusterserviceversions cluster-wide; 404 → empty + `operators` capability marker; 403 → rejects with `forbidden: cannot list …`; `listProject` additionally returns `imageStreams` and `buildConfigs` only when requested; 404 on image/build groups → empty + marker; 403 → run-failing error.
- [X] T006 `src/discovery.ts` — add optional-group list specs for `subscriptions`, `clusterserviceversions`, `imagestreams` (`/apis/image.openshift.io/v1`), `buildconfigs` (`/apis/build.openshift.io/v1`); add `listOperators()` and extend `ProjectResources` with optional `imageStreams`/`buildConfigs`, listed only when a flag is passed (option off = zero extra requests).
- [X] T007 [P] `test/platform-objects.test.ts` skeleton — failing import of the new module; `src/platform-objects.ts` created exporting empty typed functions `operatorAssets`, `imageStreamAsset`, `buildConfigAsset`, `matchWorkloadImageStreams`, `matchWorkloadOperator`, `stripGitUrl` (types per `data-model.md`).

**Checkpoint**: config parses, discovery compiles, option off issues no new requests.

---

## Phase 3: User Story 1 — Operators (Priority: P1) 🎯 MVP

**Goal**: one Operator component per Subscription with version/phase status; workloads show their managing Operator.

**Independent test**: fixtures with Subscription+CSV, no installed CSV, failed CSV, cluster-wide CSV copies, workload owned by a CSV.

- [X] T008 [P] [US1] `test/platform-objects.test.ts` — failing tests for `operatorAssets`: one asset per Subscription, externalId `Operator/{package}@{namespace}` qualified by identity, category `CONTAINER_ORCHESTRATION`, resourceType `Operator`, details allowlist (`package`, `channel`, `catalogSource`, `catalogSourceNamespace`, `installedVersion?`, `phase?`, `namespace`, `installPlanApproval`); CSV copies (`olm.copiedFrom`) ignored; status mapping Succeeded→RUNNING, Failed/Replacing/Deleting/Pending/Installing/Unknown→ERROR, no installed CSV→STOPPED with no version; passes `validateDiscoveredAsset`; explicit `projectExclude` drops it, default system-Project filter does not.
- [X] T009 [US1] Implement `operatorAssets` in `src/platform-objects.ts` per T008 (reuse `selectProjects`-style glob matching from `src/filter.ts` for explicit include/exclude only).
- [X] T010 [P] [US1] `test/platform-objects.test.ts` — failing tests for `matchWorkloadOperator`: workload (or its resolved controller owner) `ownerReferences` kind `ClusterServiceVersion` → Operator externalId; copied CSV resolves to original; unknown CSV → none.
- [X] T011 [US1] Implement `matchWorkloadOperator`.
- [X] T012 [US1] `test/importer-platform-objects.test.ts` (new) — failing importer test: with the option on, Operators are yielded; workload details carry `managedBy`; with `importDeclaredEdges` on the workload `relationships` include `DEPENDS_ON` the Operator; option off yields exactly the baseline assets and requests.
- [X] T013 [US1] `src/importer.ts` (byte-safe) — when `importPlatformObjects`: call `listOperators()` once before Projects, yield Operator assets, attach `managedBy` + edge to workloads per R4 (omit `relationships` when SBOM is enabled but unavailable for that workload), set `capabilities.platformObjects`, log counts only.
- [X] T014 [US1] `src/manifest.ts` — version `1.5.0`; description names the new kinds; `src/importer.ts` `version` field to `1.5.0`.

---

## Phase 4: User Story 2 — ImageStreams (Priority: P1)

**Goal**: ImageStream components with tags; workloads show the ImageStream their image came from.

- [X] T015 [P] [US2] `test/platform-objects.test.ts` — failing tests for `imageStreamAsset`: externalId `{project}:ImageStream/{name}`, category `PACKAGE_REGISTRY`, resourceType `ImageStream`, `details.tags[]` = `{name, sourceKind?, sourceRef?, digest?, resolved}` (unresolved tag marked `resolved: false`), no instances; passes `validateDiscoveredAsset`.
- [X] T016 [US2] Implement `imageStreamAsset`.
- [X] T017 [P] [US2] `test/platform-objects.test.ts` — failing tests for `matchWorkloadImageStreams`: exact pod `imageID` digest under exactly one stream → link; digest under two streams → none; no match → none; stream in an excluded Project is never a target; internal-registry reference form matches.
- [X] T018 [US2] Implement `matchWorkloadImageStreams` using the spec 098 pod-image mapping output (no registry contact).
- [X] T019 [US2] `test/importer-platform-objects.test.ts` — failing tests: ImageStreams yielded per selected Project; workload details `imageStreams`; edge `DEPENDS_ON` only with `importDeclaredEdges`; image/build group 404 → marker, run succeeds.
- [X] T020 [US2] `src/importer.ts` (byte-safe) — list ImageStreams with each Project's resources, index them before emitting that Project's workloads, yield assets, attach details/edges.

---

## Phase 5: User Story 3 — BuildConfigs (Priority: P2)

- [X] T021 [P] [US3] `test/platform-objects.test.ts` — failing tests for `buildConfigAsset` and `stripGitUrl`: externalId `{project}:BuildConfig/{name}`, category `JOB`, resourceType `BuildConfig`; details `strategy`, `triggers[]` types only, `outputKind`, `outputImageStream?`, `inputImageStream?`, `gitSource?`, `lastVersion?`; Git URL userinfo and query removed; output to external registry → no `outputImageStream`; passes `validateDiscoveredAsset`.
- [X] T022 [US3] Implement `buildConfigAsset` (allowlist mapping only) and `stripGitUrl`.
- [X] T023 [US3] `test/platform-objects.test.ts` — failing tests for BuildConfig edges: BuildConfig `DEPENDS_ON` its input ImageStream; ImageStream `DEPENDS_ON` its producing BuildConfig only when output stream ≠ input stream; targets only among same-run assets.
- [X] T024 [US3] Implement edge derivation; `src/importer.ts` (byte-safe) yields BuildConfig assets and attaches `relationships` to ImageStream and BuildConfig assets when `importDeclaredEdges` is on.

---

## Phase 6: User Story 4 — Safety, rollout, docs (Priority: P1/P2)

- [X] T025 [P] [US4] `test/platform-redaction.test.ts` (new) — failing canary test: seed webhook `secret`/`secretReference`, `sourceSecret`, `pullSecret`, `pushSecret`, `env` values and a credentialed Git URL; assert no canary appears in any yielded asset JSON or any log line.
- [X] T026 [US4] Ensure the allowlist mappers satisfy T025 (fix mappers, not the test).
- [X] T027 [P] [US4] `test/rbac-coverage.test.ts` — update first (failing): with `importPlatformObjects` on, require grants for `operators.coreos.com` subscriptions/clusterserviceversions, `image.openshift.io` imagestreams, `build.openshift.io` buildconfigs (`get`,`list` only); move `imagestreams` and `buildconfigs` out of SENSITIVE; keep `builds`, `imagestreamtags`, `secrets`, `configmaps`, `*`, write verbs and `watch` forbidden (R7).
- [X] T028 [US4] `docs/importers/openshift.md` — add the new kinds to "What it imports", an "Optional: Operators, ImageStreams and BuildConfigs" section (evidence, relationships, edges need `importDeclaredEdges`, exclusions, system-Project exemption for Subscriptions, what is never read), the additional ClusterRole rules block (marked "only when the option is on"), config field row, failures; correct the "ImageStreams are not read" paragraph. Makes T027 pass.
- [X] T029 [P] [US4] `playwright/mocks/openshift/server.ts` — serve OLM, image and build groups (with a canary secret) and an owned workload; `playwright/tests/importers/openshift-platform-objects.spec.ts` — option on shows Operator/ImageStream/BuildConfig components and workload relationships; option off shows none; update `playwright/coverage-matrix.md`.

---

## Phase 7: Polish & cross-cutting

- [X] T030 `researches/adrs/ADR-138*.md` — append `## Amendment 7 — Operators, ImageStreams and BuildConfigs (2026-12-18, spec 102)` (opt-in, categories, identities, edge carrier reuse, RBAC addition, supersedes decision 7 "Not imported" and Amendment 3 item 6, version 1.5.0); fix the stale "not imported" statements; update `researches/architecture-decisions.md` amends list; add back-pointer in ADR-133 only if it enumerates carriers.
- [X] T031 Run `pnpm --filter @componode/backend docs:importers`, `docs:api:check`, `docs:schema:check`, `docs:sidebar:check`, `docs:oracle:check`; update `docs/architecture.md` importer text if it lists kinds.
- [X] T032 `.changeset/openshift-platform-objects.md` (minor, `@componode/importer-openshift`); `docs/roadmap.md` — mark `102-openshift-operators-imagestreams-builds` shipped, revise Next item 3; `spec.md` Status `Draft` → `Shipped` in the ship commit.
- [X] T033 Run `pnpm --filter @componode/importer-openshift lint && typecheck && test && build`, then `pnpm e2e` targeted with `--grep "openshift"` from `playwright/`; run `quickstart.md`.

---

## Dependencies & Execution Order

- Phase 1 → Phase 2 → US1 (MVP) → US2 → US3 (needs ImageStream identity) → US4 docs/RBAC/e2e → Polish.
- US4 tests T025/T027 may be written early ([P]) but T028 lands after US1–US3 behavior exists.
- All edits to `src/importer.ts` are sequential (T013, T020, T024).

## Implementation Strategy

MVP = Phases 1–3 (Operators). Each story is independently shippable behind the same default-off option, but the PR ships all stories together.


---

## Phase 8: Convergence

- [X] T034 Add an importer test in `packages/importer-openshift/test/importer-platform-objects.test.ts` with `includePodImageSbom`, `importPlatformObjects` and `importDeclaredEdges` all on, asserting a workload's `relationships` hold both its SBOM `DEPENDS_ON` edges and its Operator/ImageStream edges without duplicates, per plan R4 (partial)
- [X] T035 Document in `docs/importers/openshift.md` (Operators section, then run `docs:importers:check`) that a workload's Operator and ImageStream links appear only when the workload's own Project is selected, so workloads in `openshift-*` Projects need `includeSystemProjects`, per FR-008 (partial)


---

## Phase 9: Review

- [X] T036 code-review: spec (HIGH) — FR-012: declare the BuildConfig's output ImageStream as a `DEPENDS_ON` relationship on the BuildConfig (alongside its input, de-duplicated by target) and drop the unrequested ImageStream→BuildConfig reverse edge in `packages/importer-openshift/src/platform-objects.ts` `buildEdges`/`importer.ts`; update tests, `docs/importers/openshift.md`, ADR-138 Amendment 7 item 6, `data-model.md`
- [X] T037 code-review: spec (MEDIUM) — FR-011: narrow `spec.md` FR-011/US2-AC2 wording to exact recorded image digests within the same Project (internal-registry reference matching is not implemented; plan R4/R10 documents it)
- [X] T038 code-review: spec (MEDIUM) — Edge Cases: record an unhealthy Subscription catalog source (`status.conditions` `CatalogSourcesUnhealthy` = `True`) as `catalogSourceHealthy: false` in the Operator details (`platform-objects.ts`), with a test; reword the spec edge case to "recorded in details"
- [X] T039 code-review: spec (MEDIUM) — FR-017: when `importPlatformObjects` is on and a Project's pod read does not complete, set the Cluster `platformObjects` marker to `UNAVAILABLE` with a count-free message naming the Project, in `importer.ts`; add a test in `test/importer-platform-objects.test.ts`
- [X] T040 code-review: spec (LOW) — FR-009: strip userinfo from ImageStream tag `sourceRef` values in `platform-objects.ts` `tagFacts` with a test
- [X] T041 code-review: standards (MEDIUM) — export `str`, `boundedLabels`, `slugOf` and `Labels` from `src/mapping.ts` and import them in `platform-objects.ts` instead of re-declaring them; use `csvKey` from `platform-objects.ts` inside `discovery.ts` `listOperators`
- [X] T042 code-review: standards (LOW) — remove the dead `ERROR_PHASES` branch from `operatorStatus` in `platform-objects.ts`
- [X] T043 code-review (round 2): spec (LOW) — align `spec.md` FR-010/US1-AC4/US2 test/Assumptions and `plan.md` Manager-link wording with the implemented behaviour (workload's own `ownerReferences`; digest-only matching)
