# Feature Specification: Quick Wins and a Green Main

**Feature Branch**: `111-quick-wins-green-main`

**Created**: 2027-01-01

**Status**: Shipped

**Input**: User description: "111-quick-wins-green-main"

## Overview

This feature implements the second CI/release initiative ratified in
ADR-140/ADR-141 and ordered by the CI research: quick wins and a green `main`.
The users are the repository owner, contributors, automation operators, and AI
coding agents whose work is slowed or blocked by unstable trunk validation,
noisy dependency automation, cache eviction, repeated image construction, and
unnecessary documentation or security-analysis runs.

The feature has two inseparable goals. First, `main` must become trustworthy:
recurring trunk failures are investigated and fixed at their cause, integration
infrastructure is less fragile, and validation jobs fail within bounded time
without adding retries. Second, ordinary pull requests must waste less runner
time while preserving the existing required validation contract: Docker cache
writes are controlled, mock-service image construction is deduplicated,
documentation builds skip impossible deployments, dependency automation arrives
in fewer batches, and dependency advisories are detected on a daily trunk
schedule.

This is repository automation, test infrastructure, validation scripts, and
operator documentation. It does not implement template databases, change-based
skipping, merge queues, test retries, or required-check/rule changes.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Main failures are fixed at the cause (Priority: P1)

A maintainer merges a correct pull request and expects the authoritative push
validation on `main` to be green. When validation fails, the failure represents
a real product or test defect rather than missing images, expired fixed test
data, avoidable infrastructure races, or unbounded hangs. Known recurring
failure categories from the CI research are re-checked, fixed where they still
reproduce, and explicitly dispositioned where they do not.

**Why this priority**: A red or flaky trunk blocks release preparation and
undermines the exact-SHA release gate shipped in spec 110. Faster CI is not
useful if the trunk cannot be trusted.

**Independent Test**: Inspect the recurring-failure disposition evidence and
run the affected local or workflow-level tests. Verify that each researched
failure category has either a cause-level fix or a documented non-reproducing
disposition, that PostgreSQL image availability is prepared before integration
tests, and that no retry count increased. Value delivered: trunk validation is
more reliable without hiding failure.

**Acceptance Scenarios**:

1. **Given** the recurring failure list from the CI research, **When** the
   implementation completes, **Then** every listed failure category has a
   recorded reproduction result or non-reproduction disposition.
2. **Given** a failure category that still reproduces, **When** it is caused by
   test data, infrastructure ordering, or resource lifecycle rather than a
   product defect, **Then** the implementation fixes that cause instead of
   adding a retry.
3. **Given** backend integration validation, **When** it starts, **Then** the
   required database image is explicitly available before test containers are
   started.
4. **Given** a validation job that hangs, **When** it exceeds its bounded
   runtime, **Then** the job stops within the configured limit rather than
   running for hours.
5. **Given** existing test retry configuration, **When** the implementation is
   inspected, **Then** no retry count has increased as a substitute for fixing
   failures.

---

### User Story 2 - Docker and end-to-end work stops evicting itself (Priority: P1)

A contributor opens an ordinary pull request. End-to-end validation still tests
the same coverage, but repeated image construction is less wasteful: pull
requests do not fight one another to write the shared cache, documentation or
agent-instruction edits do not invalidate application image layers, identical
mock services share one image definition/cache identity, and teardown does not
spend fixed time waiting for services that will be discarded.

**Why this priority**: Cache eviction and repeated image construction are major
measured causes of slow end-to-end feedback. They affect nearly every full
pull-request run and consume scarce hosted-runner capacity.

**Independent Test**: Inspect workflow and image-build configuration with the
repository-local topology validators. Verify cache-write permissions by event,
shared mock-image construction, dockerignore coverage, teardown behavior, and
the prebuilt mock-image contract. Value delivered: the same end-to-end coverage
runs with less repeated construction and less cache churn.

**Acceptance Scenarios**:

1. **Given** a pull-request end-to-end job, **When** image construction runs,
   **Then** it may read shared cache entries but does not write new shared
   cache entries.
2. **Given** an authoritative `main` validation run, **When** image
   construction runs, **Then** at most one designated job writes the shared
   cache entries for the reusable images.
3. **Given** the mock services that use identical image content, **When**
   end-to-end images are built, **Then** they share one image definition and
   cache identity rather than one independent identity per service.
4. **Given** documentation-only or agent-instruction-only source edits, **When**
   application image construction calculates its build context, **Then** those
   files do not invalidate application image layers.
