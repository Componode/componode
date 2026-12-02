# Feature Specification: Trunk-Based Branching and Tag Releases

**Feature Branch**: `085-trunk-based-releases`

**Created**: 2026-12-01

**Status**: Shipped

**Input**: User description: "Implement the trunk-based branching and release strategy ratified in ADR-134 after the grilling session: main as the only integration branch, immutable v* tags plus published artifacts as the production state, exceptional release/X.Y patch lines, approval-gated publishing, split least-privilege release credentials, updated docs/automation/settings, driven end-to-end with speckit-auto including verification."

## Overview

This feature migrates Componode's repository operating model from the
two-branch `develop`/`main` strategy shipped in spec 084 to a trunk-based
model. The “users” are the repository owner, contributors, automation
operators, and AI coding agents. The design is already ratified in ADR-134;
this specification turns that decision into implementable and verifiable
requirements.

The migration is deliberately limited to repository automation, release
documentation, settings scripts, and agent instructions. Application code
under `packages/**` is out of scope.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Trunk integration with enforced gates (Priority: P1)

A contributor or AI agent opens a pull request for normal feature, bugfix,
documentation, or dependency work. The pull request targets `main`, the
repository's default and only long-lived integration branch. The complete
quality gate suite runs before merge. The merge uses the squash method, and
automation cannot merge the pull request without a human merge action.

**Why this priority**: Every other release guarantee depends on a single,
protected integration line. Without this, contributors and agents continue
to target the wrong branch and the migration fails at the first step.

**Independent Test**: Open a test pull request targeting `main`; verify
that required checks gate the merge, only squash is available, auto-merge
is unavailable, and no `develop` branch is needed. Value delivered: one
protected place where all work integrates.

**Acceptance Scenarios**:

1. **Given** a new feature pull request, **When** the contributor chooses a
   target branch, **Then** `main` is the default and intended target.
2. **Given** a pull request targeting `main`, **When** any required quality
   gate fails, **Then** the merge is blocked.
3. **Given** a pull request targeting `main` with green gates, **When** the
   maintainer merges it, **Then** the only allowed merge method is squash.
4. **Given** a pull request targeting `main`, **When** automation attempts
   to enable auto-merge, **Then** the repository settings do not permit it.
5. **Given** normal work merged to `main` without a version increase,
   **When** the merge completes, **Then** no release artifact is produced
   because trunk `main` may carry unreleased work.

---

### User Story 2 - Maintainer-driven release preparation (Priority: P1)

A maintainer decides that current `main` — or an exceptional patch line —
is worth releasing. The maintainer starts the release preparation process
for that branch. The process verifies that the branch's required checks are
green, derives the next version from accumulated release notes metadata,
uses an explicit fallback only when no such metadata exists, and opens a
versioning pull request back to the same branch. A human reviews and merges
that pull request; automation does not merge it.

**Why this priority**: This preserves the useful release bookkeeping from
the current system while removing promotion and polling complexity.

**Independent Test**: On a branch with releasable changes, trigger release
preparation and verify that a correctly versioned pull request targets the
same branch and waits for human merge. Value delivered: release bookkeeping
remains automated without surrendering merge control.

**Acceptance Scenarios**:

1. **Given** a branch whose required checks are failing or incomplete,
   **When** release preparation is triggered, **Then** it refuses to start
   and reports the failing state.
2. **Given** accumulated unreleased change records, **When** release
   preparation runs, **Then** the version increase is derived from those
   records without requiring the maintainer to choose a bump level.
3. **Given** no accumulated unreleased change records, **When** release
   preparation runs, **Then** the maintainer's explicitly selected fallback
   bump level is used.
4. **Given** release preparation on `main`, **When** the version pull
   request opens, **Then** its target is `main`.
5. **Given** release preparation on a patch line, **When** the version pull
   request opens, **Then** its target is that same patch-line branch.
6. **Given** an open version pull request, **When** automation continues,
   **Then** it does not poll, auto-merge, or open a promotion pull request.

---

### User Story 3 - Approval-gated release publication (Priority: P1)

