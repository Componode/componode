# Feature Specification: CI Speed Docker Build Cache

**Feature Branch**: `087-docker-build-cache`

**Created**: 2026-12-03

**Status**: Shipped

**Input**: User description: "Implement CI-speed slice 2 ratified in ADR-135: restructure the root and agent Docker images with manifest-first layering so source-only changes do not invalidate dependency installation layers, and make Compose image builds in GitHub Actions use buildx/GitHub Actions cache. Preserve the stable e2e gate and full validation semantics; keep Docker layer caching separate from pnpm/turbo caching; defer GHCR pre-publication, boot/seed/enrollment optimization, Playwright topology changes, and any hard wall-clock correctness gate. The implementation PR targets main directly and remains small/reversible."

## Overview

This feature implements the second reversible CI-speed slice ratified in
ADR-135. The users are contributors, maintainers, automation operators, and AI
coding agents who need fast but trustworthy pull-request feedback. The current
end-to-end workload repeatedly pays image-build cost because the application and
agent image definitions copy all source before installing dependencies. As a
result, even a source-only edit can invalidate expensive dependency work, and
hosted CI cannot yet reuse Docker layers effectively across runs.

The feature improves cache locality in image construction and enables safe
reuse of unchanged image layers in GitHub Actions. It is limited to container
build structure, CI build-cache wiring, supporting validation, and evidence
collection. It does not change application behavior, test selection, browser
coverage, Playwright sharding, release automation, image publication, or the
required validation gates.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Source-only edits reuse dependency work (Priority: P1)

A contributor changes application source code without changing dependency
manifests. When the application or agent image is rebuilt, the dependency
installation work is reused rather than repeated. When a dependency manifest or
lockfile does change, dependency installation is correctly rebuilt so images
never contain stale dependencies.

**Why this priority**: This is the correctness-preserving prerequisite for all
Docker layer-cache value. Without manifest-first layering, even a perfectly
configured cache is frequently invalidated by unrelated source edits.

**Independent Test**: Build the application and agent images once, make a
source-only change, and inspect a controlled rebuild to verify that dependency
installation layers are reused while application build layers still reflect the
new source. Repeat with a dependency-manifest change in a disposable test
context and verify dependency installation is invalidated. Value delivered:
repeat builds become cheaper without risking stale dependencies.

**Acceptance Scenarios**:

1. **Given** unchanged dependency manifests and lockfiles, **When** only source
   files change and an image is rebuilt, **Then** dependency installation work
   is eligible for layer reuse for both the application and agent images.
2. **Given** a dependency manifest or lockfile change, **When** an image is
   rebuilt, **Then** dependency installation is not reused from a stale layer.
3. **Given** the restructured images, **When** they are built successfully,
   **Then** they retain their existing runtime user, startup command, exposed
   ports, environment defaults, health behavior, and ability to run the same
   application or agent payload.
4. **Given** generated or local-only files in the working tree, **When** an
   image is built, **Then** those files do not leak into the image merely
   because the copy order changed.

---

### User Story 2 - Hosted Compose builds reuse safe Docker layer cache (Priority: P1)

A maintainer looks at repeated pull-request or protected-branch end-to-end
runs. Locally built workload images use the GitHub Actions build-cache backend
through the container build system, so unchanged layers can be reused across
runs. Cache reuse is scoped per image and cannot substitute for source checkout,
image construction, validation execution, or test outcomes.

**Why this priority**: Hosted runners start with little reusable local Docker
state. Cross-run layer reuse is the main lever that reduces repeated image-build
cost now and prevents later Playwright sharding from multiplying that cost.

**Independent Test**: Inspect and exercise an end-to-end workflow run in which
every locally built workload image is configured for build-cache import/export.
Compare a cache-populating run and a later warm-cache run or controlled build
invocation, verifying unchanged layers are reused when available and the full
suite still executes. Value delivered: lower repeated build cost without
weakening validation.

**Acceptance Scenarios**:

1. **Given** a GitHub Actions end-to-end run, **When** workload images are
   built, **Then** every locally built workload image is configured to use the
   hosted build-cache backend.
2. **Given** distinct workload images, **When** cache entries are written,
   **Then** cache scopes or keys distinguish the images so one image's layers
   are not treated as another image's cache.
3. **Given** a warm cache entry for unchanged inputs, **When** a later build
   runs, **Then** eligible unchanged layers are reused while changed source or
   manifest inputs still invalidate the appropriate layers.
4. **Given** a cache miss, expired cache entry, or cache backend failure that is
   surfaced by the build system, **When** CI runs, **Then** the failure mode is
   visible and the workflow does not silently skip required image construction
   or validation.
5. **Given** completed image builds, **When** the end-to-end gate evaluates,
   **Then** the required context remains named exactly `e2e` and the full suite
   still runs rather than being replaced by cached results.

