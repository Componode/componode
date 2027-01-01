# Tasks: Release Safety

**Input**: Design documents from `/specs/110-release-safety/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/release-automation.md](contracts/release-automation.md)

**Tests**: Included because FR-029 requires repository-local automated tests or script-level harnesses before workflow logic changes. Infrastructure validation is adapted: pure logic uses Node tests and workflow topology uses a failing structural oracle before implementation.

**Organization**: Tasks are grouped by user story. Workflow files are edited sequentially even when stories are conceptually independent because parallel edits to the same YAML file would conflict.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1–US5)
- Every task names the file path it changes or validates

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the implementation surface and local test harness without changing release behavior

- [x] T001 Review `.github/workflows/release-publish.yml`, `.github/workflows/release.yml`, `.github/workflows/ci.yml`, `.changeset/config.json`, `scripts/smoke-test.sh`, `docker-compose.yml`, `scripts/ci/validate-ci-speed-config.mjs`, `scripts/validate-trunk-release-config.sh`, `packages/agent/src/client.ts`, and `packages/agent/test/session.test.ts` to confirm the baseline before editing
- [x] T002 Add a root `test:ci-scripts` script to `package.json` that runs the Node built-in test runner against `scripts/ci/tests/`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Write the failing test-first oracles that define the release-safety contracts before implementation

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [x] T003 [P] Create `scripts/ci/tests/release-evidence.test.mjs` with failing Node tests for latest-run selection, all-success release evidence, missing evidence pending, incomplete evidence pending, failure/cancellation terminal failure, timeout behavior, and no-token secret leakage in `scripts/ci/wait-for-release-evidence.mjs`
- [x] T004 [P] Create `scripts/ci/tests/release-detection.test.mjs` with failing Node tests for exact version-bump commit acceptance, later non-version commit rejection, existing-tag no-op, lower-than-highest-tag failure, patch-line membership, manual repair tag resolution semantics, and stable semver validation in `scripts/ci/detect-release.mjs`
- [x] T005 [P] Create `scripts/ci/tests/product-version-guard.test.mjs` with failing Node tests for unchanged-version dependency PR pass, unauthorized product-version edit failure, authorized `componode-release-prep[bot]` plus exact `chore/version-v{headVersion}` pass, wrong-branch app PR failure, wrong-author branch failure, push-event non-false-failure, and malformed-version failure in `scripts/ci/validate-product-version-guard.mjs`
- [x] T006 [P] Create `scripts/ci/tests/release-versioning.test.mjs` with failing Node tests for valid exact-`componode` changesets, sub-package-only changeset rejection, mixed changeset rejection, invalid bump rejection, changeset config requirements, unchanged computed-version rejection, lower computed-version rejection, valid higher computed-version acceptance, and sub-package release-file change rejection in `scripts/ci/validate-release-inputs.mjs` and `scripts/ci/validate-computed-version.mjs`
- [x] T007 Create `scripts/ci/validate-release-safety-config.mjs` as the structural oracle parsing `.github/workflows/release-publish.yml` and asserting exact-SHA verification before production, native amd64/arm64 matrix lanes, digest-only candidate builds, absence of QEMU and unused host `pnpm install`/`pnpm build`, final manifest creation from digests, smoke-before-tag ordering, amd64 tarball naming, SHA-pinned actions, explicit permissions, and manual-path participation in the same gate
- [x] T008 Run `pnpm test:ci-scripts` and `node scripts/ci/validate-release-safety-config.mjs`; capture the expected failures showing that the helper scripts do not exist and the current workflow violates the release-safety contract

**Checkpoint**: Failing test-first oracles exist; user story implementation can begin

---

## Phase 3: User Story 1 - Publication waits for verified evidence (Priority: P1) 🎯 MVP

**Goal**: Require successful latest `check`, `e2e`, and both CodeQL check runs on the exact publication SHA before production approval, with missing evidence waiting and failed evidence stopping

**Independent Test**: `pnpm test:ci-scripts` passes the release-evidence matrix, and inspection of `.github/workflows/release-publish.yml` proves `verify-release-evidence` is a required ancestor of the production environment job for push and manual repair paths

### Implementation for User Story 1

- [x] T009 [US1] Implement `scripts/ci/wait-for-release-evidence.mjs` with exported pure evaluation functions plus a CLI polling the GitHub commit check-runs API, selecting latest same-name runs by highest check-run id, waiting for absent/incomplete evidence, failing immediately on completed non-success evidence, timing out nonzero, and never logging tokens
- [x] T010 [US1] Run `pnpm test:ci-scripts` and fix `scripts/ci/wait-for-release-evidence.mjs` until every release-evidence test passes
- [x] T011 [US1] Add a `verify-release-evidence` job to `.github/workflows/release-publish.yml` that checks out the automation source, has explicit `contents: read` and `checks: read` permissions, runs `scripts/ci/wait-for-release-evidence.mjs` for `needs.detect.outputs.sha` with `GH_TOKEN`/`GITHUB_TOKEN`, and executes only when `needs.detect.outputs.publish == 'true'`
- [x] T012 [US1] Rewire `.github/workflows/release-publish.yml` so the production publication job directly or transitively `needs` `verify-release-evidence` and therefore cannot request production approval before the exact-SHA gate succeeds for both push and manual repair paths
- [x] T013 [US1] Inspect `.github/workflows/release-publish.yml` for any bypass around `verify-release-evidence` and run `node scripts/ci/validate-release-safety-config.mjs`, fixing only the User Story 1 failures while leaving later-story failures expected

**Checkpoint**: User Story 1 is functionally complete: no publication path can reach production approval without successful exact-SHA evidence

---

## Phase 4: User Story 2 - Only the authorized version-bump commit is publishable (Priority: P1)

**Goal**: Bind publication to the exact authorized product-version-changing commit and prevent ordinary pull requests from changing the product version

**Independent Test**: `pnpm test:ci-scripts` passes the release-detection and product-version-guard matrices; `.github/workflows/ci.yml` wires `release-version-guard` into aggregate `check`; `.github/workflows/release-publish.yml` emits `publish=false` for later non-version commits

### Implementation for User Story 2

- [x] T014 [US2] Implement `scripts/ci/detect-release.mjs` with exported pure evaluation functions plus CLI output writing `publish`, `tag`, `version`, and `sha` to `$GITHUB_OUTPUT`, including parent/current product-version comparison for pushes and existing-tag resolution for manual repair
- [x] T015 [US2] Replace the inline push detection shell in `.github/workflows/release-publish.yml` with a call to `scripts/ci/detect-release.mjs`, preserving line-aware highest-tag comparison, stable semver validation, patch-line validation, existing-tag no-op behavior, and manual repair semantics
- [x] T016 [US2] Implement `scripts/ci/validate-product-version-guard.mjs` with exported pure evaluation functions plus CLI git inspection that compares only root `package.json` `version` values and authorizes exactly `componode-release-prep[bot]` on `chore/version-v{headVersion}` pull requests
- [x] T017 [US2] Add a `release-version-guard` job to `.github/workflows/ci.yml` that checks out with sufficient history, passes `EVENT_NAME`, `BASE_SHA`, `HEAD_SHA`, `PR_AUTHOR`, and `HEAD_REF` to `scripts/ci/validate-product-version-guard.mjs`, and runs on both pull requests and pushes
- [x] T018 [US2] Add `release-version-guard` to the aggregate `check` job's `needs` and `scripts/ci/evaluate-check.mjs` inputs in `.github/workflows/ci.yml` without renaming the stable `check` context
- [x] T019 [US2] Update `scripts/ci/validate-ci-speed-config.mjs` so its required job graph, aggregate `check` needs/results, and static validation include `release-version-guard` while preserving all existing fan-out, timing, sharding, and concurrency assertions
- [x] T020 [US2] Run `pnpm test:ci-scripts` and `node scripts/ci/validate-ci-speed-config.mjs`; fix detection/guard/topology failures until they pass

**Checkpoint**: User Story 2 is complete: only exact authorized version-bump commits are publishable, and unauthorized version edits fail before merge

---

## Phase 5: User Story 3 - One product version drives release bookkeeping (Priority: P1)

**Goal**: Enforce exact-`componode` changesets, reject unchanged/lower computed versions, stop private sub-package bumps, and report the product version as agentVersion

**Independent Test**: `pnpm test:ci-scripts` passes release-versioning fixtures; `.changeset/config.json` ignores `@componode/*`; `.github/workflows/release.yml` validates before and after `pnpm changeset version`; `packages/agent/test/session.test.ts` proves hello `agentVersion` equals root `package.json` version

### Implementation for User Story 3

- [x] T021 [US3] Implement `scripts/ci/validate-release-inputs.mjs` to validate `.changeset/config.json` ignores `@componode/*`, private root product versioning remains enabled, every active `.changeset/*.md` except `README.md` names exactly `componode`, and every bump is `major`, `minor`, or `patch`
- [x] T022 [US3] Update `.changeset/config.json` with `ignore: ["@componode/*"]` while retaining private-package versioning for the private root `componode` package
- [x] T023 [US3] Implement `scripts/ci/validate-computed-version.mjs` to compare working-tree root `package.json` with `HEAD:package.json`, require a strictly higher numeric semver result, and reject changed `packages/*/package.json` or `packages/*/CHANGELOG.md` files
- [x] T024 [US3] Update `.github/workflows/release.yml` to run `node scripts/ci/validate-release-inputs.mjs` before `pnpm changeset version` and `node scripts/ci/validate-computed-version.mjs` immediately after it, before any remote mutation
- [x] T025 [US3] Add the failing-first assertion to `packages/agent/test/session.test.ts` that hello payload `agentVersion` equals the root `package.json` product version, and confirm it fails against the current `packages/agent/src/client.ts`
- [x] T026 [US3] Change `packages/agent/src/client.ts` so the hello frame reads the root `package.json` product version as `agentVersion` while leaving importer manifest versions unchanged for the ADR-116 lockstep handshake
- [x] T027 [US3] Run `pnpm test:ci-scripts` and `pnpm --filter @componode/agent test`; fix release-versioning or agent-version failures until they pass

**Checkpoint**: User Story 3 is complete: release bookkeeping computes one real product version and the agent reports that same version

---

## Phase 6: User Story 4 - The tested image is published before the immutable tag (Priority: P1)

**Goal**: Build exact release images, smoke-test the final image reference, and only then create the protected version tag and downstream release artifacts

**Independent Test**: `scripts/ci/tests/smoke-image-contract.test.mjs` and `node scripts/ci/validate-release-safety-config.mjs` prove the exact-image smoke contract, native digest build topology, final manifest construction, smoke-before-tag ordering, and failure ordering in `.github/workflows/release-publish.yml`

### Tests for User Story 4

- [x] T028 [P] [US4] Create `scripts/ci/tests/smoke-image-contract.test.mjs` with failing static/behavioral tests proving `docker-compose.yml` exposes an external app image-reference seam and `scripts/smoke-test.sh` uses `SMOKE_IMAGE`, pulls it, starts Compose with `--no-build`, and preserves local build behavior when unset

### Implementation for User Story 4

- [x] T029 [US4] Update `docker-compose.yml` so the `app` service can use an externally supplied image reference while retaining the existing local-build default for normal development and deployment
- [x] T030 [US4] Update `scripts/smoke-test.sh` so `SMOKE_IMAGE` selects the exact external image, pulls it before startup, starts Compose with `--no-build`, keeps all existing health/frontend/login/protected-route assertions, and prints no secrets
- [x] T031 [US4] Rework `.github/workflows/release-publish.yml` with a fail-closed `build-candidate-image` matrix that builds `linux/amd64` on `ubuntu-latest` and `linux/arm64` on `ubuntu-24.04-arm`, uses no QEMU, pushes each image by digest only, and uploads per-architecture digest files with the SHA-pinned artifact action
- [x] T032 [US4] Rework the production publication job in `.github/workflows/release-publish.yml` to download exact candidate digests, compose the final multi-platform manifest from those digests with `docker buildx imagetools create`, compute the final manifest digest, verify both platforms are present, and apply version/`latest` image tags only inside the approved production job
- [x] T033 [US4] Reorder `.github/workflows/release-publish.yml` so `SMOKE_IMAGE` targets the final image digest/reference and `scripts/smoke-test.sh` must pass before any protected git tag creation is attempted
- [x] T034 [US4] Move the existing protected annotated-tag creation step in `.github/workflows/release-publish.yml` after the successful smoke-test step while preserving exact commit/version verification, immutable existing-tag behavior, and use of the production-scoped release app token
- [x] T035 [US4] Ensure the manual repair path in `.github/workflows/release-publish.yml` follows the same detect → verify → candidate build → approved publish ordering and converges downstream artifacts without rewriting an existing tag
- [x] T036 [US4] Run `pnpm test:ci-scripts` and `node scripts/ci/validate-release-safety-config.mjs`; fix smoke/build/manifest/ordering failures until they pass

**Checkpoint**: User Story 4 is complete: the exact final image is smoke-tested before the immutable tag, and failed build/smoke paths cannot create it

---

## Phase 7: User Story 5 - Platform artifacts and rollback are operationally clear (Priority: P2)

**Goal**: Label the amd64 tarball, remove unused host build work, and document manual rollback/forward-fix operations

**Independent Test**: structural validation proves native arm64, amd64 tarball naming, and absent host build duplication; `docs/release.md` covers mutable-reference rollback, immutable tags, bad-release marking, patch remediation, and maintainer-supervised unverified release behavior

### Implementation for User Story 5

- [x] T037 [US5] Update the artifact steps in `.github/workflows/release-publish.yml` so the saved tarball is named `componode-{version}-image-amd64.tar.gz`, the pulled tarball image is verified as `linux/amd64`, and the filename is used consistently in GitHub Release creation/update
- [x] T038 [US5] Remove the unused host dependency-installation and host application-build steps from `.github/workflows/release-publish.yml` because the Docker image build already compiles the application
- [x] T039 [US5] Update `docs/release.md` with the exact-SHA gate, authorized version-bump rule, candidate digest/native-arm64 publication topology, smoke-before-tag ordering, amd64 tarball label, manual repair behavior, and explicit maintainer-supervised real-run caveats
- [x] T040 [US5] Add a manual rollback section to `docs/release.md` covering identification of the bad version and prior known-good image digest, moving mutable deployment references back, marking the bad release without deleting it, immutable tag preservation, and shipping fixes as new patch versions
- [x] T041 [US5] Update `docs/branching-and-releasing.md` with a concise release-safety topology paragraph linking to `docs/release.md` rather than duplicating details
- [x] T042 [US5] Run `node scripts/ci/validate-release-safety-config.mjs` and inspect `docs/release.md` against every rollback/artifact acceptance scenario in `specs/110-release-safety/spec.md`

**Checkpoint**: User Story 5 is complete: artifact meaning and recovery procedure are explicit without weakening immutable release evidence

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Same-change validator updates, documentation consistency, exclusion review, and final local verification

- [x] T043 Update `scripts/validate-trunk-release-config.sh` with same-change assertions for `verify-release-evidence`, native arm64 publication, smoke-before-tag ordering, amd64 tarball naming, and absence of QEMU/unused host build steps while preserving all spec-085 trunk checks
- [x] T044 Review `git diff --name-only main...HEAD` and confirm zero changes to repository rulesets, required check names, merge automation, importer behavior, product APIs, database migrations, frontend workflows, Playwright topology, test retry configuration, or the untracked `.devin/sec-review_OLD/` files
- [x] T045 Run `pnpm test:ci-scripts`, `node scripts/ci/validate-release-safety-config.mjs`, `node scripts/ci/validate-ci-speed-config.mjs`, and `scripts/validate-trunk-release-config.sh`; fix all failures
- [x] T046 Run package verification for changed packages, at minimum `(cd packages/agent && pnpm lint && pnpm typecheck && pnpm test && pnpm build)`, plus root `pnpm build`
- [x] T047 Run `pnpm --filter @componode/backend docs:api:check`, `pnpm --filter @componode/backend docs:importers:check`, `pnpm --filter @componode/backend docs:schema:check`, `pnpm --filter @componode/backend docs:sidebar:check`, and `pnpm --filter @componode/backend docs:oracle:check`
- [x] T048 Audit the final diff against the documentation impact gate in `AGENTS.md`, apply any required documentation update or regeneration in the same change, and rerun the relevant checks
- [x] T049 Prepare PR evidence using `specs/110-release-safety/quickstart.md`: initial failing validator output, final validator/test passes, release-build before/after timing evidence where observable, exact behavior remaining unverified until a maintainer-supervised real release, and confirmation that no real publish/tag run was attempted locally
- [x] T050 Review `researches/adrs/ADR-140-release-publication-gates.md` and `researches/adrs/ADR-134-trunk-based-release-model.md` for contract fidelity; add an implementation back-pointer or amendment note if the digest-only candidate interpretation or another implementation detail requires one

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories because it creates the failing test-first oracles
- **User Story 1 (Phase 3)**: Depends on Foundational; edits `release-publish.yml`
- **User Story 2 (Phase 4)**: Depends on User Story 1 for `release-publish.yml` sequencing and edits `ci.yml`
- **User Story 3 (Phase 5)**: Logically independent but sequenced after User Story 2 because it also edits CI/release workflows
- **User Story 4 (Phase 6)**: Depends on User Stories 1–2 because it restructures the verified exact-candidate publication path
- **User Story 5 (Phase 7)**: Depends on User Story 4 because artifact labels and docs describe the final topology
- **Polish (Phase 8)**: Depends on all user stories

### User Story Dependencies

- **US1**: Foundational only; creates the exact-SHA evidence gate
- **US2**: Requires US1's verification target to be the exact version-bump commit
- **US3**: Independent domain logic but shares workflow files with US1/US2; implement sequentially
- **US4**: Requires US1/US2 so only verified exact candidates enter the new image/tag ordering
- **US5**: Requires US4 so documentation and artifact naming reflect the final topology

### Within Each User Story

- Failing tests/oracles first
- Pure helper implementation before workflow consumption
- Workflow topology edits sequentially in one file at a time
- Validators run after each story checkpoint
- Documentation follows final behavior, not anticipated behavior

### Parallel Opportunities

- T003, T004, T005, and T006 create separate test files and can be parallel
- T028 is a separate test file and can be parallel with other US4 planning, though implementation remains sequential
- Documentation edits T039–T041 touch separate files but should wait for final workflow behavior
- Most workflow tasks are deliberately not parallel because they edit `.github/workflows/release-publish.yml` or `.github/workflows/ci.yml`

---

## Parallel Example: Foundational Test Oracles

```bash
Task: "Create scripts/ci/tests/release-evidence.test.mjs"
Task: "Create scripts/ci/tests/release-detection.test.mjs"
Task: "Create scripts/ci/tests/product-version-guard.test.mjs"
Task: "Create scripts/ci/tests/release-versioning.test.mjs"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Setup + Foundational failing oracles
2. Implement and wire User Story 1
3. **STOP and VALIDATE**: prove the production job cannot start before exact-SHA success
4. Continue in the same PR because ADR-140 is not shippable without exact commit selection, version bookkeeping, smoke-before-tag ordering, and operator documentation

### Incremental Delivery

1. Foundational failing tests/oracles
2. US1 exact-SHA verification gate
3. US2 exact version-bump commit and PR guard
4. US3 one product version and agent metadata
5. US4 native exact-image build/smoke/tag ordering
6. US5 artifact clarity and rollback documentation
7. Polish validators, docs gate, verification, PR evidence

### Single-Agent Strategy

This feature is intentionally implemented by one agent because most high-risk
tasks edit the same workflow files. Do not parallel-edit YAML. Make sequential,
reviewable edits and run the local test/validator checkpoints after each story.

## Phase 9: Convergence

- [x] T051 Save the amd64 release tarball from the exact smoke-tested final manifest digest while retaining a useful local image tag in the tarball per FR-020 and US4/AC4 (partial)
- [x] T052 Make rollback documentation concrete for identifying the prior known-good image digest and marking a bad release without deleting immutable evidence per FR-026, FR-027, and SC-015 (partial)
- [x] T053 Extend repository-local workflow validation to assert that `.github/workflows/release.yml` runs `validate-release-inputs.mjs` before `pnpm changeset version`, runs `validate-computed-version.mjs` immediately after it, and performs both before remote mutation per FR-029 and FR-030 (partial)
- [x] T054 Tighten stable semver parsing to reject leading-zero numeric components and add regression coverage across release detection, version guard, and computed-version validation per FR-007, FR-013, and the release-candidate data model (partial)

## Phase 10: Convergence

- [x] T055 Document exact rollback steps for restoring GHCR `latest` to the known-good digest when appropriate and verifying the rolled-back Compose service is healthy per FR-026, FR-027, and SC-015 (partial)

## Phase 11: Review

- [x] T056 Publish version and latest image references only after the exact-image smoke test succeeds, using a non-release staging manifest reference before smoke and updating the workflow oracle plus release documentation/data model accordingly per FR-020 and US4/AC2 (code-review: spec)
- [x] T057 Wire `pnpm test:ci-scripts` into the `static-build-docs` CI job and extend topology validation so removal is detected per FR-029 and FR-030 (code-review: standards + spec)
- [x] T058 Wire `node scripts/ci/validate-release-safety-config.mjs` into the `static-build-docs` CI job and extend topology validation so removal is detected per FR-029 and FR-030 (code-review: standards + spec)
- [x] T059 Update the release-preparation preflight check evidence inspection to use paginated latest check runs per required name rather than first-seen rows per the repeated-check edge case (code-review: spec)
- [x] T060 Include untracked sub-package `package.json` and `CHANGELOG.md` files in computed-version validation per FR-014 (code-review: spec)
- [x] T061 Check out the detected exact release SHA in the publish job so manual repair uses the tag commit context per FR-006 (code-review: spec)
- [x] T062 Add an explicit least-privilege `permissions: contents: read` block to the `release-version-guard` job per FR-032 (code-review: standards)
- [x] T063 Extract duplicated git/version helper logic shared by the release automation scripts without changing behavior per repository maintainability standards (code-review: standards)
- [x] T064 Reuse the shared semver comparison helper in release publication logic and remove duplicate head-version reads in the product-version guard per repository maintainability standards (code-review: standards)
- [x] T065 Remove the middle-man `stepIndex` helper from the release-safety validator per repository maintainability standards (code-review: standards)

## Phase 12: Convergence

- [x] T066 Create the protected git tag as the first post-smoke publication mutation, then publish version/latest image references and later release artifacts for the same smoke-tested digest so a partial publication always leaves an existing tag that manual repair can converge per US4/AC5, FR-006, and FR-020 (partial)

## Phase 13: Review

- [x] T067 Use the current run's release automation for smoke/repair logic while retaining a nested exact-release-SHA checkout for version and release-note content, so manual repair of older tags does not depend on historical automation per FR-006, FR-018, and US4/AC5 (code-review: spec)
- [x] T068 Add an executable changeset-version fixture proving a valid product changeset changes only the root product version and zero private sub-package versions per SC-009 (code-review: spec)
- [x] T069 Add built-agent-artifact coverage proving the compiled artifact reports the root product version as informational `agentVersion` per SC-010 (code-review: spec)
- [x] T070 Add repository-local build/smoke failure simulation coverage proving failed candidate or smoke steps cannot reach tag/image release mutations per SC-012 and FR-029 (code-review: spec)
- [x] T071 Wire `scripts/validate-trunk-release-config.sh` into CI topology validation or document/remove its unsupported status so the release-topology oracle is not dead validation per FR-030 (code-review: spec)

## Phase 14: Review

- [x] T072 Declare the least-privilege check/PR read permissions used by release preparation and make pull-request lookup failures fail closed instead of being masked per FR-005 and FR-032 (code-review: standards)
- [x] T073 Remove unreachable release-detection highest-tag logic and duplicate misleading coverage without changing detection behavior per repository maintainability standards (code-review: standards)