After the versioning pull request merges, the release publication process
detects that the branch now declares a version ahead of the applicable
published release line. Before any tag or artifact is created, the process
waits for the owner's explicit production approval. Only after approval
does it create the immutable version tag, publish the container image,
publish release notes, and attach verifiable build provenance.

**Why this priority**: This is the central safety property of the new
model: production publication is technically gated, not merely documented
procedure.

**Independent Test**: Merge a versioning pull request, observe that no tag
or artifact exists before approval, approve the production deployment, and
verify the tag, image, release notes, and provenance are created. Value
delivered: a release cannot be published by automation alone.

**Acceptance Scenarios**:

1. **Given** a version increase merged to `main`, **When** publication is
   detected, **Then** no version tag exists before owner approval.
2. **Given** an unapproved production deployment, **When** the publication
   process waits, **Then** it has no access to the tag-capable release
   credential and creates no artifacts.
3. **Given** owner approval, **When** publication proceeds, **Then** the
   version tag, container image, release notes, and build provenance are
   produced from the same approved commit.
4. **Given** a partially failed publication, **When** the maintainer
   re-runs publication for the same version, **Then** the process converges
   without failing merely because some artifacts already exist.
5. **Given** a tag or version inconsistency, **When** publication detects
   it, **Then** the process fails loudly rather than silently publishing or
   skipping a suspect release.
6. **Given** a manual attempt to create a version tag outside the approved
   process, **When** repository protections evaluate it, **Then** the tag
   creation is rejected.

---

### User Story 4 - Exceptional patch-line hotfix (Priority: P2)

A critical defect affects the latest released version while `main` already
contains unreleased work that the owner does not want to ship. The fix is
first merged to `main`. If releasing from `main` is not acceptable, the
owner creates an exceptional patch-line branch from the appropriate released
version, cherry-picks the already-merged fix with its source reference,
prepares the patch release on that branch, and publishes it through the
same approval gate. The patch release notes are then forward-ported to
`main`.

**Why this priority**: Parallel patch support must be possible without
reintroducing permanent multi-branch release trains or back-merge debt.

**Independent Test**: Using a test patch line, merge a fix to `main`,
cherry-pick it to the patch line, prepare a patch version, and verify that
the patch publication compares versions within that patch line rather than
against a newer minor release. Value delivered: emergency patches remain
possible without compromising trunk-first history.

**Acceptance Scenarios**:

1. **Given** a critical fix, **When** it is developed, **Then** its first
   integration target is `main`.
2. **Given** unreleased work on `main` that must not ship, **When** the
   fix must be released, **Then** it is cherry-picked with source lineage
   into the appropriate patch-line branch.
3. **Given** a patch-line branch for an older minor line, **When** release
   publication detection runs, **Then** it compares the declared version
   only with published versions in that same minor line.
4. **Given** a published patch-line release, **When** the patch is complete,
   **Then** a small follow-up change forward-ports its release notes entry
   to `main`.
5. **Given** the supported-version policy, **When** a reader inspects the
   security documentation, **Then** it states that only the latest minor
   line is routinely supported.

---

### User Story 5 - Repository cutover and operating documentation (Priority: P2)

The owner can follow a prepared cutover path: create required credentials
and protections, fast-forward the old release branch state into the trunk,
apply repository settings, retarget and merge the migration change, close
obsolete dependency pull requests, validate the first new release, revoke
the legacy release token, and remove the old integration branch. Contributors
and agents read documentation that matches the new model.

**Why this priority**: The migration fails if the operating instructions,
repository settings, and automation disagree, even when the workflow logic
itself is correct.

**Independent Test**: Follow the cutover checklist in a controlled freeze
and verify each checkpoint: settings applied, migration merged, first
release approved end to end, negative tests passed, legacy token removed,
and stale branch deleted. Value delivered: a reversible migration with no
hidden manual state.

**Acceptance Scenarios**:

1. **Given** the migration pull request, **When** the owner begins cutover,
   **Then** the instructions identify every owner-only credential and
   settings action without exposing secret values.
2. **Given** the old integration branch and `main` in fast-forwardable
   ancestry, **When** cutover starts, **Then** `main` is fast-forwarded
   without a merge commit.
