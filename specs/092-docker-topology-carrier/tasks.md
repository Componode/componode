# Tasks: Docker Topology Carrier

**Input**: Design documents from `/specs/092-docker-topology-carrier/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/

**Tests**: Included because test-first is constitutionally non-negotiable and FR-028 requires enforceable importer-contract coverage plus Hub/remote ingestion coverage.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Confirm the carrier seam and exact existing file surfaces before editing.

- [x] T001 Read the topology core contract and Docker importer surfaces needed by all implementation tasks: `packages/core/src/contracts/discovered-asset.ts`, `packages/importer-docker/src/importer.ts`, `packages/importer-docker/src/infra.ts`, `packages/importer-docker/src/mapping.ts`, `packages/importer-docker/src/swarm.ts`, `packages/importer-docker/src/config.ts`, and `packages/importer-docker/src/manifest.ts`.
- [x] T002 [P] Read the existing test harnesses that will be extended: `packages/importer-docker/test/importer.test.ts`, `packages/importer-docker/test/swarm.test.ts`, `packages/importer-docker/test/declared-edges.test.ts`, `packages/backend/test/integration/docker-import.test.ts`, `packages/backend/test/integration/remote-run.test.ts`, `packages/frontend/src/test/unit/importer-form-scope.test.tsx`, and `playwright/tests/api/observed-topology.spec.ts`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Establish the strict config key and shared pure topology-resolution helper before carrier-story work.

**⚠️ CRITICAL**: No user story implementation begins until this phase is complete.

- [x] T003 Add failing schema/manifest tests in `packages/importer-docker/test/declared-edges.test.ts` proving `importObservedTopology` is an optional strict boolean defaulting to `false`, rejects non-boolean values, remains valid when absent in existing configs, and is independent of `includeSbom`/`importDeclaredEdges`.
- [x] T004 Implement the `importObservedTopology` optional boolean defaulting to `false` in `packages/importer-docker/src/config.ts` and verify the generated manifest schema surface from `packages/importer-docker/src/manifest.ts` exposes it without weakening strict unknown-key rejection.
- [x] T005 Add failing pure-helper tests in `packages/importer-docker/test/topology.test.ts` for exact network resolution: provider-ID match, reference-as-ID match, unique-name match, ambiguous cross-scope name failure, missing target failure, and special `none` exclusion.
- [x] T006 Implement pure network-resolution helpers in `packages/importer-docker/src/topology.ts`, using inspected network provider ID/name/scope data, computing the same `{sourceIdentity}::network:{scope}:{name}` identity as `mapNetwork` in `packages/importer-docker/src/infra.ts`, and never emitting network IDs as topology qualifiers.

**Checkpoint**: Config key and exact resolver exist and are independently testable.

---

## Phase 3: User Story 1 - Operators opt in per Docker configuration and receive truthful container topology (Priority: P1) 🎯 MVP

**Goal**: Enabled Docker runs emit complete authoritative placement/network/volume topology for concrete containers; disabled runs remain unchanged.

**Independent Test**: Mock standalone Docker runs with the option off/on, one or many networks, one or many volumes, repeated runs, and changed topology; validate every emitted asset and confirm disabled output omits topology.

### Tests for User Story 1 ⚠️

- [x] T007 [P] [US1] Add failing container-topology builder tests in `packages/importer-docker/test/topology.test.ts` covering `RUNS_ON` target `{sourceIdentity}` for running and stopped containers, one/multiple exact `ATTACHED_TO` entries, one/multiple destination-qualified `MOUNTS` entries, same volume at two destinations, duplicate collapse compatibility, and `validateDiscoveredAsset` acceptance for carrier assets.
- [x] T008 [P] [US1] Add failing importer end-to-end tests in `packages/importer-docker/test/importer.test.ts` proving enabled concrete container instances carry complete topology while engine/network/volume/image/non-carrier assets omit it, and disabled runs preserve the prior emission shape/order with `observedTopology` absent.
- [x] T009 [P] [US1] Add failing backend integration coverage in `packages/backend/test/integration/docker-import.test.ts` for a Docker-shaped completed Hub run with engine/network/volume/container assets, proving same-source placement/attachment/mount claims persist and the observed-topology read exposes them.
- [x] T010 [P] [US1] Add failing backend integration coverage in `packages/backend/test/integration/remote-run.test.ts` proving equivalent Docker-shaped declarations complete through the remote-agent path with equivalent claims.

### Implementation for User Story 1

- [x] T011 [US1] Implement container topology construction in `packages/importer-docker/src/topology.ts`: always add one `RUNS_ON` entry targeting `sourceIdentity`; add resolved non-`none` attachments; add `MOUNTS` only for actual `Type === "volume"` mounts with non-empty provider `Name` and non-empty `Destination`; preserve destination exactly; ignore bind/tmpfs entries; omit the whole field when a supported genuine reference is malformed, missing, or ambiguous.
- [x] T012 [US1] Widen the bounded container network attachment type in `packages/importer-docker/src/mapping.ts` so authoritative attachment objects can expose only the resolver-needed `NetworkID` field without admitting endpoint addresses, IPAM data, or other sensitive network fields.
- [x] T013 [US1] Wire gated container topology emission in `packages/importer-docker/src/importer.ts`, including cached same-run network inspect loading before carrier yields when enabled, reuse of that cache for the existing infrastructure phase, unchanged call/yield ordering when disabled, and no duplicate network list/inspect calls.
- [x] T014 [US1] Update fixture/mocking support in `packages/importer-docker/test/importer.test.ts` so network inspect rows, container attachment `NetworkID`s, volume mounts, repeated runs, and disabled runs exercise the implementation without introducing real Docker daemon dependencies.
- [x] T015 [US1] Implement any narrowly required backend integration fixture/assertion helpers in `packages/backend/test/integration/docker-import.test.ts` and `packages/backend/test/integration/remote-run.test.ts` without changing backend production code unless a genuine core bug is exposed.

**Checkpoint**: User Story 1 independently passes focused importer and backend integration tests.

---

## Phase 4: User Story 2 - Unsupported, ambiguous, sensitive, or inferred Docker evidence never becomes topology (Priority: P1)

**Goal**: Fail closed for unsupported, ambiguous, cross-run, sensitive, or inferred Docker evidence.

**Independent Test**: Fixtures with bind/tmpfs mounts, anonymous/named volumes, ports, aliases, Compose labels, `none`/shared/host networking, ambiguous networks, missing targets, and stale cross-run infrastructure emit no unsupported claims and no partial authoritative sets.

### Tests for User Story 2 ⚠️

- [x] T016 [P] [US2] Add failing negative-matrix tests in `packages/importer-docker/test/topology.test.ts` for bind/tmpfs exclusion, image-only volume metadata exclusion, provider-generated anonymous volume-name admission, malformed volume name/destination fail-closed behavior, `none` exclusion, shared network namespace non-inference, and host/default/user-defined network admission only when exactly resolved.
- [x] T017 [P] [US2] Add failing sensitive-minimization tests in `packages/importer-docker/test/importer.test.ts` proving topology emission never reads or emits raw bind source paths, volume mountpoints/options, network IPAM or endpoint addressing, environment variables, health output, logs/events/stats, secrets, or config contents.
- [x] T018 [P] [US2] Add failing same-run target tests in `packages/backend/test/integration/docker-import.test.ts` proving catalog-existing but not-currently-yielded or cross-source network/volume components do not satisfy target resolution and incomplete subjects preserve prior claims without partial replacement.

### Implementation for User Story 2

- [x] T019 [US2] Refine `packages/importer-docker/src/topology.ts` so unsupported evidence is ignored, `none` is treated as negative networking state, ambiguous/missing genuine references omit the subject's entire `observedTopology`, and no resolver path falls back to cross-run/cross-source identity or lexical scope guessing.
- [x] T020 [US2] Audit and, if necessary, adjust `packages/importer-docker/src/importer.ts` and `packages/importer-docker/src/infra.ts` so topology resolution uses only already-collected inspect/inventory facts and adds no task inspection, events, stats, logs, streaming endpoint, or high-cardinality collection.

**Checkpoint**: User Story 2 independently passes the negative/admission matrix.

---

## Phase 5: User Story 3 - Swarm service network attachments are represented within explicit limits (Priority: P2)

**Goal**: Swarm service aggregate instances emit only exact explicit service-spec network attachments, including authoritative empty sets when no networks are declared.

**Independent Test**: Manager fixtures with zero/one/multiple resolvable service networks, name and ID references, unresolved references, mounts/secrets/configs/ports/task-count changes, and multi-node inventory produce only service-to-network attachments.

### Tests for User Story 3 ⚠️

- [x] T021 [P] [US3] Add failing Swarm topology tests in `packages/importer-docker/test/swarm.test.ts` and/or `packages/importer-docker/test/topology.test.ts` for exact service-network attachments, authoritative `[]` for no networks, ID and unique-name references, ambiguous/missing references omitting the entire field, and no `RUNS_ON`/`MOUNTS`/node/task/secret/config/port-derived claims.
- [x] T022 [P] [US3] Add failing Swarm end-to-end importer tests in `packages/importer-docker/test/importer.test.ts` proving enabled service aggregate instances carry only the limited attachment set while concrete containers still carry container topology and non-carrier Swarm nodes/secrets omit topology.

### Implementation for User Story 3

- [x] T023 [US3] Implement Swarm service topology construction in `packages/importer-docker/src/topology.ts`, reusing exact network resolution and returning authoritative empty arrays when no service networks are declared.
- [x] T024 [US3] Wire gated Swarm service topology attachment in `packages/importer-docker/src/importer.ts` and make any minimal type seam needed in `packages/importer-docker/src/swarm.ts` without changing existing service inventory fields or statuses.

**Checkpoint**: User Story 3 independently passes focused Swarm tests.

---

## Phase 6: User Story 4 - Administrators can understand and control the rollout (Priority: P2)

**Goal**: Operators can discover, understand, enable, and disable the option safely; docs and durable decisions match implementation.

**Independent Test**: Render the ordinary Docker create/edit schema form, validate bad input rejection, inspect the guide, and compare Hub/Agent execution paths.

### Tests for User Story 4 ⚠️

- [x] T025 [P] [US4] Add failing schema-driven form coverage in `packages/frontend/src/test/unit/importer-form-scope.test.tsx` proving the Docker ordinary create/edit experience exposes **Import observed topology** as an explicit boolean control defaulting off with accurate schema-provided help and rejects non-boolean values through strict schema validation.
- [x] T026 [P] [US4] Add or update Playwright catalog-data/API coverage in `playwright/tests/api/observed-topology.spec.ts` or a narrowly scoped new spec under `playwright/tests/` proving Docker-emitted observed topology remains isolated factual claim data and does not alter dependency edges, Product hierarchy, Product health, BOM behavior, or topology UI surfaces.
- [x] T027 [P] [US4] Add documentation validation expectations by running the owning generated-docs checks after updating source docs; do not hand-edit `<!-- GENERATED -->` regions in `docs/importers/docker.md` or other generated docs.

### Implementation for User Story 4

- [x] T028 [US4] Update `docs/importers/docker.md` with the exact `importObservedTopology` default, operator meaning, container facts, limited Swarm facts, exclusions/sensitive boundary, same-run resolution, hidden-but-preserved disable behavior, failed-run protection, Hub/Agent parity, and guided-setup follow-up instructions.
- [x] T029 [US4] Regenerate importer documentation with the owning `docs:importers` generator and adjust any affected sidebar/oracle/API/schema generated surfaces only through their owning source inputs and scripts.
- [x] T030 [US4] Amend `researches/adrs/ADR-121-docker-importer.md` with a spec-092 amendment recording the opt-in, exact carrier matrices, network resolution rules, exclusions, minimization, presence semantics, and Hub/Agent parity; update its ADR index summary in `researches/architecture-decisions.md`.

**Checkpoint**: User Story 4 independently passes UX/docs validation.

---

## Phase 7: User Story 5 - Existing inventory, contracts, and topology surfaces remain stable (Priority: P3)

**Goal**: Preserve all existing inventory, core topology, API, product, and Docker collection boundaries.

**Independent Test**: Disabled Docker fixtures, existing regression tests, API/OpenAPI checks, and Playwright integrity coverage show no behavioral drift beyond the new accepted config field.

### Tests for User Story 5 ⚠️

- [x] T031 [P] [US5] Extend or confirm regression coverage in `packages/importer-docker/test/importer.test.ts` that disabled runs leave components, instances, source memberships, BOM behavior, declared-edge behavior, auto-grouping, reconciliation inputs, and infra inventory emission unchanged apart from accepting `importObservedTopology`.
- [x] T032 [P] [US5] Extend Playwright coverage in `playwright/tests/api/observed-topology.spec.ts` or the chosen targeted spec proving no Component-detail topology inspection UI or Product Supporting-infrastructure UI is introduced and no Product/dependency surface consumes observed claims.

### Implementation for User Story 5

- [x] T033 [US5] Fix any regression uncovered by User Story 5 tests while preserving FR-023/FR-024/FR-025; do not add migrations, endpoints, task inspection, topology visualization, suppression, history, traversal, alerts, security scanning, product-health effects, or streaming Docker collection.

**Checkpoint**: User Story 5 independently proves additive compatibility.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Finish verification, documentation consistency, and ship preparation across all stories.

- [x] T034 [P] Run focused quickstart validation from `specs/092-docker-topology-carrier/quickstart.md` and fix any failures in owning source files.
- [x] T035 [P] Run package lint/typecheck/test/build for every changed package plus root `pnpm build`, then run `pnpm --filter @componode/backend docs:api:check`, `docs:importers:check`, `docs:schema:check`, `docs:sidebar:check`, and `docs:oracle:check`.
- [x] T036 Audit the final diff for AGENTS.md documentation impact, ADR fidelity, minimization/exclusions, no OpenAPI endpoint drift, and presence-sensitive topology semantics; update `docs/roadmap.md` and flip `specs/092-docker-topology-carrier/spec.md` status to `Shipped` only in the final ship commit.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: depends on Setup and blocks all user stories.
- **US1/US2/US3/US4/US5**: depend on Foundational. US2 logically hardens US1; US3 may implement in parallel after resolver primitives exist; US4 depends on the config surface but not on Swarm details; US5 depends on all emission behavior being final.
- **Polish (Phase 8)**: depends on all user stories.

### User Story Dependencies

- **US1 (P1)**: container carrier MVP; no dependency on US3-US5.
- **US2 (P1)**: hardening matrix; overlaps files with US1 but remains independently testable through negative fixtures.
- **US3 (P2)**: Swarm slice; depends only on foundational resolver/config primitives.
- **US4 (P2)**: rollout/docs/UX; depends on config key and final documented behavior.
- **US5 (P3)**: compatibility proof; depends on final implementation surface.

### Within Each User Story

- Tests are written first and confirmed failing before implementation.
- Pure helpers before generator wiring.
- Importer emission before backend ingestion assertions.
- Docs/ADR updates reflect final behavior, not aspirational behavior.

### Parallel Opportunities

- T001 and T002 can run in parallel.
- T003/T005 and their corresponding small implementations T004/T006 are sequential pairs but independent of one another.
- US1 tests T007-T010 can be authored in parallel.
- US2 tests T016-T018 can be authored in parallel.
- US3 tests T021-T022 can be authored in parallel.
- US4 tests/documentation validation T025-T027 can be authored in parallel.
- Final verification/documentation audit T034-T036 can be split by file ownership.

## Parallel Example: User Story 1

```bash
# Write failing tests together:
Task: "Container topology builder tests in packages/importer-docker/test/topology.test.ts"
Task: "Importer end-to-end tests in packages/importer-docker/test/importer.test.ts"
Task: "Hub integration coverage in packages/backend/test/integration/docker-import.test.ts"
Task: "Remote integration coverage in packages/backend/test/integration/remote-run.test.ts"

