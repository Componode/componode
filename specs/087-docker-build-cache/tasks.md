# Tasks: CI Speed Docker Build Cache

**Input**: Design documents from `/specs/087-docker-build-cache/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/, quickstart.md

**Tests**: Infrastructure-adapted test-first validation is required by the spec:
create the static Docker/cache oracle before changing Dockerfiles or workflow
and confirm it fails against the current uncached, source-first topology.

**Organization**: Tasks are grouped by user story. Several tasks edit the same
workflow or Compose file and are intentionally sequential rather than parallel.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the implementation surface and contract expectations

- [x] T001 Review `Dockerfile`, `Dockerfile.agent`, `playwright/compose.test.yml`, `playwright/scripts/run.ts`, `.github/workflows/ci.yml`, `scripts/ci/write-ci-timing.mjs`, and `docs/branching-and-releasing.md` to confirm the baseline topology and exclusions before editing
- [x] T002 Review `specs/087-docker-build-cache/contracts/docker-build-cache.md` and confirm the exact ten bake targets, image names, cache scopes, action SHAs, and timing lane before implementation

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Create the test-first oracle that every user-story change must satisfy

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [x] T003 Create `scripts/ci/validate-docker-cache-config.mjs` as the structural oracle: inspect `Dockerfile` and `Dockerfile.agent` for manifest-first ordering and complete current `packages/*/package.json` coverage; parse/inspect `playwright/compose.test.yml` for the ten explicit `componode-pw/...:local` image names; parse `.github/workflows/ci.yml` for SHA-pinned setup-buildx/bake actions, `load: true`, no push, target-specific `type=gha` cache-from/cache-to lines, `PW_PREBUILT_IMAGES=1`, no Playwright matrix/sharding/selective flags, no registry publication, and `e2e-image-build` timing write/upload; inspect `playwright/scripts/run.ts` for verified prebuilt-image handoff
- [x] T004 Run `node scripts/ci/validate-docker-cache-config.mjs` before modifying Dockerfiles, Compose, workflow, or runner scripts; capture the expected failure showing the current topology violates the contract
- [x] T005 Add `node scripts/ci/validate-docker-cache-config.mjs` to the `static-build-docs` job in `.github/workflows/ci.yml` beside the existing slice-1 validator without otherwise changing workflow behavior in this foundational task
- [x] T006 Smoke-test `scripts/ci/validate-docker-cache-config.mjs` locally enough to distinguish structural validation failure from script/runtime errors

**Checkpoint**: Oracle exists, runs in CI configuration, and has failed for the
expected contract reasons — user story implementation can begin

---

## Phase 3: User Story 1 - Source-only edits reuse dependency work (Priority: P1) 🎯 MVP

**Goal**: Restructure the root application and agent images so unchanged
dependency manifests allow dependency-installation layer reuse while source
still rebuilds correctly

**Independent Test**: Run `node scripts/ci/validate-docker-cache-config.mjs`;
it must prove every current workspace package manifest is copied before
`pnpm install --frozen-lockfile` and full source is copied afterward in both
Dockerfiles. When Docker is available, controlled rebuilds show install-layer
reuse for source-only changes and invalidation for manifest/lockfile changes

### Implementation for User Story 1

- [x] T007 [US1] Restructure `Dockerfile` so `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, and every current `packages/*/package.json` are copied into workspace-relative paths before `pnpm install --frozen-lockfile`; move `COPY . .` after install and before `pnpm build` while preserving base image, user, workdir, `NODE_ENV`, `EXPOSE 3000`, and `CMD ["node", "packages/backend/dist/server.js"]`
- [x] T008 [US1] Restructure `Dockerfile.agent` with the same manifest-first ordering as `Dockerfile` while preserving base image, user, workdir, `/state` ownership and `VOLUME`, env defaults, healthcheck, and `CMD ["node", "packages/agent/dist/main.js"]`
- [x] T009 [US1] Verify `.dockerignore` still excludes `**/node_modules`, `**/dist`, env files, secrets, generated private material, and local build output relevant to the changed copy order; adjust only if a real leak is found
- [x] T010 [US1] Run `node scripts/ci/validate-docker-cache-config.mjs` and fix every Dockerfile ordering, missing-manifest, or runtime-directive regression it reports
- [x] T011 [US1] If Docker availability/time permits, build both `Dockerfile` and `Dockerfile.agent` locally far enough to validate manifest-only install and source-overlay behavior; record any environmental limitation rather than weakening the static oracle

**Checkpoint**: User Story 1 is complete: both monorepo images are
manifest-first, runtime-compatible, and statically validated

---

## Phase 4: User Story 2 - Hosted Compose builds reuse safe Docker layer cache (Priority: P1)

**Goal**: Build every workload image in the hosted e2e job through buildx/bake
with image-specific GitHub Actions cache scopes, then consume the verified
runner-local images without a duplicate Compose build

**Independent Test**: Inspect and run the structural validator; it must prove
ten explicit Compose image tags, exact pinned actions, per-target cache import
/export scopes, no push/registry substitution, verified handoff in
`playwright/scripts/run.ts`, and unchanged full e2e topology

### Implementation for User Story 2

- [x] T012 [US2] Add explicit runner-local image names from `specs/087-docker-build-cache/contracts/docker-build-cache.md` to all ten buildable services in `playwright/compose.test.yml` without changing external images, service commands, networks, healthchecks, dependencies, volumes, or runtime topology
- [x] T013 [US2] Verify with placeholder `PWP_*` values and `docker buildx bake -f compose.test.yml --print` from `playwright/` that exactly the ten expected targets are emitted and each target carries its configured local tag
- [x] T014 [US2] Modify `playwright/scripts/run.ts` so the default path still runs `composeBuild(composeEnv)`, but `PW_PREBUILT_IMAGES=1` first derives local `componode-pw/` images from `docker compose config --images` and verifies each with `docker image inspect` before skipping the duplicate Compose build; missing images must fail before stack startup
- [x] T015 [US2] Modify the `e2e` job in `.github/workflows/ci.yml` to capture image-build start timestamps, use `docker/setup-buildx-action@f87e5991a6d7451dcb8d9637bfbc97413f497069` (`# v4.4.1`), and use `docker/bake-action@5be5f02ff8819ecd3092ea6b2e6261c31774f2b4` (`# v6.10.0`) with `workdir: playwright`, `files: compose.test.yml`, `load: true`, non-secret placeholder `PWP_*` env values, and no push
- [x] T016 [US2] Add target-specific bake `set` lines in `.github/workflows/ci.yml` for all ten targets exactly following `<target>.cache-from=type=gha,scope=componode-pw-<target>` and `<target>.cache-to=type=gha,mode=max,scope=componode-pw-<target>,ignore-error=true`
- [x] T017 [US2] Set `PW_PREBUILT_IMAGES: "1"` on the existing `Run Playwright e2e suite` step in `.github/workflows/ci.yml` without changing its command, timeout, browser projects, retries, test selection, or suite arguments
- [x] T018 [US2] Verify `.github/workflows/ci.yml` contains no GHCR login/push, registry cache backend, reusable-image substitution, e2e matrix, Playwright shard flag, selective test flag, or test-result cache
- [x] T019 [US2] Run `node scripts/ci/validate-docker-cache-config.mjs` and fix every Compose, bake/cache, handoff, topology, or forbidden-publication violation it reports