5. **Given** a completed or failed end-to-end validation job in automation,
   **When** its disposable stack is torn down, **Then** teardown does not wait
   through unnecessary graceful-stop timeouts.
6. **Given** the desktop end-to-end shards, **When** their workload is
   inspected, **Then** slow tests are distributed more evenly without reducing
   coverage or changing required check names.

---

### User Story 3 - Maintenance automation produces less noise (Priority: P2)

A maintainer reviews dependency and security automation. Related updates arrive
in useful groups instead of many isolated pull requests, dependency automation
does not constantly rebase itself after every trunk merge, major updates remain
separate for careful review, and new dependency advisories are detected on the
trunk even when no dependency-changing pull request is open.

**Why this priority**: Dependency pull requests were a large share of measured
CI consumption, and repeated automatic rebasing multiplied that cost. Advisory
visibility still matters because supply-chain security must not weaken while
noise is reduced.

**Independent Test**: Validate dependency automation configuration and audit
workflow triggers. Verify grouping, rebase behavior, major-update separation,
and the daily trunk audit without opening or merging dependency pull requests.
Value delivered: fewer redundant validation rounds with continuing advisory
visibility.

**Acceptance Scenarios**:

1. **Given** related GitHub Actions updates, **When** dependency automation
   proposes them, **Then** they are grouped so coupled action updates can move
   together.
2. **Given** production minor or patch updates, **When** dependency automation
   proposes them, **Then** low-risk groups are batched while major updates stay
   separate.
3. **Given** an open dependency pull request and an unrelated trunk merge,
   **When** dependency automation evaluates the pull request, **Then** it does
   not automatically rebase solely because the trunk moved.
4. **Given** a new dependency advisory with no open dependency update, **When**
   the daily trunk schedule runs, **Then** dependency audit evidence is
   produced on the trunk.
5. **Given** an ordinary pull request that does not change dependency metadata,
   **When** validation runs, **Then** it is not failed solely because a newly
   published unrelated advisory appeared.

---

### User Story 4 - Non-validation automation runs only when useful (Priority: P2)

A maintainer merges code, documentation, or a release tag. Documentation
publication work runs when it can publish useful output and is skipped when the
workflow has already determined that deployment must not happen. Supply-chain
scorecard analysis runs for the supported trunk/default-branch surfaces rather
than exceptional patch-line pushes that cannot publish releases.

**Why this priority**: These changes remove clear waste without changing
product validation coverage. They are smaller than cache and reliability work
but are explicitly ratified quick wins.

**Independent Test**: Inspect workflow trigger and conditional topology with
repository-local validators. Verify documentation path filtering, skip-deploy
behavior, and scorecard trigger scope. Value delivered: less runner time is
spent on output that cannot be used.

**Acceptance Scenarios**:

1. **Given** a trunk push that cannot affect documentation content, **When**
   workflow triggers are evaluated, **Then** the documentation deployment
   workflow does not run for that push.
2. **Given** a documentation workflow run whose pre-release deployment is
   intentionally skipped, **When** that decision is known, **Then** it does not
   still install and build documentation output that will be discarded.
3. **Given** an exceptional patch-line push, **When** scorecard triggers are
   evaluated, **Then** scorecard analysis does not run merely because of that
   branch pattern.
4. **Given** release-tag documentation publication, **When** tag-driven docs
   behavior is inspected, **Then** required tag publication behavior remains
   intact.

---

### User Story 5 - Quick-win effects are measured honestly (Priority: P3)

A maintainer reads the pull request and can distinguish measured improvement
from estimates. The implementation records baseline and post-change timing or
cache evidence where observable, identifies which savings remain unmeasured,
and does not declare the broader CI latency targets met from one optimized run.

**Why this priority**: The research measurements are estimates until confirmed.
This feature must improve the evidence base for the later template-database
and change-aware-skipping specs rather than overclaiming success.

**Independent Test**: Inspect the pull-request evidence and timing artifacts.
Verify baseline/post-change observations, unmeasured items, and the decision
about whether cross-job image sharing remains necessary. Value delivered: later
CI work is prioritized by evidence rather than hope.

**Acceptance Scenarios**:

1. **Given** locally or CI-observable timing evidence, **When** the PR is
   written, **Then** it reports before/after observations for the changed
   validation paths.
2. **Given** timing evidence that cannot be observed before merge, **When** the
   PR is written, **Then** it explicitly marks that evidence as unmeasured
   rather than estimating it as fact.
3. **Given** end-to-end image-build timing after the cache and mock-image
   changes, **When** it remains a dominant cost, **Then** the implementation or
   PR evidence records whether cross-job image sharing is still needed.
