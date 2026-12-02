# Data Model: CI Speed Check Fan-Out

**Feature**: `086-ci-speed-fanout`
**Date**: 2026-12-03

This feature changes repository automation, not catalog domain storage. Its
“entities” are workflow contracts and small checked-in/artifact JSON documents.
No database migration or application data model is introduced.

## Entities

### CI workflow run

Represents one execution of the GitHub Actions `CI` workflow.

**Fields used by this feature**:

- `workflow`: workflow display name (`CI`)
- `run_id`: numeric GitHub Actions run identifier
- `run_attempt`: attempt number for reruns
- `event_name`: `pull_request`, `push`, or another future trigger event
- `ref`: triggering Git ref
- `sha`: triggering commit SHA

**Invariants**:

- Pull-request runs for the same pull request share one concurrency group.
- Push runs use unique run-id groups and are never cancelled by this workflow's
  concurrency control.
- The workflow continues to trigger for pull requests and pushes involving
  `main` and `release/**`.

### Fan-out job

One parallel unit of validation feeding the aggregate gate.

**Kinds**:

- `static-build-docs` — audit, lint, typecheck, build, generated-docs checks,
  docs build, and CI topology validation
- `unit-tests` — monorepo unit tests
- `backend-integration` — dynamic matrix lanes for backend integration tests

**Invariants**:

- Every fan-out job is present in `check.needs`.
- Every fan-out job emits timing evidence when it completes normally or fails.
- No fan-out job is optional for the aggregate result.

### Backend integration shard lane

One matrix lane of backend integration validation.

**Fields**:

- `index`: 1-based shard index passed to Vitest
- `count`: total shard count passed to Vitest
- `lane`: stable timing/artifact label (`backend-integration-shard-<index>`)

**Validation rules**:

- `count` is read only from `.github/ci/backend-integration-shards.json`.
- Initial `count` is `6`.
- `index` is an integer in `1..count`.
- All lanes use the same `count`.
- `vitest list --filesOnly` output across all lanes partitions the backend
  integration Vitest inventory exactly once; together with the unit inventory
  and the contract/opt-in-performance residual inventory, it covers every
  `packages/backend/test/**/*.test.ts` file exactly once.
- `fileParallelism` remains disabled inside each lane.

### Aggregate check gate

The final required job whose id and check context remain exactly `check`.

**Inputs**:

- `needs.ci-config.result`
- `needs.static-build-docs.result`
- `needs.unit-tests.result`
- `needs.backend-integration.result`

**State rule**:

| Input state | Aggregate behavior |
|-------------|--------------------|
| all `success` | exit zero; `check` may succeed |
| any `failure` | exit nonzero; `check` fails |
| any `cancelled` / `timed_out` / `action_required` | exit nonzero or the run is itself non-successful; never success |
| any `skipped` | exit nonzero; skipped dependencies never imply success |

### Timing artifact

Machine-readable JSON emitted once per completed fan-out lane or aggregate
evaluation.

**Required fields**:

- `schema_version`: integer, initially `1`
- `workflow`: workflow name
- `run_id`: string form of the numeric run id
- `run_attempt`: string form of the attempt number
- `event_name`: triggering event
- `ref`: triggering ref
- `sha`: triggering commit SHA
- `job`: GitHub job id
- `lane`: stable fan-out lane label
- `outcome`: current job outcome (`success`, `failure`, or `cancelled` when
  observable)
- `started_at`: UTC ISO timestamp
- `ended_at`: UTC ISO timestamp
- `duration_ms`: integer elapsed milliseconds
- `duration_seconds`: numeric elapsed seconds

**Validation rules**:

- JSON must parse as one object.
- `ended_at` must be greater than or equal to `started_at`.
- Artifact filenames use `ci-timing/<lane>.json` and are unique per lane in a
  workflow run.
- Artifact content is evidence only; no correctness gate reads duration as a
  pass/fail threshold.

## State transitions

### Pull-request run supersession

```text
PR run A in progress
  └─ same PR receives newer run B
       └─ A may transition to cancelled
            └─ B remains the active evidence candidate
```

### Protected-branch push evidence

```text
push run A in progress
  └─ newer push run B starts in its own unique group
       ├─ A is not cancelled by concurrency control
       └─ B is not cancelled by concurrency control
```

### Aggregate evaluation

```text
fan-out jobs finish
  └─ check starts even when a dependency failed or was skipped
       ├─ every result success → check succeeds
       └─ any non-success result → check fails
```
