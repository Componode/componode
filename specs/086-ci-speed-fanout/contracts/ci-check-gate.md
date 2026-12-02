# Contract: CI Check Gate and Timing Evidence

**Feature**: `086-ci-speed-fanout`
**Date**: 2026-12-03

This contract is the externally visible repository-automation interface for
spec 086. It is not an application API and does not change `docs/openapi.yaml`.

## Required check context

Consumers: GitHub branch rulesets, release preparation, maintainers, agents.

- The aggregate correctness context is exactly `check`.
- Shard-specific or fan-out job names are internal topology and MUST NOT be
  added to branch rulesets as replacements for `check`.
- The `e2e`, dependency-review, and CodeQL gate contracts are unchanged.

## Workflow topology contract

`CI` contains these jobs:

| Job id | Role | Required by `check` |
|--------|------|---------------------|
| `ci-config` | Reads checked-in shard config and emits the dynamic matrix | yes |
| `static-build-docs` | Audit, lint, typecheck, build, docs, CI topology validation | yes |
| `unit-tests` | Workspace unit tests plus non-integration residual backend contract/opt-in files | yes |
| `backend-integration` | Backend integration matrix lanes | yes |
| `check` | Fail-closed aggregate required gate | — |

`backend-integration` uses `strategy.fail-fast: false` and a matrix generated
from `ci-config`. Each matrix entry supplies `index` and `count`; the test
command passes both to Vitest as `--shard=<index>/<count>`.

## Shard configuration contract

File: `.github/ci/backend-integration-shards.json`

```json
{
  "backendIntegrationShardCount": 6
}
```

- `backendIntegrationShardCount` is the single tunable shard count.
- The initial value is `6`.
- Valid future values within the ADR-135 first tuning boundary are integers
  from `6` through `8`; lower values weaken parallelism and values above `8`
  require new measurement/design review.
- Every generated lane uses the same count as its Vitest denominator.

## Aggregate evaluation contract

The `check` job runs with `if: always()` and evaluates all entries in
`needs.*.result` for its required dependencies.

- `success` is the only acceptable dependency result.
- `failure`, `cancelled`, `timed_out`, `action_required`, `skipped`, and any
  unexpected/missing value are non-successful aggregate outcomes.
- The aggregate does not inspect wall-clock duration as a pass/fail signal.

## Concurrency contract

```yaml
concurrency:
  group: <workflow>-pr-<number>       # pull_request events
  # or
  group: <workflow>-run-<run-id>      # non-pull-request events
  cancel-in-progress: <true only for pull_request>
```

- Superseded runs for the same pull request may cancel.
- Runs for different pull requests do not share a cancellation group.
- Push runs on `main` and `release/**` use unique run-id groups and evaluate
  `cancel-in-progress` as false, so this control neither cancels nor serializes
  authoritative branch-head evidence.

## Timing JSON contract

Each fan-out lane and aggregate evaluation writes one artifact file at
`ci-timing/<lane>.json` and uploads it in an artifact named
`ci-timing-<lane>`.

Schema version `1` fields:

```json
{
  "schema_version": 1,
  "workflow": "CI",
  "run_id": "1234567890",
  "run_attempt": "1",
  "event_name": "pull_request",
  "ref": "refs/pull/123/merge",
  "sha": "<commit-sha>",
  "job": "backend-integration",
  "lane": "backend-integration-shard-1",
  "outcome": "success",
  "started_at": "2026-12-03T00:00:00.000Z",
  "ended_at": "2026-12-03T00:05:00.000Z",
  "duration_ms": 300000,
  "duration_seconds": 300
}
```

Additional fields may be added in a future schema version, but consumers of
this slice need only the fields above. Timing evidence is report/review data;
it is never a hard correctness gate.

## Explicit non-contracts

The following are not part of this slice and must not be inferred from the new
topology:

- Docker layer-cache behavior or Dockerfile ordering
- Playwright shard-per-stack behavior or browser-project consolidation
- impact-based test selection or smoke-only pull requests
- test-result caching
- wall-clock budget enforcement
- auto-merge, merge queues, umbrella branches, or a `develop` branch
