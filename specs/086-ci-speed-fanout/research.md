# Research: CI Speed Check Fan-Out

**Date**: 2026-12-03
**Feature**: `086-ci-speed-fanout`
**Primary inputs**: ADR-135 (`docs/adr-135-ci-speed`, commit `3b22833`),
ADR-134, the 2026-12-02 reassessment in
`researches/ci-speed-engineering_research.md`, the current
`.github/workflows/ci.yml`, Vitest 5.1.2 CLI behavior, and GitHub Actions
documentation.

There are no unresolved `NEEDS CLARIFICATION` items. ADR-135 already settles
the design tree for this slice; the choices below are implementation mechanics
inside that ratified boundary.

## Decision log

### Decision: Keep `check` as a real aggregate job, not a branch-protection rename

**Chosen**: replace the monolithic `check` job with fan-out jobs plus a final
job whose id remains exactly `check`. The aggregate uses `if: always()` and a
small evaluation script that requires every needed job result to be `success`.
`failure`, `cancelled`, `timed_out`, `action_required`, and `skipped` all make
the aggregate exit nonzero.

**Rationale**: Branch protection and release preparation already look for the
`check` context. A real aggregate job preserves that contract while making the
fail-closed behavior explicit and testable. Merely renaming another job or
relying on GitHub's implicit dependency skipping would not prove that skipped
work cannot produce a green gate.

**Ratified in**: ADR-135 decisions 2 and 3.

**Alternatives considered**: keep the monolithic job (rejected because it
preserves the 23–30 minute critical path); use `if: success()` in the aggregate
(rejected because the job would be skipped rather than fail when a dependency
fails); use a branch-ruleset list of shard-specific checks (rejected because it
makes topology part of repository settings and conflicts with ADR-135).

### Decision: Generate the backend shard matrix from one checked-in count

**Chosen**: store the initial count in `.github/ci/backend-integration-shards.json`
as `{ "backendIntegrationShardCount": 6 }`. A tiny `ci-config` job reads it
through `scripts/ci/backend-integration-matrix.mjs` and emits a dynamic matrix
whose entries contain both `index` and `count`. The backend integration job
uses `matrix: ${{ fromJSON(needs.ci-config.outputs.backend-integration-matrix) }}`
and invokes Vitest with `--shard=<index>/<count>`.

**Rationale**: GitHub Actions supports defining matrices from a previous job's
JSON output. This keeps the tunable count in one checked-in source of truth
while guaranteeing that lane indexes and the denominator passed to Vitest
cannot drift. It also makes future tuning from 6 toward 8 a one-file change
plus measurement review.

**Evidence**: GitHub's matrix documentation shows using a job output with
`fromJSON` to define matrices, and `strategy.fail-fast` controls whether one
matrix failure cancels siblings. Vitest 5.1.2 exposes
`--shard <index>/<count>`.

**Ratified in**: ADR-135 decision 3.

**Alternatives considered**: hard-code `[1,2,3,4,5,6]` in the matrix (rejected
because the count appears in more than one place and can drift from the shard
denominator); use a repository variable (rejected because tuning would live in
GitHub settings rather than reviewable source); curated duration-aware lanes
(explicitly deferred by ADR-135).

### Decision: Run unit tests once as a separate monorepo workload

**Chosen**: one `unit-tests` job runs the root `pnpm test:unit` workload. The
backend integration matrix runs only
`packages/backend/vitest.integration.config.ts` tests. The backend package
already separates `test/unit/**/*.test.ts` and `test/integration/**/*.test.ts`;
other workspace packages already expose `test:unit` scripts.

**Rationale**: This preserves the existing unit-test coverage while removing
fast unit tests from the integration critical path. It uses existing test
configuration instead of inventing a second classification mechanism.

**Ratified in**: ADR-135 decisions 1 and 3.

**Alternatives considered**: run all tests inside each integration shard
(rejected as duplicated unit coverage); split non-backend unit tests into
additional matrices (deferred because backend integration dominates the wall
clock and this slice is intentionally small).

### Decision: Preserve full evidence in every shard lane with `fail-fast: false`

**Chosen**: the backend integration matrix uses `fail-fast: false` so one
failing shard does not cancel sibling shards. Every lane remains a required
input to `check`.

**Rationale**: Sibling results are useful failure evidence, and cancelling
them would make shard output incomplete. This does not weaken merge behavior:
the aggregate fails if any lane fails.

**Alternatives considered**: default `fail-fast` behavior (rejected because it
sacrifices diagnostic completeness and makes timing evidence less comparable).

### Decision: Time each fan-out lane locally and upload one small JSON artifact per lane

**Chosen**: each fan-out job and the aggregate job records a UTC start timestamp
as its first step, writes one JSON document through
`scripts/ci/write-ci-timing.mjs`, appends a Markdown row to
`$GITHUB_STEP_SUMMARY`, and uploads `ci-timing/<lane>.json` with the existing
SHA-pinned `actions/upload-artifact` action. JSON fields include workflow name,
run id/attempt, event, ref, SHA, job id, lane, outcome, started/ended ISO
timestamps, and elapsed milliseconds/seconds.