# Then implement the shared helper once before wiring:
Task: "Implement container topology construction in packages/importer-docker/src/topology.ts"
```

## Implementation Strategy

### MVP First

1. Complete Setup + Foundational.
2. Complete US1 and validate focused importer/backend integration tests.
3. Harden with US2 before treating the carrier as trustworthy.
4. Add the limited Swarm slice (US3).
5. Finish rollout UX/docs/ADR (US4), compatibility proof (US5), and polish.

### Incremental Delivery

Each story is independently testable, but because US1 and US2 are both P1 trust boundaries, do not consider the feature ready for PR until both pass. The PR should include all stories because docs/ADR and compatibility verification are required ship surfaces.

---

## Phase 9: Convergence

- [x] T037 Add true unsupported/admitted network-mode coverage per FR-009, FR-010, T016, and SC-003 (partial): exercise `HostConfig.NetworkMode` shared-container suppression, exact host-network admission when resolvable, and default/user-defined bridge admission; adjust `packages/importer-docker/src/topology.ts` narrowly if the matrix exposes incorrect emission.
- [x] T038 Add Docker-shaped same-run negative integration coverage per FR-020, SC-003, and T018 (missing): prove catalog-existing but not-currently-yielded or cross-Source network/volume components do not satisfy target resolution and incomplete subjects preserve prior claims without partial replacement in `packages/backend/test/integration/docker-import.test.ts`.
- [x] T039 Repair and complete narrow Playwright compatibility validation per FR-023, FR-024, T026, T032, and T034 (partial): use the actual `/relationships` payload shape, extend coverage to the Product/BOM/no-topology-UI boundaries appropriate to this API fixture, align the quickstart Playwright selection with the actual test selection, and rerun the targeted spec successfully.

---

## Phase 10: Review

- [x] T040 Align the Docker importer implementation version with the manifest version so the parallel metadata surfaces remain consistent (code-review: standards)
- [x] T041 Document completed-run reconciliation and failed/interrupted-run preservation in the Docker observed-topology guide per FR-027 (code-review: spec)
