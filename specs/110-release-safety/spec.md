# Feature Specification: Release Safety

**Feature Branch**: `110-release-safety`

**Created**: 2027-01-01

**Status**: Shipped

**Input**: User description: "CI/release initiative — first item: Release safety"

## Overview

This feature implements the first CI/release initiative ratified in ADR-140:
publish only verified version commits. The users are the repository owner,
contributors, automation operators, AI coding agents, and self-hosters who rely
on published Componode artifacts. Today a release can be tagged before the
exact released commit has completed validation, ordinary version detection can
treat later commits as release candidates, and the published image is not the
image exercised by the release smoke test.

The feature closes those gaps in the release path. Publication waits for the
required validation evidence on the exact version-bump commit before asking for
production approval; only the commit that changed the product version is
publishable; the image is built and smoke-tested before the immutable tag is
created; release versioning uses one product version; and the operator-facing
release documentation explains rollback and platform-specific artifacts.

This is primarily repository automation, release tooling, validation scripts,
and documentation. The only expected application-facing change is version
metadata needed so the agent truthfully reports the product version. The later
CI initiative items — quick wins and a green `main`, template databases, and
change-based skipping — are out of scope.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Publication waits for verified evidence (Priority: P1)

A maintainer merges a release version pull request. Before the repository asks
for production approval, release publication confirms that the exact commit to
be published has successful results for the required correctness, end-to-end,
and static-analysis checks. Missing or still-running checks cause publication
to wait; failed or cancelled checks stop publication without an override. The
same verification applies to patch-line releases and manual repair runs.

**Why this priority**: This is the central safety property of ADR-140. A
release process that asks a human to approve unverified code recreates the
failure mode this initiative exists to remove.

**Independent Test**: Exercise the release-gate logic with simulated exact-SHA
check states and inspect the workflow dependency order. Verify that success is
required before the production approval job, pending evidence waits, and failed
evidence stops the run. Value delivered: no release can reach approval merely
because validation has not finished or has failed.

**Acceptance Scenarios**:

1. **Given** a version-bump commit with successful required validation on its
   exact SHA, **When** release publication starts, **Then** it may proceed to
   the production approval boundary.
2. **Given** a version-bump commit whose required validation is still running
   or missing, **When** release publication starts, **Then** it waits and does
   not request production approval.
3. **Given** a version-bump commit with any required validation failed or
   cancelled, **When** release publication starts, **Then** it stops before
   production approval and exposes no override path.
4. **Given** repeated or superseded check runs for the same SHA, **When** the
   gate evaluates evidence, **Then** it uses the latest run of each required
   check name rather than stale earlier evidence.
5. **Given** a manual repair publication run or a `release/X.Y` patch-line
   publication, **When** the same release path executes, **Then** it passes
   through the same verification gate.

---

### User Story 2 - Only the authorized version-bump commit is publishable (Priority: P1)

A contributor, dependency automation job, maintainer, or AI agent opens a pull
request. Ordinary work cannot change the product version. Only the release
preparation automation's version pull request may change it, and publication
accepts only the commit that actually performed the authorized version bump.
A later trunk commit made before the tag exists is not treated as publishable
merely because no tag exists yet.

**Why this priority**: Exact-SHA validation is meaningless unless the release
candidate is also exact. Binding publication to the authorized version-bump
commit prevents hand-edited versions, unrelated later merges, and accidental
release detection from bypassing validation.

**Independent Test**: Run the version-guard test matrix over authorized version
PRs, unauthorized user/agent edits, dependency PRs that do not touch the product
version, the push of the merged version commit, and later non-version commits.
Value delivered: one unambiguous release candidate with one unambiguous
validation target.

**Acceptance Scenarios**:

1. **Given** an ordinary pull request that changes the product version without
   using the authorized release-preparation path, **When** validation runs,
   **Then** the version guard fails.
2. **Given** a dependency-only pull request that does not change the product
   version, **When** validation runs, **Then** the version guard does not block
   it.
3. **Given** the authorized release-preparation version pull request, **When**
   validation runs, **Then** the version guard permits the product-version
   change.
4. **Given** the push created by merging that authorized version pull request,
   **When** validation runs on the push, **Then** the guard does not fail the
   merged version commit merely because the version differs from the previous
   release.
5. **Given** a later commit after the version-bump commit but before tag
   creation, **When** publication detection evaluates it, **Then** it is not
   accepted as the publishable release candidate.
6. **Given** an exceptional patch line, **When** its version is evaluated,
   **Then** the same authorized-version rule applies within that patch line.

---

### User Story 3 - One product version drives release bookkeeping (Priority: P1)