3. **Given** repository settings after cutover, **When** a contributor or
   agent reads contributor instructions, **Then** all live instructions
   target `main` and describe squash-only trunk flow.
4. **Given** dependency automation after cutover, **When** it opens new
   pull requests, **Then** they target `main`; stale `develop`-targeted
   pull requests are closed rather than retargeted.
5. **Given** the first successful release through the new flow and passing
   negative tests, **When** cleanup occurs, **Then** the legacy release
   token is revoked and the old integration branch is deleted.
6. **Given** a need to abandon the migration before the first trunk merge,
   **When** the rollback instructions are followed, **Then** the prior
   branch model can be restored without rewriting application history.

---

### Edge Cases

- A normal documentation or feature merge lands on `main` without a version
  increase: this is a non-event, not a release failure.
- Release preparation is accidentally triggered twice: the second run must
  reuse or clearly report the in-flight version preparation instead of
  creating conflicting pull requests.
- A patch line is released after a newer minor already exists: detection
  must not skip the older patch merely because a higher global version tag
  exists.
- Publication fails after the image push but before release-note creation:
  re-running the same version converges instead of duplicating or rejecting
  existing artifacts.
- An unapproved production deployment is cancelled: no protected tag is
  created and no environment-scoped credential is exposed.
- Repository protection is disabled or misconfigured: release validation
  fails closed and the owner must repair settings before relying on the
  process.
- The migration is abandoned before the first trunk merge: the owner can
  restore the previous branch settings because the branch histories are
  still identical.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The repository MUST use `main` as its default branch and only
  long-lived integration branch.
- **FR-002**: All feature, bugfix, documentation, dependency, and release
  preparation pull requests MUST target `main`, except pull requests that
  target an exceptional `release/X.Y` patch-line branch.
- **FR-003**: `main` and `release/**` MUST be protected against direct
  pushes, deletion, and force pushes, and MUST require the full required
  quality gate set before merge.
- **FR-004**: Pull requests to protected branches MUST use squash merging;
  merge-commit and rebase merge methods MUST be unavailable or blocked.
- **FR-005**: Auto-merge MUST be disabled so every merge requires a human
  merge action.
- **FR-006**: Required approving review count MUST remain zero while the
  owner is the sole maintainer, and documentation MUST describe this as no
  four-eyes review rather than implying one exists.
- **FR-007**: CI, dependency review, static analysis, supply-chain scoring,
  and end-to-end verification MUST cover `main` and `release/**` instead of
  the retired integration branch.
- **FR-008**: Release preparation MUST be manually triggered for `main` or
  a selected patch-line branch and MUST refuse to proceed when required
  checks on that branch are missing, incomplete, or failing.
- **FR-009**: Release preparation MUST derive the version increase from
  accumulated release metadata, using the operator-selected bump level only
  as a fallback when no such metadata exists.
- **FR-010**: Release preparation MUST open the versioning pull request to
  the same branch being released and MUST NOT poll for completion, merge
  the pull request automatically, or open a promotion pull request.
- **FR-011**: The release path MUST contain no more than two purpose-built
  release workflows in addition to ordinary CI: one for release preparation
  and one for approval-gated publication.
- **FR-012**: Promotion, back-merge, branch-provenance guard, and standalone
  tag-dispatch chaining automation from the prior model MUST be removed or
  folded into the two-workflow release path.
- **FR-013**: Merges to `main` that do not increase the declared version
  MUST be treated as normal unreleased trunk state and MUST NOT fail or
  publish.
- **FR-014**: Publication detection on `main` MUST compare the declared
  version with the highest applicable stable published version; publication
  detection on `release/X.Y` MUST compare only within that `X.Y` line.
- **FR-015**: Publication MUST wait for explicit owner approval through the
  protected production environment before creating a version tag or release
  artifact.
- **FR-016**: No version tag MUST exist before production approval, and
  unapproved jobs MUST NOT have access to the tag-capable credential.
- **FR-017**: Protected version tags MUST be creatable only by the approved
  release automation identity; manual tag creation, tag mutation, and tag
  deletion MUST be rejected.
- **FR-018**: The pre-approval pull-request automation credential and the
  post-approval tag-capable credential MUST be separate least-privilege
  identities with separate secret storage boundaries.
