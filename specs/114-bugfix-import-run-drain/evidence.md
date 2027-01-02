# Evidence: Import-Run Worker Drain (spec 114 / issue #410)

## Root cause (investigation phase)

`worker()` in `packages/backend/src/services/import-run-service.ts` writes the
terminal run status and *then* executes the post-completion passes
(observed-topology, edge-suggestion, BOM-match, importer-edge) inside the same
p-queue task. Three consequences followed:

1. Polling tests that wait for `COMPLETED` race the worker even when written
   perfectly — the worker keeps writing after the status flip.
2. `truncateImportTables` (the shared `beforeEach` funnel for the
   integration suite) could fire `TRUNCATE ... ACCESS EXCLUSIVE` against a live
   worker. The lock-ordering lottery decides between a harmless wait, an FK
   violation inside a pass, or the `deadlock detected` victim seen in CI.
3. File teardown had the same shape: workers outlived connection teardown,
   surfacing as `driver has already been destroyed` unhandled rejections —
   already being swallowed by the `57P01` handler in `testcontainers.ts`, a
   symptom mask that is no longer load-bearing.

## Reproduction harness baseline (pre-fix, throwaway harness since deleted)

A tight-polling harness triggered a run and truncated the instant `COMPLETED`
became visible — exactly what `beforeEach` does:

- **Without drain: 4/4 iterations overlapped** — caught as FK violations in
  the importer edge pass (`component_depends_on_component` rows referencing
  already-truncated parents). The passes are failure-isolated, so this
  corruption-adjacent noise had been invisible; the CI deadlock is the same
  overlap losing the lock-ordering lottery.
- **With prototype drain: 0/4 iterations overlapped** — all passes completed
  cleanly before truncation.

## Red-first regression evidence

`packages/backend/test/integration/import-run-drain.test.ts`:

1. **Drain semantics** — after terminal status + `drainImportRunQueue()`,
   staged `bom_component_suggestions` rows are fully materialized with no
   further polling. Original red: `TypeError: drainImportRunQueue is not a
   function` (export did not exist).
2. **Truncation contract** — a gate-parked mock importer holds the worker
   inside the queue before any ingestion write (therefore holding no table
   locks). The test fires `truncateImportTables` and observes whether it
   resolves before the gate opens. This is the deterministic form of the
   race: a literal terminal-edge race cannot discriminate reliably because
   TRUNCATE blocks on worker row locks either way, so the broken world was
   only intermittently observable by timing. The gate design removes fixed-world timing
   from the discrimination entirely.

### Mutation evidence (drain call removed from `truncateImportTables`)

- Run 1: red in 774 ms — truncation resolved during the park
  (`expected true to be false`).
- Run 2: red in 878 ms — same failure.
- Two earlier mutation runs of the pre-gate race-shaped test stayed green,
  which is why the race shape was abandoned as non-discriminating.

### Fixed-world evidence

- Suite green: 2/2 passing repeatedly (see stability below).

## Stability validation (T006)

Five consecutive runs of the focused file, all green, zero `unhandled`
warnings, zero `driver has already been destroyed` occurrences:

| Run | Result | Unhandled noise | Destroyed-driver noise |
|-----|--------|-----------------|------------------------|
| 1   | 2/2 pass | 0 | 0 |
| 2   | 2/2 pass | 0 | 0 |
| 3   | 2/2 pass | 0 | 0 |
| 4   | 2/2 pass | 0 | 0 |
| 5   | 2/2 pass | 0 | 0 |

## Teardown validation (T007) — SUPERSEDED in review round 1

*This section is retained as history. It is superseded on two points: the
helper it names (`drainImportRunWorkers`) was replaced by the shared
`drainImportRunQueueIfAvailable` (review round 1), and the structural-only
coverage conclusion was rejected in review because the gate seam made a real
teardown test practical — see the round-1 validation section below and
`import-run-drain-cleanup.test.ts` for the actual coverage.*

Original text: before the cleanup wiring, the focused file itself produced
an unhandled rejection at teardown — `driver has already been destroyed`
inside `updateRun` (`import-run-service.ts:196`) — because a post-completion
worker outlived `db.destroy()`. After wiring the drain into both
`performCleanup` paths (shared-clone and legacy), all stability runs show
zero occurrences.