A contributor adds release metadata for a user-facing change. Every changeset
names the product package so release preparation can compute a real product
version increase. Release preparation rejects a computed version that is not
higher than the current one and no longer bumps private sub-package versions as
release noise. The agent reports that same product version as its informational
agent version.

**Why this priority**: The v1.3.0 release showed that sub-package-only release
metadata can produce an unchanged product version and an empty release. One
product version is the identifier that validation, the agent image, release
notes, and published artifacts must share.

**Independent Test**: Exercise changeset validation and release-version
computation with product-named, sub-package-only, missing, unchanged, lower,
and higher version inputs; inspect agent version metadata in the built agent
artifact. Value delivered: release bookkeeping cannot silently produce an
unchanged or internally inconsistent release.

**Acceptance Scenarios**:

1. **Given** a pull request containing a changeset that names only
   `@componode/*` packages, **When** validation runs, **Then** it fails because
   the product package is not named.
2. **Given** a user-facing change with a changeset naming the product package,
   **When** validation runs, **Then** the changeset rule passes.
3. **Given** release metadata that would leave the product version unchanged or
   lower it, **When** release preparation runs, **Then** it rejects the release.
4. **Given** release preparation for a valid release, **When** versioning is
   computed, **Then** private sub-package versions are not bumped as part of the
   release bookkeeping.
5. **Given** a built agent artifact, **When** it reports its informational
   agent version, **Then** the value is the product version for the same source
   commit.

---

### User Story 4 - The tested image is published before the immutable tag (Priority: P1)

After production approval, release publication builds the release image and
runs the smoke test against that exact image. Only after the smoke test passes
does automation create and push the immutable version tag, publish provenance,
and create the GitHub Release. A failed build or smoke test leaves no version
tag behind.

**Why this priority**: Immutable tags make publication ordering safety-critical.
Creating the tag before validation or before a successful smoke test can leave
a permanent release identifier pointing at artifacts that never became valid.

**Independent Test**: Inspect and execute the release publication workflow
logic in a non-production harness or script-level test matrix. Verify job order,
the smoke-test image reference, and the absence of tag creation when build or
smoke-test stages fail. Value delivered: the immutable release identifier is
created only for a smoke-tested artifact.

**Acceptance Scenarios**:

1. **Given** an approved release candidate, **When** publication proceeds,
   **Then** image build and smoke test complete successfully before tag
   creation is attempted.
2. **Given** a smoke-test failure, **When** publication stops, **Then** no
   version tag is created or pushed.
3. **Given** the smoke test, **When** it selects its target, **Then** it tests
   the image being published rather than rebuilding a different local image.
4. **Given** a successful smoke test, **When** publication continues, **Then**
   the tag, image reference, provenance attestation, and GitHub Release all
   describe the same approved commit and product version.
5. **Given** a manual repair run after partial publication, **When** it is
   invoked, **Then** it follows the same ordering and verification rules rather
   than bypassing them.

---

### User Story 5 - Platform artifacts and rollback are operationally clear (Priority: P2)

A self-hoster downloads release artifacts or reads release documentation after
a publish. The release process builds the arm64 image on a native arm64 runner,
clearly labels the image tarball as amd64, removes unused host build work from
publication, and documents the manual rollback procedure. Rollback never mutates
or deletes immutable tags; fixes ship as new patch versions.

**Why this priority**: These items do not change the core verification gate,
but they determine whether the published artifact set is understandable,
efficient, and recoverable once release safety is enforced.

**Independent Test**: Inspect the publication workflow and generated release
documentation. Verify native arm64 construction, amd64 tarball naming or notes,
absence of the unused host build, and a rollback procedure covering image
movement, bad-release marking, immutable tags, and patch remediation. Value
delivered: release operators can identify and recover the published artifact
set without inventing procedure.

**Acceptance Scenarios**:

1. **Given** a multi-platform release image build, **When** the arm64 variant is
   produced, **Then** it uses a native arm64 runner rather than emulation.
2. **Given** release assets for download, **When** a user inspects the image
   tarball name or release notes, **Then** the artifact is clearly identified
   as amd64-only where applicable.
3. **Given** the publication job definition, **When** its steps are inspected,
   **Then** unused host dependency installation and host application build work
   are absent.
4. **Given** a bad published release, **When** the maintainer follows the
   rollback documentation, **Then** it explains how to move mutable deployment
   references back to a prior known-good image without changing immutable tags.
5. **Given** a defect in a published release, **When** the corrective path is
   documented, **Then** the fix ships as a new patch version rather than by
   rewriting the existing release.

---

### Edge Cases

- A required check is absent because its workflow has not yet started: the
  gate waits rather than treating absence as failure or success.