4. **Given** the accepted CI latency targets, **When** the PR is written,
   **Then** it does not claim those targets are met without the required
   representative sample.

---

### Edge Cases

- A pull request and a trunk validation run execute concurrently: pull-request
  jobs must not corrupt or evict shared cache entries by writing competing
  cache identities.
- A mock service appears identical but requires a service-specific runtime
  file: shared image construction must preserve the prebuilt-image contract
  rather than hiding the difference.
- A job occasionally needs longer than the bounded timeout because hosted
  runners are contended: timeout values are correctness guardrails against
  hangs, not latency targets, and must not be tightened beyond observed safe
  bounds.
- A dependency pull request becomes conflicted or outdated while automatic
  rebasing is disabled: a maintainer can still update it deliberately before
  merge.
- A new advisory appears between daily audits: normal dependency-changing pull
  requests still receive dependency validation; the daily schedule exists to
  prevent silent trunk drift.
- A documentation-affecting change also affects product code: documentation
  path filtering must not suppress validation-required workflows; it only
  controls non-required documentation publication automation.
- A recurring trunk failure cannot be reproduced locally or in a targeted run:
  the implementation records the evidence and monitoring disposition rather
  than inventing a speculative fix.
- Cache or image-build timing does not improve after the quick wins: the PR
  records that result and leaves larger structural work to the later CI
  initiative specs.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every recurring `main` failure category identified in the CI
  research MUST be re-checked and receive a documented reproduced/fixed or
  non-reproduced/monitor disposition.
- **FR-002**: Reproducible validation failures caused by fixed test data,
  infrastructure ordering, resource lifecycle, or missing images MUST be fixed
  at the cause.
- **FR-003**: Backend integration validation MUST explicitly make the required
  PostgreSQL image available before test containers start.
- **FR-004**: The implementation MUST NOT add or increase test retries as a
  substitute for fixing failures.
- **FR-005**: CI validation and end-to-end jobs MUST have explicit bounded
  timeouts no looser than 15 minutes where the research evidence shows that
  bound is safe; any exception MUST be justified by measured runtime evidence.
- **FR-006**: Pull-request image builds MUST be able to read shared Docker
  cache entries but MUST NOT write shared Docker cache entries.
- **FR-007**: Shared Docker cache entries MUST be written only from
  authoritative `main` validation and only from one designated job instance
  for each reusable image identity.
- **FR-008**: Mock services with identical image content MUST use one shared
  image definition and cache identity, while preserving the prebuilt-image
  contract enforced by the end-to-end runner.
- **FR-009**: Application image build context MUST exclude documentation,
  documentation-site, end-to-end harness, workflow/automation, changeset, and
  agent-instruction files that do not affect the application image.
- **FR-010**: Automated end-to-end stack teardown MUST avoid unnecessary
  graceful-stop waiting for disposable validation services.
- **FR-011**: Desktop end-to-end shard assignment MUST be rebalanced from the
  currently measured uneven distribution, without reducing test coverage or
  changing the aggregate `e2e` contract.
- **FR-012**: Dependency automation MUST group coupled GitHub Actions updates,
  batch appropriate production minor/patch updates, and keep major updates
  separate.
- **FR-013**: Dependency automation MUST NOT automatically rebase open update
  pull requests merely because the target branch moved; deliberate maintainer
  updating must remain possible.
- **FR-014**: Dependency audit MUST run on a daily trunk schedule in addition
  to dependency-relevant validation triggers.
- **FR-015**: Ordinary pull requests that do not change dependency metadata
  MUST NOT fail solely because a newly published unrelated advisory appears.
- **FR-016**: Documentation publication automation MUST use path-appropriate
  trunk triggers so code-only pushes do not rebuild documentation output.
- **FR-017**: When documentation deployment is already determined to be
  skipped, documentation automation MUST skip the installation/build work whose
  output would be discarded.
- **FR-018**: Documentation tag publication behavior MUST remain intact for
  release tags and pre-release skip decisions.
- **FR-019**: Scorecard automation MUST NOT run for exceptional `release/**`
  branch pushes merely because of that branch pattern.
- **FR-020**: The implementation MUST NOT change required check names,
  repository rulesets, human merge authority, production approval behavior, or
  release publication ordering.
- **FR-021**: The implementation MUST NOT implement template databases,
  change-based skipping, merge queues, preflight gating, or cross-workflow
  image promotion.
- **FR-022**: Workflow logic introduced or altered for this feature MUST be
  tested first through repository-local automated tests or script-level test
  harnesses.