- **FR-019**: After approval, publication MUST create the immutable version
  tag, container image, release notes, and build provenance for the same
  approved commit.
- **FR-020**: Publication MUST be idempotent for a given version when
  re-run after a partial failure.
- **FR-021**: Hotfixes MUST merge to `main` first; patch-line publication
  MUST use cherry-picks with source lineage when current `main` cannot be
  released.
- **FR-022**: Patch-line release notes MUST be forward-ported to `main`
  after a patch release.
- **FR-023**: Security documentation MUST state that only the latest minor
  release line is routinely supported.
- **FR-024**: Production documentation MUST publish from the latest released
  version tag, while development documentation MUST publish from `main`.
- **FR-025**: Dependency automation and release-metadata tooling MUST use
  `main` as their base branch.
- **FR-026**: The repository MUST provide an idempotent owner-run settings
  script that configures the trunk branch protections, patch-line branch
  protections, protected version tags, merge methods, and auto-merge state
  without embedding secrets.
- **FR-027**: Live contributor documentation, release documentation, agent
  instructions, and repository examples MUST NOT present the retired
  integration branch as a live target; historical specifications and
  changelogs may remain unchanged.
- **FR-028**: The migration MUST NOT modify application source under
  `packages/**`.
- **FR-029**: The migration MUST preserve SHA-pinned automation dependencies
  and least-privilege permission blocks.
- **FR-030**: The migration MUST include an owner handoff covering credential
  creation, environment protection, cutover, first-release validation,
  negative tests, legacy token revocation, and old-branch deletion.
- **FR-031**: Until the migration is merged on the trunk, rollback MUST be
  possible without rewriting application history.

### Key Entities *(include if feature involves data)*

- **Trunk**: The single long-lived integration line for all ordinary work.
- **Release artifact set**: The immutable published unit consisting of a
  protected version tag, container image digest, release notes, and build
  provenance.
- **Patch line**: An exceptional short-lived branch for patching one older
  minor release line.
- **Production approval**: The explicit owner decision that authorizes tag
  creation and artifact publication.
- **Release preparation identity**: The limited automation identity allowed
  to create version branches and pull requests before approval.
- **Release tag identity**: The highly constrained automation identity
  allowed to create protected version tags only after approval.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of live contributor instructions, agent instructions,
  dependency automation, and release automation target `main` or
  `release/**`; zero live instructions target the retired integration
  branch.
- **SC-002**: The release path contains at most two purpose-built release
  workflows and zero polling loops, promotion pull requests, or back-merge
  pull requests.
- **SC-003**: An unapproved release attempt produces zero protected tags,
  zero published images, and zero published release notes.
- **SC-004**: An approved release produces the complete release artifact
  set — protected tag, image digest, release notes, and build provenance —
  in one end-to-end validation run.
- **SC-005**: A normal non-versioning merge to the trunk produces zero
  release automation failures and zero artifacts.
- **SC-006**: A simulated patch for an older minor line is detected against
  the correct line 100% of the time, even when a newer minor version exists.
- **SC-007**: The long-lived personal release credential count is zero after
  cutover cleanup.
- **SC-008**: The owner can complete the cutover and negative-test checklist
  using only the prepared handoff, without inventing undocumented steps.
- **SC-009**: Production documentation reflects the latest released version
  after the next release automation run, while development documentation
  reflects the trunk.
- **SC-010**: All existing quality gates that apply to repository
  infrastructure changes pass without weakening any current lint, test,
  build, dependency, security-scan, or documentation checks.

## Assumptions

- The repository remains public, so required repository protection and
  deployment-environment features are available on its current plan.
- The owner is currently the sole human maintainer; approval gates are
  anti-automation controls, not four-eyes review.
- Changesets remain the project's versioning and release-notes mechanism.
- The container image registry and hosted release-notes destination remain
  the project's release artifact locations.
- Application behavior does not change; no application source migration is
  required.
- The owner or an administrator performs credential creation, repository
  settings changes, production approval, token revocation, and final branch
  deletion.
- Historical specifications, changelogs, and research documents may continue
  to mention the old branch model as historical context.
