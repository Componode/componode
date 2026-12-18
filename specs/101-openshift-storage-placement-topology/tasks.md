# Tasks: OpenShift Observed Topology — storage mounts and cluster placement

**Input**: Design documents from `/specs/101-openshift-storage-placement-topology/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R7), data-model.md, quickstart.md

**Tests**: Included — constitution VI (test-first) is non-negotiable: each change is preceded by a failing test. Every importer unit test exercises `validateDiscoveredAsset`.

**Organization**: US1 = claim mounts, US2 = cluster placement, US3 = fail-closed admission and degradation, US4 = rollout, docs and stable surfaces.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: parallel (different files, no dependency on incomplete tasks)
- Importer paths are under `packages/importer-openshift/`.

**Encoding warning**: `packages/importer-openshift/src/importer.ts` may contain non-UTF-8 bytes; Edit/Write refuse such a file. Change it with a byte-safe Python read/replace/write (`errors="surrogateescape"`, preserve line endings). Other files are edited normally.

---

## Phase 1: Setup — verify the seams

- [X] T001 Verify genericity: confirm `packages/backend/src/services/observed-topology-normalization.ts` and the claim tables place no restriction on target category/provider for `RUNS_ON` and `MOUNTS`, and that the Topology tab renders `destination`; record a verification line in `research.md` under a new R8.
- [X] T002 Inspect `packages/importer-openshift/src/importer.ts` for non-UTF-8 bytes (`python -c` with `errors="strict"`), and note byte offsets in `research.md` R6 so later edits stay byte-safe.

---

## Phase 2: Foundational — pure resolver and widened mapping types (blocks all stories)

- [X] T003 [P] `packages/importer-openshift/test/storage-topology.test.ts` — failing tests for `resolveWorkloadStorage({ identity, project, workloads, pods, claimNames })` returning per-workload `{ entries } | { unresolved: true }`: empty input; validates every emitted entry set through `validateDiscoveredAsset` on a built workload asset; output is sorted and de-duplicated by (type, target, destination).
- [X] T004 Create `packages/importer-openshift/src/storage-topology.ts` exporting `resolveWorkloadStorage` and `clusterExternalId(identity)` (= `buildExternalId(identity, { kind: "Cluster", name: "cluster" })`); skeleton returning one `RUNS_ON` per workload so T003 skeleton cases pass. Reuse `ProjectPod`, `workloadKey`, `TaggedWorkload`, `buildExternalId`.
- [X] T005 `packages/importer-openshift/src/mapping.ts` — widen `WorkloadTopology.entries` to `DiscoveredObservedTopology[]` (import from `@componode/core`); add a mapping test in `test/mapping.test.ts` that a `MOUNTS` entry with `destination` passes `validateDiscoveredAsset`.

**Checkpoint**: types compile; resolver skeleton green.

---

## Phase 3: User Story 1 — Claim mounts (Priority: P1) 🎯 MVP

**Goal**: each workload reports `MOUNTS` to the same-run PVC components its live pods mount, with the mount path.

**Independent Test**: `pnpm test storage-topology` and importer wiring tests assert mounts for single, multiple, shared, repeated-path, and StatefulSet per-pod claims.

- [X] T006 [P] [US1] `test/storage-topology.test.ts` — failing cases: one claim at one path; one claim at two paths (two entries); two workloads sharing a claim; StatefulSet pods with distinct claims (union, de-duplicated); `initContainers` mounts count; `subPath` ignored (path only); a pod volume with no container mount emits nothing; no persistent volumes emits no `MOUNTS`.
- [X] T007 [US1] `src/storage-topology.ts` — implement mount extraction: for each live pod with `workloadKey`, join `spec.volumes[].persistentVolumeClaim.claimName` to `containers[]`/`initContainers[]` `volumeMounts[].name`; emit `{ type: "MOUNTS", targetExternalId: buildExternalId(identity, { kind: "PersistentVolumeClaim", name, project }), destination: mountPath }`; de-duplicate and sort.
- [X] T008 [P] [US1] `test/observed-topology.test.ts` — failing importer-level tests: with `importObservedTopology` on, a Deployment whose pod mounts claim `data` at `/var/lib/data` yields an instance with that `MOUNTS` entry alongside any `ATTACHED_TO`; a removed mount retires on the next run's set; entries pass `validateDiscoveredAsset`.
- [X] T009 [US1] `src/importer.ts` — (byte-safe edit) build `claimNames` from `res.claims`, call `resolveWorkloadStorage` per Project, and merge its entries with the Route exposure entries into one sorted, de-duplicated `entries` list per workload before `workloadAsset`.

**Checkpoint**: mounts reported alongside Route attachments.

---

## Phase 4: User Story 2 — Cluster placement (Priority: P1)

**Goal**: every workload instance reports exactly one `RUNS_ON` to the same-run Cluster component.

**Independent Test**: fixtures with several Projects/kinds and a scaled-to-zero workload.

- [X] T010 [P] [US2] `test/storage-topology.test.ts` + `test/observed-topology.test.ts` — failing cases: one `RUNS_ON` per workload with target `clusterExternalId(identity)`; scaled-to-zero workload still has placement and no mounts; two Sources yield different Cluster targets; the Cluster asset is yielded in the same run (assert the target equals the yielded Cluster `externalId`).
- [X] T011 [US2] `src/storage-topology.ts` + `src/importer.ts` — add the `RUNS_ON` entry to every workload of a fully-read Project and include it in the merged set (so the set is never empty when authoritative).

**Checkpoint**: placement and mounts both present; Cluster reverse view will list workloads.

---

## Phase 5: User Story 3 — Fail-closed admission and degradation (Priority: P1)

**Goal**: nothing is guessed, partial, or run-failing.

**Independent Test**: fixtures for non-claim volumes, unmounted volumes, unresolved claims, terminated pods, unowned pods, and unreadable pod/controller/Service reads.

- [X] T012 [P] [US3] `test/storage-topology.test.ts` — failing cases: emptyDir/configMap/secret/projected/downwardAPI/hostPath/ephemeral volumes emit nothing and no volume name/host path appears in output; finished and terminating pods contribute nothing; unowned pods contribute nothing and do not affect other workloads; a mounted claim not in `claimNames` marks only that workload `{ unresolved: true }`; an empty/missing `mountPath` marks it unresolved.
- [X] T013 [US3] `src/storage-topology.ts` — implement the admission rules from T012.
- [X] T014 [P] [US3] `test/pod-degradation.test.ts` + `test/observed-topology.test.ts` — failing cases: forbidden/unserved/failed pod, controller or Service list → run succeeds, the Project's workloads omit `observedTopology` (including `RUNS_ON`/`MOUNTS`) and carry `details.capabilities.observedTopology`; an unresolved workload omits the field with an `UNAVAILABLE` count-only marker while siblings keep theirs; the Cluster capability marker reports the worst outcome; no secret/path appears in messages (`test/pod-redaction.test.ts` extended).
- [X] T015 [US3] `src/importer.ts` + `src/mapping.ts` — wire unresolved workloads to a marker-only `WorkloadTopology`, fold their marker into `topologyMarker`, and extend the counts-only log line with `mountedClaims`, `placedWorkloads`, `unresolvedWorkloads`.

**Checkpoint**: degraded paths preserve prior claims and never fail runs.

---

## Phase 6: User Story 4 — Rollout, docs and stable surfaces (Priority: P2)

**Goal**: safe rollout; option-off unchanged; documented; contract surfaces ratified.

- [X] T016 [P] [US4] `test/observed-topology.test.ts` + `test/rbac-coverage.test.ts` — failing/pinning tests: option off → no `observedTopology` and no pod/Service requests; option on → every request still covered by the documented ClusterRole, nothing on secrets/configmaps, no write/`watch` verb; Hub and agent share the same importer entry point (existing equivalence test extended).
- [X] T017 [US4] `src/manifest.ts` version `1.3.0` → `1.4.0`; `src/config.ts` `importObservedTopology` description now names Route attachment, claim mounts and cluster placement; update `test/config.test.ts` if it pins the description.
- [X] T018 [P] [US4] `playwright/mocks/openshift/server.ts` — add pods with `persistentVolumeClaim` volumes and `volumeMounts` (including a claim in an excluded scenario); `playwright/tests/importers/openshift-observed-topology.spec.ts` — failing-then-passing tests: workload Topology tab shows Cluster placement and claim mounts with paths; the claim's and the Cluster's reverse views list the workload; unresolved-claim scenario omits that workload's facts; option-off unchanged. Update `playwright/coverage-matrix.md`.
- [X] T019 [P] [US4] `researches/adrs/ADR-136-observed-component-topology.md` — append `## Amendment 4 — OpenShift storage mounts and placement (spec 101)`; `researches/adrs/ADR-138-openshift-importer.md` — append `## Amendment 6` superseding Amendment 4 item 2 and recording evidence, resolution, failure granularity (R5), no new permission, version `1.4.0`; add `**Amended by**` back-pointers to both and refresh `researches/architecture-decisions.md`.
- [X] T020 [P] [US4] `docs/importers/openshift.md` — update the observed-topology section (three relations, exact evidence, exclusions, no new permission, effect of disabling, scaled-to-zero behavior); run `pnpm --filter @componode/backend docs:importers`; update `docs/architecture.md` if it names carriers.
- [X] T021 [P] [US4] `.changeset/openshift-storage-placement-topology.md` — minor bump for `@componode/importer-openshift`.