**Checkpoint**: User Story 2 is complete: hosted builds use image-specific GHA
cache scopes, and the suite consumes only verified runner-local prebuilt images

---

## Phase 5: User Story 3 - Docker build-cache effectiveness is measurable (Priority: P2)

**Goal**: Produce human-readable and machine-readable image-build timing
 evidence for the e2e build phase without introducing wall-clock correctness
 gates

**Independent Test**: Inspect the workflow for start/write/upload timing steps
around the bake phase; locally smoke-test `write-ci-timing.mjs` for lane
`e2e-image-build`; confirm no duration budget logic exists

### Implementation for User Story 3

- [x] T020 [US3] Ensure the `e2e` job in `.github/workflows/ci.yml` records `CI_IMAGE_BUILD_STARTED_AT` and `CI_IMAGE_BUILD_STARTED_EPOCH_MS` before setup-buildx/bake work begins
- [x] T021 [US3] Add an `if: ${{ !cancelled() }}` timing write step to the `e2e` job in `.github/workflows/ci.yml` invoking `scripts/ci/write-ci-timing.mjs` with job `${{ github.job }}`, lane exactly `e2e-image-build`, outcome `${{ job.status }}`, the captured timestamps, and output `ci-timing/e2e-image-build.json`
- [x] T022 [US3] Add an `if: ${{ !cancelled() }}` artifact upload step to the `e2e` job in `.github/workflows/ci.yml` using existing SHA-pinned `actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9`, artifact name `ci-timing-e2e-image-build`, path `ci-timing/e2e-image-build.json`, `if-no-files-found: error`, and 14-day retention
- [x] T023 [US3] Verify `.github/workflows/ci.yml` contains no wall-clock budget comparison or duration-based failure logic and rerun `node scripts/ci/validate-docker-cache-config.mjs`

