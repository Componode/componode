# Research: Quick Wins and a Green Main

**Date**: 2027-01-01
**Spec**: [spec.md](spec.md)

This file resolves the implementation choices needed by the plan. It uses the
already ratified product research in
`researches/ci-path-aware-and-speed_research.md` as the baseline and records
only additional repository/codebase verification performed for this feature.

## Baseline facts accepted from the CI research

- PR CI median wall-clock time was 19.2 minutes; p90 was 23.7 minutes.
- One CI run consumed about 64 runner-minutes.
- Actions cache usage was 12.4 GB active against the 10 GB limit.
- 6 of 39 completed CI push runs on `main` since 2026-12-02 failed (15%).
- The slowest successful relevant job took 613 seconds, making a 15-minute
  timeout a safe hang guard rather than a latency target.
- Research quick wins in scope here are S2-S6 and S8-S10 plus Dependabot
  grouping/rebase behavior and daily audit. S1 (template database) and
  change-based validation belong to later specs. S7 was already absorbed into
  the spec-110 release rewrite; current `release-publish.yml` has no unused
  host `pnpm install`/`pnpm build` sequence.

## Decision 1: cache writes are conditional, not moved to a separate workflow

**Decision**: Keep image building in the existing e2e jobs. Every lane reads
the shared `type=gha` cache. Only `e2e-desktop` matrix index 1 writes cache
entries, and only for `push` events whose ref is exactly `refs/heads/main`.

**Evidence**: A local Buildx Bake probe showed that an empty `cache-to`
override is omitted from the resolved target rather than producing an error,
while a non-empty value appears as a cache exporter. Therefore a workflow
expression can emit either the full `type=gha,...` value or an empty string
without generating a second Bake file.

**Rationale**: This is the smallest topology change that stops concurrent PR
lanes from competing for cache writes. It preserves the current build-before-test
contract and does not introduce cross-job artifact/image promotion.

**Alternatives considered**:

- Generated cache override file: workable but more moving parts than needed.
- Shared build job and image artifacts: explicitly deferred until post-change
  evidence shows image builds remain dominant.
- GHCR pre-publication: deferred by ADR-135 because permissions/lifecycle
  design is larger than a quick win.

## Decision 2: one shared mocks image with one canonical Compose build carrier

**Decision**: All eight mock services use `componode-pw/mocks:local`.
`mock-github` remains the single canonical Compose service that declares the
common `Dockerfile.mocks` build; the other seven mock services keep their
runtime-specific command/environment/network configuration but no independent
`build` section.

**Evidence**: `playwright/compose.test.yml` currently builds all eight mock
services from the same context and `Dockerfile.mocks`. Their differences are
runtime-only: command, user, ports, TLS env vars, aliases, volumes,
dependencies, and healthchecks. `playwright/Dockerfile.mocks` copies the
shared `mocks` and `fixtures` trees and does not bake in a service-specific
server selection.

**Rationale**: This reduces reusable image/cache identities from eleven to
four (`app`, `agent`, `mocks`, `runner`) without changing service behavior.
Keeping `mock-github` as the build carrier avoids adding a synthetic
build-only Compose service that could confuse runtime orchestration.

**Alternatives considered**:

- Build all eight targets with the same tag: rejected because concurrent tag
  export behavior is unnecessary and less clear.
- Add a build-only profile service: rejected as more complex and easier to
  accidentally start or include in prebuilt-image enumeration.
- Parameterize one container into multiple roles at runtime: rejected because
  service identity/ports/aliases are intentionally explicit in Compose.

## Decision 3: deterministic file-level shard assignment

**Decision**: Replace built-in contiguous `--shard` assignment for desktop
Chromium with a repository script that scans all `playwright/tests/**/*.spec.ts`
files and assigns each file exactly once. Initial weights use line count in a
greedy least-loaded assignment.

**Evidence**: Current built-in assignment groups contiguous parts of the
alphabetical test tree: shard 1 is dominated by early importer tests, shard 2
by later importer/infra tests, and shard 3 by journeys/monitoring/security.
The research measured shard 3 as usually 60-120 seconds slower. ADR-135 allowed
curated assignment after that imbalance was measured.

**Rationale**: A file-level mechanism is simple and preserves every test file
exactly once. Line count is an objective proxy that automatically adapts when
files are added or grow, unlike a hand-maintained assignment list. It is not
treated as a duration measurement; post-change lane timing remains evidence to
evaluate.

**Alternatives considered**:

- Keep built-in `--shard`: rejected because its contiguous distribution is the
  measured problem.
- Static hand-written file allocation: rejected because every new spec file
  becomes a manual balancing chore and omissions are likely.
- Duration-aware assignment: attractive later, but trustworthy per-test
  duration data is not currently collected. The mechanism is designed so a
  future weights file can replace line counts without changing workflow shape.
- More shards: rejected as a quick win because fixed stack/image costs are
  duplicated per shard and runner slots are scarce.

## Decision 4: audit gating is narrow and fail-closed

**Decision**: `pnpm audit --prod --audit-level=high` runs on pushes, on pull
requests that change dependency metadata, and in a new daily schedule. It is
skipped only for ordinary pull requests where the diff is known and contains
no dependency metadata.

Dependency metadata means at least:

- any `package.json`
- `pnpm-lock.yaml`
- `pnpm-workspace.yaml`
- `.npmrc` or pnpm-related config files