---

## Phase 7: Polish & cross-cutting

- [X] T022 Run `pnpm lint && pnpm typecheck && pnpm test && pnpm build` in `packages/importer-openshift`, then root `pnpm build`.
- [X] T023 Run `pnpm e2e --grep openshift` in `playwright/` and fix any failure in tests/mocks only (never app source in test branches).
- [X] T024 Documentation impact gate: `docs:api:check`, `docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`, `docs:oracle:check` (all `pnpm --filter @componode/backend`).
- [X] T025 Ship bookkeeping: `docs/roadmap.md` add `101-openshift-storage-placement-topology` under Shipped and remove storage-mount/placement from Next item 3; flip `spec.md` Status `Draft` → `Shipped` in the ship commit.

---

## Dependencies & Execution Order

- Phase 1 → Phase 2 → Phases 3/4/5 (US1, US2, US3 all edit `storage-topology.ts` and `importer.ts`, so run sequentially in that order) → Phase 6 → Phase 7.
- T003/T006/T008/T010/T012/T014/T016 (tests) precede their implementation tasks and MUST fail first.
- T018–T021 are independent files and may run in parallel after Phase 5.

## Implementation Strategy

MVP = Phases 1–3 (mounts). Add placement (Phase 4), fail-closed admission (Phase 5), then rollout/docs (Phase 6). Validate each checkpoint with the quickstart commands.