**Checkpoint**: User Story 3 is complete: image-build timing evidence is
emitted in summary/artifact form while latency remains report-only

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, consistency, and final validation across all stories

- [x] T024 Update `docs/branching-and-releasing.md` CI gate topology section to describe the e2e job's internal buildx/bake image construction, GitHub Actions layer cache scopes, verified prebuilt handoff, and report-only `e2e-image-build` timing without duplicating low-level contract details
- [x] T025 Review `specs/087-docker-build-cache/quickstart.md` for command accuracy after implementation and correct any validation-step drift
- [x] T026 Run `node scripts/ci/validate-ci-speed-config.mjs` and `node scripts/ci/validate-docker-cache-config.mjs` from the repository root and resolve all failures
- [x] T027 Run workflow/YAML sanity validation available locally (at minimum parse `.github/workflows/ci.yml` and `playwright/compose.test.yml` through the validator; use `docker buildx bake --print` with placeholders when Docker is available)
- [x] T028 Run repository-appropriate verification for changed files per AGENTS.md before shipping, including root build only if no `packages/**` source changed

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion — BLOCKS all user stories
- **User Stories (Phases 3-5)**: Depend on Foundational completion; implement sequentially because workflow validation is cumulative
- **Polish (Phase 6)**: Depends on all user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: Dockerfile cache-locality prerequisite; no dependency on other stories
- **User Story 2 (P1)**: Depends conceptually on US1 because cache effectiveness requires manifest-first layering; independently testable through cache/handoff structure
- **User Story 3 (P2)**: Depends on the US2 workflow surface for bake timing placement; independently testable through timing artifact structure

### Parallel Opportunities

- T007 and T008 edit different Dockerfiles but are intentionally sequential review increments; they may be implemented in one careful pass
- T012 and T014 edit different files and can be prepared in parallel, but validation is cumulative
- Documentation T024/T025 can be prepared while validators run

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Setup and Foundational oracle.
2. Complete User Story 1 manifest-first Dockerfile restructuring.
3. Validate Dockerfile ordering independently before cache wiring.

### Incremental Delivery

1. Foundation oracle fails first.
2. US1 makes dependency layers cacheable.
3. US2 wires hosted cache and verified prebuilt handoff.
4. US3 adds measurement evidence.
5. Polish updates docs and runs final validators/build verification.

## Notes

- Do not modify application source under `packages/**`.
- Do not publish images or use a registry cache.
- Do not change Playwright test topology, browser projects, retries, or test selection.
- Do not turn duration into a correctness gate.
