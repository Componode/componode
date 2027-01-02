# Feature Specification: Import-Run Worker Drain for Race-Free Test Teardown

**Feature Branch**: `bugfix/114-import-run-drain`

**Created**: 2027-01-02

**Status**: Shipped

**Input**: User description: "Bugfix issue 410: flaky deadlock and teardown noise because import-run workers keep writing after terminal status"

**Origin issue**: https://github.com/Componode/componode/issues/410

## Context and Problem Statement

Backend integration tests flake with `error: deadlock detected` in
`truncateImportTables` (observed in CI on `backend-integration` shard 5/6,
`importers-other.test.ts`). Investigation (documented on issue #410) proved
the root cause with a tight-polling reproduction harness:

1. `worker()` in `packages/backend/src/services/import-run-service.ts` writes
   the terminal `COMPLETED` status and **then** runs four post-completion
   passes — observed-topology, edge-suggestion, BOM-match, importer-edge —
   inside the same queue task. Tests polling for a terminal status (e.g.
   `waitForRun`) race the worker even when perfectly written, because the
   worker keeps writing after the status flips.
2. Import runs are the **only fire-and-forget database writers through a
   single shared queue** in the process; every other suggestion-pass caller
   awaits synchronously in-request. (Two narrower fire-and-forget writers
   exist outside that queue — the agent-session sweep timer and hub-side
   remote frame processing — but neither is implicated in the issue-#410
   deadlock, and neither offers a passive queue seam to drain.) The
   module-level p-queue is the single quiesce point for local workers.
3. `TRUNCATE ... RESTART IDENTITY CASCADE` requires `ACCESS EXCLUSIVE` locks;
   a worker transaction touching the same tables in a different order creates
   a lock-ordering cycle. PostgreSQL kills one side — flaky by timing.
4. The same overlap escalates differently depending on timing: FK violations
   in post-completion passes (`parentId not present in table "components"` —
   reproduced in 4/4 harness iterations), deadlocks (the CI failure), or
   `driver has already been destroyed` noise when workers outlive database
   teardown at file end. The passes are failure-isolated, so this noise has
   been invisible; the `57P01` swallow in `test/helpers/testcontainers.ts`
   already masks a symptom rather than fixing the cause.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Truncation never races import workers (Priority: P1)

A backend integration test that starts an import run, waits for its terminal
status, and then truncates import tables in `beforeEach` must never deadlock,
never cause post-completion pass failures from truncated-away rows, and never
lose post-completion artifacts to truncation. Today every test
file using the `truncateImportTables` funnel carries this race with no way to avoid it.

**Why this priority**: This is the CI flake itself — green-main reliability
is a stated initiative goal, and the flake blocks unrelated PRs.

**Independent Test**: A focused integration test holds an import worker
inside the queue with a gate-parked mock importer, initiates truncation, and
proves the truncate cannot execute until the worker has fully finished —
the deterministic form of the terminal-edge race, which itself cannot
discriminate the broken world because `TRUNCATE` blocks on worker row locks
in both worlds (see `evidence.md`).

**Acceptance Scenarios**:

1. **Given** an import run whose worker is still executing post-completion
   passes after the terminal status write, **When** `truncateImportTables` is
   called, **Then** the truncate does not begin until the worker (including
   all post-completion passes) has fully finished.
2. **Given** a drained queue, **When** truncation completes, **Then** no
   subsequent write from that run's worker touches the database (there is no
   worker left).
3. **Given** no import run has ever started in the process, **When**
   `truncateImportTables` is called, **Then** it proceeds without meaningful
   delay (drain of an empty queue resolves immediately).
4. **Given** a cancelled import run, **When** `truncateImportTables` is
   called, **Then** the drain completes promptly because cancellation
   propagates through the existing AbortController path.

### User Story 2 - Database teardown never races import workers (Priority: P1)

When a test file ends, `TestDb.cleanup()` drops the clone database. Workers
still in flight at that point write into a dying database — producing
`driver has already been destroyed` errors, swallowed `57P01` noise, and
potentially unhandled rejections when a worker's own failure-path `updateRun`
throws against the dead database. Teardown must be race-free.

**Why this priority**: Same root cause, second funnel — fixing truncation
alone leaves the teardown symptom and its process-level masking in place.