- **FR-023**: Repository workflow validation that asserts CI or release
  topology MUST be updated in the same change whenever this feature alters the
  asserted topology.
- **FR-024**: Existing automation dependencies introduced or updated by this
  feature MUST remain pinned and least-privilege permission blocks MUST be
  preserved or narrowed.
- **FR-025**: The pull request MUST report before/after timing or cache
  evidence where observable and MUST explicitly mark unavailable measurements
  as unmeasured.
- **FR-026**: The pull request MUST record whether end-to-end image builds
  remain a dominant cost after the cache/mock-image changes and whether
  cross-job image sharing is still needed.
- **FR-027**: Trunk-failure disposition and monitoring evidence MUST be
  documented in the spec artifacts or linked operator documentation so later
  CI work can distinguish fixed causes from unresolved intermittents.

### Key Entities *(include if feature involves data)*

- **Trunk failure disposition**: The recorded evidence for one recurring
  failure category: reproduced or not, root cause if known, fix or monitoring
  decision, and validation evidence.
- **Reusable image identity**: The logical image/cache identity shared by one
  or more validation services with equivalent image content.
- **Cache writer**: The single authoritative trunk job allowed to write a
  shared reusable-image cache identity.
- **Dependency update group**: A batch of related dependency updates that
  should be reviewed and validated together.
- **Validation timeout**: The bounded runtime after which an automation job is
  treated as hung rather than allowed to consume the default maximum.
- **Timing evidence**: Before/after measurements, cache observations, and
  explicit unmeasured caveats used to evaluate quick-win effectiveness.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of the recurring trunk-failure categories listed in the CI
  research have a documented reproduction disposition, and 100% of reproduced
  infrastructure/test causes receive a cause-level fix rather than a retry.
- **SC-002**: 100% of backend integration validation lanes prepare the required
  database image before test-container startup.
- **SC-003**: Test retry counts increase by 0 across all validation automation.
- **SC-004**: 100% of CI validation/end-to-end jobs covered by the research
  timing evidence have explicit timeouts; 100% are no more than 15 minutes
  except any individually documented exception justified by measured runtime
  evidence.
- **SC-005**: Pull-request workflow definitions contain 0 shared-cache write
  outputs, while authoritative trunk validation retains exactly one designated
  writer for each reusable image identity.
- **SC-006**: The identical mock services use 1 shared image/cache identity
  rather than 8 independent identities, and the prebuilt-image validation
  passes.
- **SC-007**: Application image context excludes 100% of the ratified
  non-application documentation, workflow, harness, changeset, and
  agent-instruction paths identified for this feature.
- **SC-008**: Disposable end-to-end teardown in automation waits 0 seconds for
  services to stop after termination is requested.
- **SC-009**: Dependency automation configuration produces grouped coupled
  action updates, grouped eligible production minor/patch updates, separate
  major updates, and 0 automatic target-branch-move rebases.
- **SC-010**: The trunk dependency audit runs at least once per day without
  requiring a dependency-changing pull request.
- **SC-011**: Documentation publication performs 0 discarded install/build
  operations after a skip-deploy decision and does not run for code-only trunk
  pushes.
- **SC-012**: Scorecard automation contains 0 `release/**` push triggers.
- **SC-013**: Required check names, rulesets, merge methods, production
  approval behavior, retry counts, and release publication ordering have 0
  unintended changes.
- **SC-014**: The PR contains before/after evidence for every locally or
  CI-observable quick-win timing path and explicitly labels 100% of unavailable
  real-world measurements as unmeasured.
- **SC-015**: The implementation adds 0 template-database, change-skipping,
  merge-queue, preflight-gating, or image-promotion behavior.

## Assumptions

- The repository remains on the GitHub Free plan with GitHub-hosted runners and
  one human maintainer.
- Required check names remain `check`, `e2e`, `Analyze
  (javascript-typescript)`, and `Analyze (actions)` unless a separately
  ratified decision changes them.
- The 15-minute timeout is a hang guard based on the research's slowest
  successful job evidence, not a hard latency target.
- Some intermittent failures may not reproduce during this feature; honest
  non-reproduction evidence plus monitoring is an acceptable disposition for
  those specific categories.
- Cache behavior across GitHub Actions runs cannot be fully proven locally;
  static topology validation plus PR/main run observations are the available
  evidence boundary.
- Cross-job image sharing is not automatically required. It is considered only
  if post-change evidence shows image building remains a dominant cost, and any
  large implementation belongs to a later decision rather than being hidden in
  this quick-win feature.
- Dependency automation changes affect future update pull requests; existing
  open Dependabot pull requests do not need to be rewritten by this feature.