## Review round 1 validation

Mutation evidence for both contract tests against the final shared-helper
wiring (`drainImportRunQueueIfAvailable` neutered):

- truncation contract test: **red** (`expected true to be false` — truncation
  settled during the park);
- cleanup contract test: **red** (same assertion — its first red proof, now
  possible because the gate seam made the teardown test practical);
- drain semantics test: still green — correct, because it exercises the
  drain export directly rather than the funnel wiring.

Fixed world: all three tests green across both files. The cleanup test lives
in `import-run-drain-cleanup.test.ts` because it deliberately consumes the
clone database. Gate entry is now directly observed via the `onParked` flag
rather than inferred from the RUNNING status (review finding S3), and the
unsound `DATABASE_URL` guard was replaced by try/catch-import semantics —
exact for any single module instance graph because workers can only exist
if the service module evaluated, in which case the import resolves from
cache regardless of later env manipulation (review finding S2). The
`vi.resetModules()` orphaning limitation is documented in the spec edge
cases and the helper comment as an accepted, disciplined residual. Shared probe machinery lives in
`test/helpers/drain-fixtures.ts`.

## Full-lane validation (T008 / SC-002)

Full backend integration lane with the fix: **134/134 files, 1039/1039 tests
passed** (re-run after round-1 changes added the cleanup suite), zero `deadlock detected` occurrences, zero unhandled rejections.
Four `driver has already been destroyed` log lines remain — all from
`AgentSessionService.reconcileOrphans`, a session-reconciliation **interval
timer** unrelated to import-run workers. They are failure-isolated
(level-40 logs, not unhandled rejections), pre-existing on `main`, and outside
this spec's scope. Review round 1 additionally surfaced that hub-side remote
run finalization writes post-terminal in-process through the per-session
fire-and-forget frame queue — the same race class for tests exercising
remote runs, not coverable by this spec's passive-seam design. Both residual
writers are tracked in follow-up issue #414.

## Production-behavior constraint (T009)

The only `src/` change is the additive `drainImportRunQueue()` export — a
passive `queue.onIdle()` wait. No terminal-write reordering, no pass
reshaping, no retry/timeout masking, no pause/cancel/lifecycle hooks. The
`INTERRUPTED` recovery design in `recovery-service.ts` is untouched because
production shutdown semantics are unchanged.

## Why rejected alternatives stay rejected

- **Moving passes before the terminal write** — contradicts ADR-113/132/133/
  136 pass ordering, changes production observability, and does nothing for
  fire-and-forget tests that never wait at all.
- **Deadlock retry on truncate** — mitigation only; the victim can be the
  worker instead, so flakiness persists in a different shape.
- **Per-file waits** — guaranteed regression the next time someone writes a
  test file without them; the two shared helpers are the only funnels, so
  wiring them covers every present and future caller.

## Post-rebase validation (main @ ed215b06 — spec 115 shipped mid-review)

Spec 115 (`import-phase-crash`, PR #416) shipped while this branch was in
review and touched the same production file (`import-run-service.ts`: a
try/catch around the phase-telemetry write deep inside `worker()`,
textually disjoint from the additive drain export at the top). The branch
was rebased onto `ed215b06` with zero manual conflict resolution — both
service changes and both roadmap entries (114 before 115, additive per
the roadmap conflict rule) merged cleanly. Interaction audit: spec 115
added no helper changes (its only test-tree change is its own
`import-run-phase-race.test.ts`), does not restructure the worker's
post-completion passes, and its telemetry containment is orthogonal to
the drain quiesce seam.

Post-rebase verification: focused suites `import-run-drain.test.ts` +
`import-run-drain-cleanup.test.ts` + spec-115's `import-run-phase-race.test.ts`
run together: **3/3 files, 6/6 tests passed**. Full integration lane on the
rebased tip: **135/135 files, 1042/1042 tests passed** (lane now includes spec-115's
phase-race suite), zero `deadlock detected` occurrences, zero unhandled
rejections. The 8 `driver has already been destroyed` lines are all
`orphaned-session reconciliation failed` — the same pre-existing
`AgentSessionService.reconcileOrphans` interval-timer residual documented
above and tracked in #414, unrelated to import workers..