- A required check has several runs for the exact SHA: only the latest run for
  each required check name determines readiness.
- A required check is cancelled by infrastructure or a user: publication stops
  and does not treat cancellation as success.
- A non-version commit lands after the version-bump commit before the tag is
  created: it is not publishable merely because release detection sees a
  version/tag gap.
- An unauthorized hand edit changes only whitespace or formatting around the
  product version: the version guard evaluates the declared version content,
  not merely file-touch noise.
- A dependency pull request updates package metadata without changing the
  product version: it remains mergeable.
- The merged version commit's own push validation must not false-fail simply
  because the version now differs from the prior tag.
- Release metadata names the product package but the computed version is not
  higher than the current declared version: release preparation rejects it.
- The smoke-test stack cannot start or the image fails its smoke test: no tag
  is created.
- The native arm64 build or publication lane fails: publication does not
  partially succeed as a complete multi-platform release.
- A repair run is triggered after some artifacts already exist: it uses the
  same verification and ordering rules and converges without weakening
  immutability.
- Rollback is needed after users have pulled a bad image: documentation must
  distinguish moving mutable references from altering immutable release
  evidence.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Release publication MUST verify successful required validation
  on the exact commit selected for publication before requesting production
  approval.
- **FR-002**: Required release evidence MUST include the aggregate correctness
  gate, the aggregate end-to-end gate, and both static-analysis lanes using
  their current required check names.
- **FR-003**: The release gate MUST use the latest run of each required check
  name for the exact SHA when multiple runs exist.
- **FR-004**: Missing or incomplete required evidence MUST cause the release
  gate to wait; it MUST NOT be treated as success.
- **FR-005**: Failed or cancelled required evidence MUST stop publication
  before production approval, with no maintainer or automation override.
- **FR-006**: Manual repair publication runs and `release/X.Y` patch-line
  publication MUST pass through the same verification gate as `main`
  publication.
- **FR-007**: Only the commit that changed the product version through the
  authorized release-preparation path MUST be publishable.
- **FR-008**: Product-version changes in ordinary pull requests MUST fail
  validation unless they come from the authorized release-preparation
  automation and version-pull-request shape.
- **FR-009**: The product-version guard MUST compare only the product version,
  so dependency or private sub-package metadata changes that do not alter it
  are not blocked.
- **FR-010**: The product-version guard MUST NOT false-fail the push validation
  of the merged authorized version commit.
- **FR-011**: Release detection MUST NOT treat a later non-version commit as
  publishable merely because the corresponding version tag does not yet exist.
- **FR-012**: Every changeset that affects release versioning MUST name the
  product package, and pull-request validation MUST reject changesets that
  name only private sub-packages.
- **FR-013**: Release preparation MUST reject a computed product version that
  is unchanged from or lower than the current product version.
- **FR-014**: Release preparation MUST NOT bump private sub-package versions
  as part of product release bookkeeping.
- **FR-015**: The agent artifact MUST report the product version as its
  informational agent version for the same source commit.
- **FR-016**: Publication MUST build the release image before creating the
  version tag.
- **FR-017**: Publication MUST smoke-test the exact image selected for
  publication before creating the version tag.
- **FR-018**: The smoke-test automation MUST target the newly built publication
  image rather than always building or selecting a separate local image.
- **FR-019**: A build or smoke-test failure MUST prevent version-tag creation
  and push.
- **FR-020**: After successful build and smoke test, publication MUST create
  and push the immutable version tag, publish the image reference, attach or
  publish build provenance, and create the GitHub Release for the same approved
  commit and product version.
- **FR-021**: Publication MUST NOT promote a separately CI-built image as the
  release image in this feature.
- **FR-022**: End-to-end validation MAY continue to test its own build of the
  same source commit; this feature does not require image promotion across
  workflows.
- **FR-023**: The publication process MUST build the arm64 image on a native
  arm64 runner.
- **FR-024**: The release image tarball or its release notes MUST clearly label
  the tarball as amd64-only when it contains only that platform.
- **FR-025**: Unused host dependency-installation and host application-build
  steps MUST be removed from the publication path when the image build already
  compiles the application.
- **FR-026**: Release documentation MUST describe the manual rollback procedure,
  including how mutable deployment references are moved back to a known-good
  image digest while immutable tags remain unchanged.
- **FR-027**: Release documentation MUST state that remediation of a bad
  release ships as a new patch version rather than by mutating or deleting the
  original tag.
- **FR-028**: This feature MUST NOT add test retries as a substitute for
  fixing failures on `main`.