---

### User Story 3 - Docker build-cache effectiveness is measurable (Priority: P2)

A maintainer or agent evaluates whether this slice actually reduces end-to-end
cost. Each relevant CI run exposes human-readable evidence for image-build
duration and machine-readable timing evidence suitable for later before/after
comparison. Slow builds are reported as evidence but do not fail the pull
request solely because a latency target was missed.

**Why this priority**: ADR-135 makes measurement part of implementation. The
project needs evidence to decide whether GitHub Actions cache is sufficient or
whether deferred options such as registry-published reusable images need to be
reconsidered.

**Independent Test**: Open a completed workflow run, inspect its summary for
image-build timing/cache evidence, download the corresponding machine-readable
artifact, and verify that the data identifies the run, build lane or phase,
outcome, timestamps, and elapsed duration. Value delivered: durable evidence
for cache-effectiveness review and later CI-speed decisions.

**Acceptance Scenarios**:

1. **Given** a completed end-to-end workflow run, **When** a maintainer opens
   the run summary, **Then** image-build timing or cache-effectiveness evidence
   is visible without downloading raw logs.
2. **Given** a completed end-to-end workflow run, **When** artifacts are
   inspected, **Then** machine-readable timing evidence for the image-build
   phase is present.
3. **Given** machine-readable timing data, **When** automation parses it,
   **Then** it identifies the workflow run, lane or phase, outcome, start time,
   end time, and elapsed duration.
4. **Given** an unusually slow image build, **When** the evidence is reported,
   **Then** the run does not fail solely because a wall-clock budget was
   exceeded.

---

### Edge Cases

- A source-only edit touches many files but no dependency manifests: dependency
  installation remains cache-eligible while application compile/build layers
  still reflect the new source.
- A lockfile or package manifest changes: dependency installation must not use
  a stale cached layer.
- A cache entry is evicted by the hosted cache service or expires: the build
  must still complete normally as a cold build.
- Cache export fails after a correct image build: the failure must be visible
  according to the build system's behavior and must not be mistaken for a
  successful cached validation result.
- Different workload images share common base layers: shared layer reuse is
  acceptable, but image-specific cache scopes must not collapse distinct build
  definitions into ambiguous cache entries.
- Generated private certificates, secrets, or local environment files exist in
  the working tree: they must remain outside image build inputs and cache
  payloads.
- A base-image digest or runtime base layer changes: dependent layers invalidate
  normally rather than reusing incompatible filesystem state.
- A contributor cancels a run during cache export or artifact upload: later runs
  must still be able to build from whatever valid cache entries exist.
- Hosted-runner cache latency makes a warm build slower than expected: timing
  is reported, but latency alone does not fail correctness validation.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The application image definition MUST be restructured so
  dependency-relevant manifests are copied and dependency installation runs
  before application source is copied.
- **FR-002**: The agent image definition MUST be restructured so
  dependency-relevant manifests are copied and dependency installation runs
  before agent/application source is copied.
- **FR-003**: With dependency manifests and lockfiles unchanged, source-only
  changes MUST NOT invalidate the dependency-installation layer of either the
  application or agent image.
- **FR-004**: Dependency manifest, workspace manifest, package-manager, or
  lockfile changes MUST invalidate dependency installation appropriately so
  stale dependencies are never reused.
- **FR-005**: Restructured application and agent images MUST preserve existing
  runtime behavior, including startup command, runtime user, working directory,
  exposed ports, environment defaults, volume expectations, and healthcheck
  behavior.
- **FR-006**: Image build inputs MUST continue to exclude node_modules, local
  build output, environment files, secrets, generated private material, and
  other files already excluded from the build context.
- **FR-007**: GitHub Actions end-to-end image construction MUST use the hosted
  Docker build-cache backend for every locally built Compose workload image.
- **FR-008**: Build-cache configuration MUST use image-specific scopes or keys
  sufficient to prevent ambiguous cache reuse across distinct image build
  definitions.
- **FR-009**: Docker layer-cache reuse MUST be limited to image construction
  inputs and MUST NOT cache, skip, or reuse test outcomes, validation outcomes,
  source checkout, seed data, runtime database state, or Playwright results.
- **FR-010**: A cache miss, cold cache, or expired cache entry MUST still result
  in a complete image build; absence of cache MUST NOT skip required validation.
- **FR-011**: This slice MUST NOT publish or consume mutable pre-built reusable
  workload images from GHCR or another registry as a substitute for local image
  construction.
- **FR-012**: Docker layer caching MUST remain separate from pnpm dependency
  caching and Turbo build-output caching; this slice MUST NOT attempt to unify
  those cache systems.
- **FR-013**: The stable required end-to-end gate context MUST remain named
  exactly `e2e`.