---

## Phase 8: Convergence

- [X] T026 Add a Playwright scenario to `playwright/mocks/openshift/server.ts` and `playwright/tests/importers/openshift-observed-topology.spec.ts` in which a pod mounts a claim the run did not import (e.g. `projectExclude`/claim absent): that workload keeps its prior facts and carries an `observedTopology` `UNAVAILABLE` marker with no claim name, while siblings keep theirs, per US3/AC3 and tasks T018 (partial)
- [X] T027 [P] Extend `packages/importer-openshift/test/pod-redaction.test.ts` to assert that no mount path, claim name, volume name, host path or sub-path appears in logs, markers or details when `importObservedTopology` is on, per FR-010 and tasks T014 (partial)
- [X] T028 Correct the `spec.md` Edge Cases bullet about a forbidden PersistentVolumeClaim list: ADR-138 Amendment 1 makes a forbidden inventory kind fail the run (nothing retired), so the bullet must state that outcome instead of "workloads omit topology with a marker"; keep FR-009 unchanged, per spec accuracy and ADR-138 Amendment 1 (contradicts)

---

## Phase 9: Review

- [X] T029 [P] Bound mount paths: in `packages/importer-openshift/src/storage-topology.ts` treat a `mountPath` longer than 1024 characters as unresolved (the workload omits `observedTopology` with the marker), with a failing test first in `test/storage-topology.test.ts` and `test/pod-redaction.test.ts`; rationale: `observed_mounts_claims_claim_identity_unique` includes `destination` so an unbounded value can exceed the btree row limit and fail ingest (code-review: standards, MEDIUM)
- [X] T030 [P] Make `test/storage-topology.test.ts` exercise `validateDiscoveredAsset` by building a workload asset with `workloadAsset` from resolver output and asserting it validates, per AGENTS.md Testing (code-review: standards, LOW)
- [X] T031 [P] Refresh stale comments in `packages/importer-openshift/src/importer.ts` (the "Spec 099 - Route exposure" block) and the `WorkloadTopology` doc in `src/mapping.ts` to describe all three relations; byte-safe edit for `importer.ts` (code-review: standards, LOW)
