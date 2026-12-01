# Tasks: Trunk-Based Branching and Tag Releases

**Input**: Design documents from `/specs/085-trunk-based-releases/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/pipelines.md, quickstart.md

**Tests**: Validation is test-first for repository infrastructure: write the static validation script before implementation, watch it fail, implement, then watch it pass. Product-surface Playwright tests are not applicable because `packages/**` and the product UI are unchanged.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1-US5)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Establish the migration inventory and validation harness before changing automation

- [x] T001 Inventory live references to `develop`, `promote`, `backmerge`, `main-guard`, `hotfix/`, `RELEASE_TOKEN`, and changeset `baseBranch` across `.github/`, `docs/`, `scripts/`, `README.md`, `SECURITY.md`, `AGENTS.md`, `.changeset/config.json`, excluding historical `specs/` and `CHANGELOG.md`
- [x] T002 [P] Verify exact current workflow triggers, permissions, and release artifacts against `specs/085-trunk-based-releases/contracts/pipelines.md` and record discrepancies in implementation notes

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Create the validation harness that defines the target state before implementation

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [x] T003 Create executable static validation script `scripts/validate-trunk-release-config.sh` that checks: exactly two release-path workflow files; legacy `promote.yml`, `backmerge.yml`, `tag.yml`, `publish.yml`, and `main-guard` absent; CI/CodeQL/Scorecard triggers use `main` and `release/**` but not `develop`; Dependabot and changesets use `main`; production publish uses `environment: production`; attestation and split app credential names are present; live docs do not instruct PRs to target `develop`
- [x] T004 Run `scripts/validate-trunk-release-config.sh` before implementation, capture the expected failure, and do not modify application source under `packages/**`

**Checkpoint**: Validation harness exists and fails against the old model — user story implementation can now begin

---

## Phase 3: User Story 1 - Trunk integration with enforced gates (Priority: P1) 🎯 MVP

**Goal**: `main` becomes the only intended integration branch with scan coverage, squash-only settings, and no auto-merge

**Independent Test**: Static validation passes for branch triggers/config; a test PR to `main` shows required checks, squash-only merge, and no auto-merge after the owner runs the settings script

### Implementation for User Story 1

- [x] T005 [US1] Update `.github/workflows/ci.yml` triggers to `main` and `release/**`, remove `develop`, and delete the entire `main-guard` job including hotfix ancestry logic
- [x] T006 [P] [US1] Update `.github/workflows/codeql.yml` push/PR branch triggers to `main` and `release/**` in `.github/workflows/codeql.yml`
- [x] T007 [P] [US1] Update `.github/workflows/scorecard.yml` branch logic, comments, and default-branch assumptions to `main` and `release/**` in `.github/workflows/scorecard.yml`
- [x] T008 [P] [US1] Update `.github/dependabot.yml` so all ecosystems target the default `main` branch rather than `develop`
- [x] T009 [P] [US1] Update `.changeset/config.json` so `baseBranch` is `main`
- [x] T010 [US1] Replace `scripts/cutover-branch-settings.sh` with idempotent owner-run `scripts/trunk-branch-settings.sh` implementing the repository, branch-ruleset, release-branch-ruleset, tag-ruleset, merge-method, and auto-merge contract in `specs/085-trunk-based-releases/contracts/pipelines.md`

**Checkpoint**: User Story 1 static validation for integration branches passes locally

---

## Phase 4: User Story 2 - Maintainer-driven release preparation (Priority: P1)

**Goal**: A maintainer can manually prepare a same-branch release version PR without polling, auto-merge, or promotion automation

**Independent Test**: Inspect or dry-run `release.yml` logic: invalid branches fail before mutation; green-check validation occurs; version PR target is same branch; no polling/promotion exists

### Implementation for User Story 2

- [x] T011 [US2] Rewrite `.github/workflows/release.yml` as the manual release-preparation workflow implementing branch validation, green-check verification, changeset versioning/fallback, idempotent existing-PR detection, same-branch PR creation, and `componode-release-prep` token use per `specs/085-trunk-based-releases/contracts/pipelines.md`
- [x] T012 [US2] Ensure `.github/workflows/release.yml` uses SHA-pinned `actions/create-github-app-token` v3.4.0 (`f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc`), never prints secrets, and has no polling, auto-merge, or promotion logic

**Checkpoint**: User Story 2 workflow contract passes static validation

---

## Phase 5: User Story 3 - Approval-gated release publication (Priority: P1)

**Goal**: Versioned releases publish only after explicit owner production approval, then create tag/image/release/provenance from one commit

**Independent Test**: Inspect or dry-run publication logic: no-op on non-version merge; line-aware pending detection; approval-gated environment; tag created only inside approved job; idempotent dispatch path exists

### Implementation for User Story 3

- [x] T013 [US3] Create `.github/workflows/release-publish.yml` implementing push/dispatch triggers, line-aware release detection, no-op non-release behavior, `environment: production`, post-approval tag creation through `componode-release`, build/publish, GitHub Release, image digest provenance, and idempotent re-run behavior per `specs/085-trunk-based-releases/contracts/pipelines.md`
- [x] T014 [US3] Add SHA-pinned `actions/attest-build-provenance` v4.2.2 (`4d101475d8b20a2381f78447822ac1eab6504dd8`) to `.github/workflows/release-publish.yml` with `id-token: write` and `attestations: write` scoped only to the publish job
- [x] T015 [US3] Delete legacy `.github/workflows/promote.yml`, `.github/workflows/backmerge.yml`, `.github/workflows/tag.yml`, and `.github/workflows/publish.yml` after folding required behavior into `.github/workflows/release-publish.yml`
- [x] T016 [US3] Validate `.github/workflows/release-publish.yml` keeps every useful invariant from old `publish.yml`: strict semver validation, declared-version match, multi-arch image, conditional `latest`, image tarball asset, idempotent release creation/upload

**Checkpoint**: User Story 3 workflow contract passes static validation

---

## Phase 6: User Story 4 - Exceptional patch-line hotfix (Priority: P2)

**Goal**: Emergency patches can use `release/X.Y` without reintroducing back-merge debt or incorrect global version comparison

**Independent Test**: Static inspection and owner validation show `release/X.Y` detection scopes tags to `vX.Y.*`; docs describe trunk-first cherry-pick and changelog forward-port

### Implementation for User Story 4

- [x] T017 [US4] Verify and adjust `.github/workflows/release-publish.yml` patch-line comparison so `release/X.Y` considers only stable `vX.Y.*` tags while `main` considers globally highest stable tags
- [x] T018 [P] [US4] Document the trunk-first hotfix/cherry-pick/forward-port flow in `docs/branching-and-releasing.md`
- [x] T019 [P] [US4] Add the latest-minor-only support policy to `SECURITY.md`

**Checkpoint**: User Story 4 contract is represented in automation and operator docs

---

## Phase 7: User Story 5 - Repository cutover and operating documentation (Priority: P2)

**Goal**: Owner can cut over safely and all live instructions agree with the trunk model

**Independent Test**: Grep inventory shows no live `develop` target instructions; quickstart matches scripts/workflows; docs production/dev tracks are correct

### Implementation for User Story 5

- [x] T020 [US5] Rewrite `docs/branching-and-releasing.md` for trunk branching, release artifact vocabulary, approval meaning, patch lines, recovery, settings reference, and rollback
- [x] T021 [P] [US5] Rewrite/update `docs/release.md` for the two-workflow release process and contributor changeset expectations
- [x] T022 [P] [US5] Rewrite the `AGENTS.md` “Branching & Release Model” section and spec-kit PR target line so agents target `main`, squash only, never create tags manually, and treat `production` approval as release approval
- [x] T023 [P] [US5] Update `README.md`, `docs/contributing.md`, `docs/architecture.md`, `docs/deployment.md`, `docs/security.md`, `docs/roadmap.md`, `docs-site/.vitepress/config.ts`, and `scripts/test-docs-site.sh` only where they encode the old live branch model
- [x] T024 [US5] Update `.github/workflows/docs.yml` so production docs build from the latest stable `v*` tag, dev docs build from `main`, triggers cover `main` and `v*` tags, and the combined Pages artifact is preserved
- [x] T025 [US5] Prepare owner handoff material in `docs/branching-and-releasing.md` and `specs/085-trunk-based-releases/quickstart.md` covering GitHub Apps, environment, cutover, positive/negative validation, token revocation, dependabot cleanup, and `develop` deletion

**Checkpoint**: User Story 5 docs/config validation passes and owner handoff is complete

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Verify consistency, security, and completeness across all stories

- [x] T026 Run `scripts/validate-trunk-release-config.sh` and fix every reported violation
- [x] T027 [P] Run YAML/static inspection of `.github/workflows/*.yml` for SHA-pinned external actions, least-privilege `permissions`, absence of `RELEASE_TOKEN`, absence of polling loops, and correct credential boundary names
- [x] T028 [P] Run live-reference grep validation excluding historical `specs/` and `CHANGELOG.md`; fix unintended `develop`, promotion, back-merge, `main-guard`, and old hotfix instructions
- [x] T029 Run repository verification appropriate to changed files (`pnpm build` minimum because no `packages/**` source changed) and any docs checks affected by docs changes
- [x] T030 Review `specs/085-trunk-based-releases/quickstart.md` against implemented workflows/scripts and correct drift before PR

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies
- **Foundational (Phase 2)**: Depends on Setup; blocks all user stories
- **User Stories (Phases 3-7)**: Depend on Foundational; implement in priority order because workflow files overlap conceptually
- **Polish (Phase 8)**: Depends on all user stories

### User Story Dependencies

- **US1**: Foundational branch/config changes; independent MVP
- **US2**: Depends conceptually on US1 branch target model but touches a separate workflow
- **US3**: Depends on US2 because publication consumes version PR merges; removes legacy chain
- **US4**: Depends on US3 detection logic being present
- **US5**: Depends on US1-US4 so documentation describes final behavior

### Parallel Opportunities

- T006, T007, T008, T009 can run in parallel
- T018 and T019 can run in parallel
- T021, T022, and T023 can run in parallel if editing distinct files; coordinate overlapping docs carefully
- T027 and T028 can run in parallel after implementation

## Parallel Example: User Story 1

```bash
Task: "Update .github/workflows/codeql.yml branch triggers"
Task: "Update .github/workflows/scorecard.yml branch triggers"
Task: "Update .github/dependabot.yml target branches"
Task: "Update .changeset/config.json baseBranch"
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Setup + Foundational validation harness
2. Complete US1 branch/scan/settings migration
3. Validate branch-target configuration independently

### Incremental Delivery

1. US1 establishes trunk integration configuration
2. US2 adds release preparation
3. US3 adds approval-gated publication and removes legacy chain
4. US4 proves patch-line semantics
5. US5 aligns docs and owner cutover operations
6. Polish validates the whole migration end to end

---

## Notes

- [P] tasks = different files, no dependencies
- [USx] labels map tasks to specification stories
- Commit after logical groups; do not touch `packages/**`
- Stop at checkpoints to validate independently
- Owner-only steps are documented but not performed by Devin

---

## Phase 9: Convergence

- [x] T031 Add pre-mutation detection in `.github/workflows/release.yml` for any open `chore/version-v*` pull request targeting the selected release branch and skip all version mutation/branch/PR creation when one exists per FR-010 (partial)

---

## Phase 10: Review Hardening

- [x] T032 Exclude the running release-preparation check by its displayed/name variants and keep check-run output outside the committed workspace in `.github/workflows/release.yml`
- [x] T033 Validate pre-bump and post-bump version/tag consistency, including patch-line membership, before remote mutation in `.github/workflows/release.yml`
- [x] T034 Correct push-branch detection and patch-line membership validation in `.github/workflows/release-publish.yml`
- [x] T035 Lowercase GHCR image coordinates and serialize release publication globally in `.github/workflows/release-publish.yml`
- [x] T036 Make `scripts/trunk-branch-settings.sh` convergent by clearing branch-ruleset bypass actors and deleting obsolete two-branch rulesets after replacement design
- [x] T037 Rebuild production docs for API-created tags and fail closed when no stable release tag exists in `.github/workflows/docs.yml`
- [x] T038 Document patch-line workflow backporting and migration PR check timing in `docs/branching-and-releasing.md` and `specs/085-trunk-based-releases/quickstart.md`
- [x] T039 Add an owner credential-setup wizard that configures the release app IDs/secrets and production environment without exposing private-key contents in `specs/085-trunk-based-releases/owner-setup-wizard.sh`
- [x] T040 Remove dependency-cache use from dynamic multi-ref docs builds so GitHub Actions cache-poisoning analysis passes in `.github/workflows/docs.yml`
- [x] T041 Remove manual dispatch from dynamic-ref docs publishing so externally triggerable runs cannot execute tag-resolved documentation code in `.github/workflows/docs.yml`
- [x] T042 Mention the trunk-release spec in the shipped roadmap so the docs oracle passes in `docs/roadmap.md`