The detector uses `git diff --no-renames --name-only` so deletions and renames
still appear. Diff failure or ambiguity emits `true` (audit required).

**Rationale**: This removes the specific false failure mode measured in the
research — a new unrelated advisory failing a non-dependency PR — while daily
trunk audit preserves advisory visibility. It is not general change-aware test
selection and does not weaken dependency-review or high-severity audit policy.

**Alternatives considered**:

- Always audit every PR: rejected because it preserves the false-failure mode.
- Run audit but never fail PRs: rejected because it weakens supply-chain
  enforcement for actual dependency changes.
- Move audit entirely out of PR CI: rejected because dependency-changing PRs
  should fail before merge when they introduce a high-severity advisory.

## Decision 5: daily audit does not install dependencies

**Decision**: The daily workflow checks out the repository, sets up pnpm/Node,
and runs `pnpm audit --prod --audit-level=high` directly.

**Evidence**: A temporary clean-tree probe containing the workspace manifests
and lockfile but no installed `node_modules` completed the command
successfully. It reported the current moderate/low advisory count while
exiting zero under the high-severity threshold, proving the command can read
the lockfile without the install step.

**Rationale**: Installation is unnecessary cost for a daily audit signal. The
workflow remains small and isolated from required PR validation.

## Decision 6: docs triggers are conservative input paths

**Decision**: The docs workflow's main-branch `push` trigger is limited to
paths that can affect the published output or docs build behavior:

- `docs/**`
- `docs-site/**`
- `CONTEXT.md`
- `package.json`
- `pnpm-lock.yaml`
- `.nvmrc`
- `scripts/ci/patch-legacy-docs-build-identity.mjs`
- `scripts/ci/validate-docs-build-identity.mjs`
- `.github/workflows/docs.yml`

**Evidence**: The site source is `docs/` (`srcDir: "../docs"`),
`docs/vocabulary.md` includes `CONTEXT.md`, and docs build identity/version
come from `package.json` and the docs-build helper scripts. VitePress and
related dependency changes arrive through root `package.json`/`pnpm-lock.yaml`.

**Rationale**: The filter stops code-only merges from rebuilding documentation
but remains conservative about output-affecting inputs. Tag-driven publication
stays intact; the research notes that tag pushes are not usefully suppressed by
branch path filtering and release publication needs them.

**Alternatives considered**:

- Filter only `docs/**`: rejected because `CONTEXT.md`, VitePress config, and
  docs dependency updates can affect output.
- No filter: rejected because it preserves known waste.
- Include all scripts or all `.github/**`: rejected as broader than the docs
  output contract.

## Decision 7: skip-deploy means skip discarded output work

**Decision**: Once `skip_deploy=true` is known, docs installation, docs
builds, identity validation, combined artifact composition, artifact upload,
and deployment are skipped. Production-tag resolution, source checkout, build
identity resolution, and skip detection still run because they are the
evidence for the decision.

**Rationale**: This implements S8 exactly. The job remains green and explicit
about why no deployment occurred, but does not spend minutes compiling output
that must be discarded.

## Decision 8: recurring failures separate existing fixes from monitoring

**Decision**: `failure-dispositions.md` records six categories. Two are
already fixed on current `main`, one is fixed here, and three intermittent
categories are re-checked and either fixed or explicitly monitored.

**Evidence gathered during planning**:

- #398 (`85e20902`) replaced fixed session expiry dates in
  `packages/backend/test/integration/sessions.test.ts` with `Date.now()`-anchored
  future expiries. This is the fixed-expiry failure cause.
- #391 (`1b8590f4`) fixed the settings-cache invalidation race with local-map
  publication plus a generation guard, and amplified the concurrent toggle
  regression test. This matches the `driver has already been destroyed`/500
  CI failure mechanism documented in that commit.
- `packages/backend/test/helpers/testcontainers.ts` still constructs
  `new PostgreSqlContainer("postgres:16.11-alpine")`; the missing-image
  failure remains worth preventing through explicit pre-pull.
- TLS import and two Playwright intermittent categories have no obvious fixed
  forward commit in the inspected history. They require re-check evidence or
  monitored dispositions rather than speculative changes.

**Rationale**: The spec requires honest disposition, not duplicate fixes.
Existing merged fixes count when their cause/evidence maps directly to the
researched failure.

## Decision 9: validation is structural plus behavioral, not live-cache proof

**Decision**: Local validation consists of dependency-free Node tests,
structural YAML/source validators, Compose/Bake resolution checks, and the
normal PR CI run. Actual cache eviction/write behavior on `main` is recorded
as post-merge observation, not claimed as locally proven.

**Rationale**: GitHub Actions cache behavior cannot be faithfully reproduced
locally. The correct evidence boundary is to prove workflow topology locally
and then measure the real behavior in CI.

## Open evidence for implementation/PR

- Whether the shared mocks image materially reduces Buildx Bake duration in
  the PR run.
- Whether cache read-only PR behavior improves cache hit stability; likely
  requires post-merge `main` writer observations.
- Whether line-count-weighted file assignment reduces desktop shard imbalance.
- Whether the zero-timeout teardown saves the roughly 21 seconds estimated in
  research.
- Whether any intermittent TLS/Playwright failure reproduces during targeted
  validation.

Every unavailable measurement must be labeled unmeasured in the PR rather than
estimated as fact.
