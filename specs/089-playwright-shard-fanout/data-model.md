# Data Model: CI Speed Playwright Shard Fan-Out

**Feature**: `089-playwright-shard-fanout`
**Date**: 2026-12-03

This feature does not add application storage or database entities. Its model
describes browser-validation topology objects and the invariants that static
and behavioral validation must enforce.

## Entities

### Desktop shard count

The centralized tunable number of desktop browser shards.

**Fields**:

- `count`: positive integer; initially `3`
- `source`: `.github/ci/playwright-desktop-shards.json`
- `consumer`: `scripts/ci/playwright-desktop-matrix.mjs` and the `ci-config`
  workflow output

**Validation rules**:

- Exactly one source of truth exists.
- All desktop matrix legs derive `count` from the same generated matrix.
- The initial implementation uses `3`.
- Changing the count is a reviewed repository change, not a per-lane workflow
  edit.

### Desktop shard lane

One parallel browser-validation lane carrying a disjoint portion of the
`chromium-desktop` suite.

**Fields**:

- `index`: 1-based shard index
- `count`: total shard count
- `project`: exactly `chromium-desktop`
- `composeProject`: workload-prefixed lane identity such as
  `componode-pw-desktop-1`
- `laneIndex`: numeric input used for deterministic host-port offsets
- `outcome`: success, failure, cancelled, or skipped

**Validation rules**:

- `index` is between 1 and `count` inclusive.
- The Playwright command includes built-in `--shard=index/count`.
- The Playwright command includes `--project=chromium-desktop` so smoke
  projects are not distributed through desktop shards.
- No lane uses impact-selection or test-result-cache flags.
- Every lane starts an isolated workload stack and runs tests serially inside
  that stack.

### Browser-smoke lane

The separate cross-browser smoke-validation lane.

**Fields**:

- `projects`: exactly `firefox-smoke` and `webkit-smoke`
- `selection`: existing project-level `@smoke` grep configuration
- `composeProject`: workload-prefixed smoke identity, initially
  `componode-pw-smoke`
- `laneIndex`: deterministic nonzero input distinct from initial desktop lane
  indexes
- `outcome`: success, failure, cancelled, or skipped

**Validation rules**:

- Smoke coverage is not part of the desktop shard matrix.
- Smoke project filters are explicit in the lane command.
- Smoke selection semantics remain tag-based through Playwright project
  configuration; this feature neither adds nor removes smoke-tagged tests.
- The lane starts an isolated workload stack when executing browser tests.

### Workload stack

The isolated Compose environment used by one browser lane.

**Fields**:

- `projectName`: Compose project identity
- `networks`: lane-scoped Compose networks
- `volumes`: lane-scoped PostgreSQL/agent volumes
- `hostPorts`: lane-specific loopback-published port assignments
- `images`: ten locally built workload images plus external base services
- `state`: seeded mutable catalog and mock-control-plane state

**Validation rules**:

- Project name is either the default `componode-pw` or a safe lowercase
  workload-prefixed lane name beginning `componode-pw-`.
- Project name is never the normal `componode` stack or an unscoped arbitrary
  value.
- Parallel lane projects are distinct.
- Lane host-port assignments are distinct when lanes share a host; the CI
  design derives them from lane index while preserving explicit local port
  overrides.
- Compose teardown targets only the active workload project.

### Full-suite shard inventory

The flattened list of desktop tests executed across all desktop shards.

**Invariants**:

- Every `chromium-desktop` test appears exactly once across the complete
  shard set.
- Zero desktop tests are deliberately skipped, duplicated, cached away, or
  replaced by smoke coverage.
- Because `fullyParallel` remains false, Playwright may shard by file rather
  than individual test; imbalance is measurement data, not a correctness
  failure.
- Smoke projects do not appear in desktop shard inventory.

### Browser project selection

The mapping from lane purpose to Playwright project filters.

**Allowed mapping**:

| Lane | Project filters | Selection authority |
|------|-----------------|---------------------|
| Desktop shard | `chromium-desktop` | Full suite, divided by built-in shard assignment |
| Browser smoke | `firefox-smoke`, `webkit-smoke` | Existing `@smoke` grep on each project |

**Validation rules**:

- No `chromium-narrow` or replacement broad narrow project exists.
- No additional browser project is added by this feature.
- `workers: 1`, `fullyParallel: false`, and `retries: 1` remain unchanged.

### Timing artifact

Machine-readable timing evidence for a lane or aggregate evaluation.

**Fields** (inherited from `scripts/ci/write-ci-timing.mjs`):

- `schema_version`
- `workflow`, `run_id`, `run_attempt`, `event_name`, `ref`, `sha`
- `job`
- `lane`
- `outcome`
- `started_at`, `ended_at`
- `duration_ms`, `duration_seconds`

**Validation rules**:

- Browser fan-out lanes upload distinct artifacts for image-build and total
  lane timing.
- Aggregate `e2e` uploads aggregate timing.
- Artifact upload is required when the lane was not cancelled.
- Timing never supplies a hard wall-clock correctness threshold.

### Stable aggregate e2e gate

The GitHub Actions job/check context representing complete end-to-end
validation.

**Fields**:

- `jobId`: exactly `e2e`
- `needs`: `ci-config`, `e2e-desktop`, and `e2e-browser-smoke`
- `evaluation`: fail-closed dependency-result check
- `outcome`: the only end-to-end context branch protection must consume

**Validation rules**:

- Aggregate runs with `if: always()` after its dependencies.
- Aggregate is non-successful when any required dependency result is not
  `success`, including failure, cancellation, or unexpected skip.
- Aggregate does not itself execute the browser suite.
- Shard-specific job names remain internal topology and are not branch-rule
  replacements for `e2e`.

## State transitions

### Browser execution topology

```text
before: one serial e2e execution job
  ├─ chromium-desktop full suite in one workload
  └─ firefox/webkit smoke in the same workload execution
after: fan-out lanes behind aggregate e2e
  ├─ e2e-desktop shard 1 → isolated workload → serial tests
  ├─ e2e-desktop shard 2 → isolated workload → serial tests
  ├─ e2e-desktop shard 3 → isolated workload → serial tests
  └─ e2e-browser-smoke → isolated workload → serial smoke projects
       └─ aggregate e2e evaluates all required outcomes fail-closed
```

### Workload lane lifecycle

```text
lane starts
  → resolve lane project identity and port inputs
  → build/load cached workload images
  → preflight active lane project/ports
  → create lane-scoped Compose network/volumes/containers
  → reset/seed/enroll within that lane only
  → run selected Playwright project/shard serially
  → upload evidence when not cancelled
  → tear down only the active lane project
```

### Aggregate gate evaluation

```text
required lanes finish, fail, cancel, or skip
  → aggregate e2e runs with always()
  → every required dependency result must equal success
  → any non-success keeps e2e non-successful
```

## Non-entities / explicit exclusions

- No database schema or migration.
- No runtime application state.
- No wall-clock budget or hard latency threshold object.
- No curated shard-assignment table.
- No test-result cache key or impact-selection rule.
- No per-test namespace or data-isolation generation scheme.
- No `develop`, umbrella integration branch, merge queue, or auto-merge state.