**Rationale**: GitHub Step Summary is the native human-readable surface, and
artifacts are the native machine-readable surface. Per-lane self-reporting
avoids giving the aggregate job extra API permissions or depending on eventual
consistency of the GitHub Jobs API. Timing is report-only and never feeds a
correctness threshold.

**Ratified in**: ADR-135 decisions 8 and 9.

**Alternatives considered**: scrape logs after the fact (fragile and not
machine-readable); query the Jobs API in the aggregate (requires additional
permissions and still needs per-lane correlation); external observability
(explicitly out of phase 1); hard wall-clock gates (explicitly rejected).

### Decision: Concurrency is PR-scoped cancellation with unique push groups

**Chosen**: workflow-level concurrency uses a pull-request-number group for
`pull_request` events and a unique run-id group for all other events:

```yaml
concurrency:
  group: ${{ github.workflow }}-${{ github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number) || format('run-{0}', github.run_id) }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
```

**Rationale**: GitHub documents conditional `cancel-in-progress` expressions
and the run-id fallback pattern for properties that are not defined for every
event. Pull-request runs for the same PR share a group and may cancel their
superseded predecessor. Push runs each receive a unique group and also evaluate
`cancel-in-progress` to false, so pushes to `main` and `release/**` can neither
be cancelled nor serialized behind earlier push evidence by this control.

**Ratified in**: ADR-135 decision 10.

**Alternatives considered**: `group: ${{ github.workflow }}-${{ github.ref }}`
for all events (rejected because push runs on `main` would share a group and
could queue behind one another even with cancellation disabled);
`github.head_ref` alone (rejected because same-named branches in different
forks can collide); unconditional cancellation (explicitly forbidden for trunk
evidence).

### Decision: Static validation is part of the implementation

**Chosen**: add `scripts/ci/validate-ci-speed-config.mjs` and run it in the
static validation job after dependency installation. It parses `ci.yml`, checks
the aggregate/fan-out/concurrency/timing contract, verifies the shard config
and generated matrix agree, and uses `vitest list --filesOnly` for every shard
to prove that the integration inventory is partitioned exactly once.

**Rationale**: Infrastructure changes otherwise lack a fast test-first oracle.
Vitest's list mode can statically enumerate matching files without starting
testcontainers, so exact-once coverage can be validated quickly without running
the suite locally.

**Alternatives considered**: grep-only validation (too brittle for nested YAML);
running the full integration suite locally before every workflow change (too
slow and duplicates CI); actionlint as a new dependency or downloaded tool
(unnecessary supply-chain surface for this slice).

## Verified implementation facts — 2026-12-03

- Current `.github/workflows/ci.yml` has one monolithic `check` job that runs
  audit, lint, typecheck, `pnpm test`, build, generated-docs checks, and docs
  build serially.
- `packages/backend/test/integration` contains 114 test files;
  `packages/backend/test/unit` contains 27 test files. Two fast OpenAPI
  contract files live under `test/contract`, and one DB-backed opt-in
  performance file lives under `test/perf`; the former monolithic default
  backend Vitest config included all 144 files.
- `packages/backend/vitest.integration.config.ts` remains scoped to
  `test/integration/**/*.test.ts` and keeps file parallelism disabled inside a
  lane because each integration file creates testcontainers Postgres resources.
- `packages/backend/vitest.unit.config.ts` remains scoped to
  `test/unit/**/*.test.ts`; other workspace packages expose `test:unit`. To
  preserve the former monolithic backend coverage without changing those test
  selection configs, CI runs the residual `test/contract` and `test/perf` files
  once through the pre-existing default backend Vitest config.
- Local `vitest list --filesOnly` verification for shards 1–6 of 6 produced
  19 files per shard, 114 total integration files, 114 unique files, and exact
  agreement with the integration inventory. The 27 unit files plus three
  residual contract/performance files account for the remaining backend files,
  so the validation lanes cover all 144 backend test files exactly once. This
  validates the built-in assignment boundary without executing containers.
- `pnpm --filter @componode/backend exec ...` executes in
  `packages/backend`, so CI can invoke Vitest directly against the backend
  integration config while passing the matrix-derived shard arguments.
- The existing workflows pin external actions by full SHA. The new artifact
  upload must use the already-used `actions/upload-artifact` SHA
  `cf430e030ddbb5b0abf93d22962f4752f3646cd9` (`v7.0.2`).

## Out-of-scope confirmations

- No Dockerfile, Compose image-build, Docker layer-cache, or GHCR publication
  change is part of this slice.
- No Playwright config, browser project, e2e sharding, mock stack, or e2e job
  topology change is part of this slice.
- No `--changed`, `--related`, `--sinceLastRun`, smoke subset, or test-result
  cache is introduced.
- No auto-merge, merge queue, umbrella branch, or `develop` branch is added.