- **FR-014**: Full end-to-end validation semantics MUST remain unchanged: this
  slice MUST NOT introduce impact-only selection, smoke-only validation,
  release-only full validation, or a post-merge-only escape hatch.
- **FR-015**: This slice MUST NOT change Playwright browser projects, shard
  counts, shard-per-stack topology, test isolation semantics, retries, or the
  set of Playwright tests required before merge.
- **FR-016**: This slice MUST NOT optimize or redesign boot, seed, reset,
  enrollment, or teardown fixed costs except for instrumentation needed to
  understand image-build cache effectiveness.
- **FR-017**: Wall-clock latency MUST remain report/review evidence only and
  MUST NOT become a hard correctness gate failure in this slice.
- **FR-018**: End-to-end CI evidence MUST include human-readable image-build
  timing or cache-effectiveness information in the workflow summary.
- **FR-019**: End-to-end CI evidence MUST include machine-readable JSON timing
  for the image-build phase with enough structured fields to identify the
  workflow run, lane or phase, outcome, start time, end time, and elapsed
  duration.
- **FR-020**: Existing branch protection, dependency-review, static-analysis,
  release, human-merge, and anti-auto-merge contracts MUST remain unchanged.
- **FR-021**: Repository documentation that describes CI validation topology,
  container builds, or the end-to-end workload MUST be updated when this feature
  changes those facts, without duplicating facts that already have another
  source of truth.
- **FR-022**: Validation of this feature MUST include automated structural
  checks of Dockerfile layering and cache wiring where practical, plus evidence
  from the pull request's own CI run.
- **FR-023**: The implementation MUST remain small and reversible as one pull
  request targeting `main`.

### Key Entities *(include if feature involves data)*

- **Application image**: The container image that runs the Componode backend
  and serves the built frontend in the workload.
- **Agent image**: The container image that runs the Import Agent runtime in
  the workload.
- **Workload image**: Any image built locally for the isolated end-to-end
  Compose stack, including application, agent, mock, and runner images.
- **Dependency-installation layer**: The image layer or layer sequence that
  resolves and installs package dependencies before source compilation.
- **Build cache**: Reusable container-layer state imported or exported by the
  build system across hosted CI runs.
- **Cache scope**: The image-specific cache namespace that prevents unrelated
  build definitions from being interpreted as interchangeable.
- **Image-build timing artifact**: Machine-readable evidence describing image
  build/cache phase timing for one workflow run.
- **Stable e2e gate**: The required validation context that represents the
  complete end-to-end result regardless of internal build or execution details.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In a controlled warm-cache verification with unchanged dependency
  manifests, a source-only rebuild reuses dependency-installation work for 100%
  of the restructured application and agent images.
- **SC-002**: In a controlled dependency-manifest or lockfile-change
  verification, 0 stale dependency-installation layers are reused for the
  affected image.
- **SC-003**: 100% of locally built workload images in the hosted end-to-end
  workflow are configured for build-cache import/export.
- **SC-004**: 100% of image-specific cache scopes or keys are distinguishable
  in workflow or build configuration inspection.
- **SC-005**: In a warm-cache hosted run where cache entries are available,
  image-build evidence shows reuse of eligible unchanged layers while changed
  inputs still rebuild.
- **SC-006**: 100% of completed end-to-end workflow runs expose image-build
  timing or cache-effectiveness evidence in the run summary and as parseable
  machine-readable artifacts.
- **SC-007**: 0 validation runs fail solely because a wall-clock latency target
  was exceeded.
- **SC-008**: 0 pull requests are validated by cached test outcomes or reduced
  end-to-end coverage as a result of this slice.
- **SC-009**: The implementation publishes 0 mutable reusable workload images
  to GHCR or another registry.
- **SC-010**: The first pull request for this slice demonstrates the cache
  wiring in its own end-to-end run while preserving the existing `e2e` required
  gate and all other required gates.

## Assumptions

- ADR-135 is the governing decision for this slice; this feature implements only
  the second approved phase and does not depend on later Playwright phases.
- GitHub Actions hosted cache availability, eviction, and latency vary, so cache
  effectiveness is measured rather than guaranteed.
- Cache absence is never a correctness shortcut: a cold build remains a valid
  complete build.
- Existing Playwright mock and runner image definitions already copy manifests
  before sources, so the manifest-first restructuring requirement applies
  specifically to the root application and agent images even though hosted cache
  wiring covers every locally built workload image.
- Workflow timing instrumentation can use repository-local scripts or shell
  steps without adding an external observability service.
- This CI-infrastructure feature has no browser-visible product surface, so new
  Playwright product-flow coverage is not applicable; validation instead uses
  automated structure checks, controlled image-build evidence, and the pull
  request's own CI run.
- No application source under `packages/**` is expected to change.