**Independent Test**: Start an import run near the end of a test, do not wait
for it, and run cleanup; cleanup does not return until the worker has fully
finished, and no error noise is produced.

**Acceptance Scenarios**:

1. **Given** an in-flight import worker, **When** `TestDb.cleanup()` is
   called, **Then** cleanup does not drop/destroy the database until the
   worker has fully finished.
2. **Given** a process where no runs were started, **When** `cleanup()` is
   called, **Then** it behaves exactly as before with no meaningful added
   latency.

### User Story 3 - The drain seam is explicit and tested (Priority: P2)

The quiesce point must be a named, exported seam on the import-run service
(not ad-hoc p-queue access) with regression coverage proving its semantics:
after a run reaches terminal status **and** the drain resolves, all
post-completion artifacts (edge suggestions, BOM matches, importer-declared
edges as applicable) are fully materialized — because the drain genuinely
waits for the whole worker, not just the terminal write.

**Why this priority**: The seam is the contract the two funnels depend on;
without direct coverage a future refactor could weaken it silently (e.g.
switching to `onEmpty()`, which does not wait for running tasks).

**Independent Test**: Regression test asserts post-completion artifacts exist
immediately after drain resolution for a completed run — no polling, no
sleeps.

**Acceptance Scenarios**:

1. **Given** a completed import run whose passes generate artifacts, **When**
   the terminal status is observed and the drain resolves, **Then** those
   artifacts are already fully written.
2. **Given** the drain implementation, **When** a reviewer inspects it,
   **Then** it waits for in-flight tasks (p-queue `onIdle()` semantics), not
   merely for the queue to empty.

## Edge Cases

- **Queued-but-not-started runs**: drain must cover waiting queue entries,
  not just running workers — `onIdle()` semantics cover both.
- **Multiple concurrent runs** (`IMPORTER_MAX_CONCURRENCY`): drain waits for
  all of them, not just the most recent.
- **Runs dispatched to agents** (remote dispatcher path): these do not use
  the local queue, so the drain does not cover them. Note this is a genuine
  residual gap, not a non-issue: hub-side remote finalization writes
  post-terminal in-process (observed-topology/suggestion/BOM/declared-edge
  passes after the `COMPLETED` finalize in `remote-run-service.ts`), driven
  by the fire-and-forget per-session frame queue in
  `agent-session-service.ts`. A test that exercises remote runs end-to-end
  and then truncates or tears down carries the same race class. Covering it
  requires new machinery (no passive queue state exists to observe), which
  would violate FR-002 — it is filed as follow-up issue #414 rather than
  silently expanding this bugfix.
- **A run started *during* drain**: not possible from test code in the
  funnel interleavings this spec covers (no concurrent test code runs during
  `beforeEach`/cleanup); the drain is a point-in-time quiesce, not a pause.
  One accepted residual: cron-scheduled runs (`scheduler-service`) are
  application code, not test code — a cron firing after the drain resolves
  but before truncate/drop completes can enqueue a fresh worker and recreate
  the overlap. Accepted because pausing the scheduler violates FR-002 and
  exposure is minute-scale against millisecond-scale truncate windows.
- **Module resets** (`vi.resetModules()`): resetting while workers are in
  flight orphans the original service instance — its queue becomes
  unreachable and the drain finds a fresh empty one. The funnel contract
  therefore requires one discipline: never reset modules while import
  workers are in flight. No current suite does; closing the hole would
  require production-side registry machinery disproportionate to this
  bugfix.
- **Stuck/hung worker**: drain inherits the worker's lifetime; test hook
  timeouts bound the wait and surface the real hang instead of a flake.
- **Failure-path noise**: when a worker's own catch-path bookkeeping throws
  (e.g. database gone), the queue task rejects; draining before teardown
  prevents reaching that state rather than masking it.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `packages/backend/src/services/import-run-service.ts` MUST
  export a named drain function (e.g. `drainImportRunQueue`) that resolves
  when every queued and in-flight local import worker has fully finished,
  including post-completion passes. It MUST use p-queue `onIdle()` semantics
  (waits for running tasks), not `onEmpty()`.