- **FR-029**: Workflow logic introduced or altered for this feature MUST be
  tested first through repository-local automated tests or script-level test
  harnesses, because release workflows are not fully exercised by ordinary pull
  request CI.
- **FR-030**: Repository workflow validation that asserts CI or release
  topology MUST be updated in the same change whenever this feature alters the
  asserted topology.
- **FR-031**: Existing required check names, repository rulesets, human merge
  authority, squash-only merge behavior, and the production approval boundary
  MUST remain unchanged.
- **FR-032**: Existing automation dependencies introduced or updated by this
  feature MUST remain pinned and least-privilege permission blocks MUST be
  preserved or narrowed.
- **FR-033**: Release documentation MUST state what remains unverified by pull
  request automation and requires a maintainer-supervised real release run.
- **FR-034**: This feature MUST NOT implement the later CI initiative items:
  general quick-win CI optimizations, template-database migration, or
  change-based check skipping.

### Key Entities *(include if feature involves data)*

- **Release candidate**: The exact source commit and product version selected
  for publication.
- **Version-bump commit**: The authorized commit that changed the product
  version and is the only publishable commit for that release.
- **Release evidence**: The latest required validation results associated with
  the release candidate's exact SHA.
- **Production approval**: The explicit owner decision that occurs only after
  release evidence is verified.
- **Release artifact set**: The immutable version tag, container image digest,
  image tarball, provenance attestation, and GitHub Release for one product
  version.
- **Smoke-tested image**: The exact publication image that passed the release
  smoke test before tag creation.
- **Patch line**: An exceptional `release/X.Y` branch that uses the same
  release safety rules as the trunk.
- **Manual repair run**: A maintainer-invoked publication recovery path that
  remains subject to the same gates and ordering.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In the complete release-gate test matrix, 100% of failed or
  cancelled required-check states stop before production approval and 0 expose
  an override path.
- **SC-002**: In simulated missing or pending required-check states, 100% wait
  for evidence and 0 are treated as successful.
- **SC-003**: In repeated-check scenarios, 100% of gate evaluations use the
  latest run for each required check name on the exact SHA.
- **SC-004**: In the version-guard test matrix, 100% of unauthorized product
  version edits fail validation, while 100% of dependency-only changes that do
  not alter the product version pass the guard.
- **SC-005**: The push validation of the merged authorized version commit
  produces 0 false version-guard failures in its test fixture or live pull
  request evidence.
- **SC-006**: Release-detection tests accept only the authorized version-bump
  commit and reject 100% of later non-version commits as publishable candidates.
- **SC-007**: 100% of tested changesets naming only private sub-packages are
  rejected, and 100% of valid product-named changesets pass validation.
- **SC-008**: Release-preparation tests reject 100% of unchanged or lower
  computed product versions.
- **SC-009**: A valid release-preparation fixture changes the product version
  while changing 0 private sub-package versions.
- **SC-010**: The built agent artifact reports an informational agent version
  identical to the product version in 100% of inspected test builds.
- **SC-011**: Workflow-order verification proves that tag creation occurs after
  image build and smoke test in 100% of release publication paths, including
  manual repair.
- **SC-012**: Simulated build or smoke-test failure produces 0 created or
  pushed version tags.
- **SC-013**: The publication definition uses a native arm64 runner for the
  arm64 image and contains 0 unused host application-build steps.
- **SC-014**: Release assets or notes identify the amd64-only tarball in 100%
  of applicable release publication paths.
- **SC-015**: The rollback documentation covers mutable-reference restoration,
  bad-release marking, immutable-tag preservation, and patch-version
  remediation with 0 undocumented operator-invented steps.
- **SC-016**: The implementation adds 0 test retries and 0 changes to required
  check names, repository rulesets, merge methods, or production approval
  policy.

## Assumptions

- The repository remains on the GitHub Free plan with GitHub-hosted runners and
  one human maintainer.
- Required check names remain `check`, `e2e`, `Analyze
  (javascript-typescript)`, and `Analyze (actions)` unless a separately
  ratified decision changes them.
- Release and publication workflows cannot be fully exercised by pull request
  CI; their logic must be tested through scripts and structural workflow
  validation, with any remaining real-run uncertainty documented in the PR.
- Native arm64 GitHub-hosted runner capacity is available to this public
  repository; if availability changes, publication fails closed rather than
  silently substituting emulation.
- The existing production environment approval boundary remains the human
  authorization point; this feature changes what automation must prove before
  requesting that approval.
- No product API endpoint, database schema, importer behavior, or browser-visible
  product workflow is expected to change.
- The existing untracked local `.devin/sec-review_OLD` files are unrelated to
  this feature and must not be included in the implementation.