- **FR-002**: The drain function MUST NOT change any production behavior: it
  is a passive wait on existing queue state — no pause, no cancellation, no
  new lifecycle, no shutdown hooks.
- **FR-003**: `truncateImportTables` in `packages/backend/test/helpers/api.ts`
  MUST await the drain before issuing `TRUNCATE`, so every funnel test file
  is fixed without per-file edits.
- **FR-004**: The shared `TestDb.cleanup()` path in
  `packages/backend/test/helpers/testcontainers.ts` MUST await the drain
  before dropping/destroying the database, covering both the template-clone
  and legacy fallback paths.
- **FR-005**: Regression coverage MUST prove drain semantics end-to-end:
  after terminal status + drain resolution, post-completion artifacts are
  fully materialized with no polling or sleeps.
- **FR-006**: Regression coverage MUST prove the truncation interleaving is
  race-free: truncation initiated while any part of a run's worker is still
  inside the queue must not execute its `TRUNCATE` until the worker has fully
  finished, and no post-completion write may land after the truncate. The
  canonical implementation is a gate-parked importer whose park is directly
  observed (a flag set inside the generator, not merely the RUNNING status),
  rather than the literal terminal-edge race, because the literal pattern
  cannot discriminate the broken world: `TRUNCATE` blocks on worker row locks
  either way, so a missing drain is only intermittently observable by timing
  (proven by mutation testing — see `evidence.md`). Determinism note: the
  fixed world is strictly deterministic (the parked worker holds the queue
  indefinitely, so a drained truncate can never resolve); the broken-world
  red signal is bounded by a generous wall-clock window (two seconds against
  tens-of-milliseconds empty-table truncation) — absolute timing-freedom is
  impossible for this contract shape without controlling truncate internals.
- **FR-007**: No production runtime behavior may change: importer execution,
  run bookkeeping, pass ordering, cancellation, metrics, and the remote
  dispatch path all remain exactly as they are. The only `src/` change is the
  additive drain export.
- **FR-008**: The fix MUST NOT reorder the terminal status write after the
  post-completion passes (that ordering is an ADR-ratified contract:
  ADR-113/132/133/136 describe passes as occurring after run completion).
- **FR-009**: The fix MUST NOT rely on deadlock retry, lock timeouts, or
  error masking as its mechanism; draining eliminates the race rather than
  absorbing its symptoms. The pre-existing `57P01` swallow may remain as
  belt-and-braces but MUST NOT be the fix.

### Key Constraints

- Test-first (constitution VI): red-first regression coverage before the fix.
- Only `packages/backend` is touched: one additive `src` export plus test
  helpers and tests.
- No new dependencies; p-queue `onIdle()` is already available (v10).

## Success Criteria *(mandatory)*

- **SC-001**: Truncation overlapping an in-flight worker produces zero
  deadlocks and zero post-completion pass failures where the unfixed code
  produced overlap symptoms in essentially every iteration — and the
  regression test demonstrating it is red when the drain wiring is removed
  (mutation-tested) under the bounded-window contract defined in FR-006 —
  strictly deterministic in the fixed world, wide-margin in the broken
  world, not merely probabilistic.
- **SC-002**: The full backend integration lane passes with the fix, with no
  new test timeouts or latency regressions beyond the time workers genuinely
  need to finish.
- **SC-003**: `TestDb.cleanup()` with an in-flight worker produces no
  `driver has already been destroyed` noise and no unhandled rejections.
- **SC-004**: No test file outside the two shared helpers requires
  modification; the fix is inherited through the existing funnels.

## Out of Scope

- Production graceful-shutdown draining on `app.close()` — production already
  tolerates interruption via `INTERRUPTED` recovery in
  `recovery-service.ts`; changing shutdown semantics is a separate product
  decision.
- Reordering post-completion passes before the terminal write.
- Any change to import logic, reconciliation, or pass behavior.
- PostgreSQL-level mitigations (lock timeouts, deadlock retries).

## Assumptions

- p-queue v10 `onIdle()` resolves when the queue is empty **and** all
  in-flight task promises have settled — verified against the installed
  type definitions during investigation.
- The repro harness evidence on issue #410 (4/4 overlap without drain, 0/4
  with drain) is accepted as the baseline proof of the mechanism.
