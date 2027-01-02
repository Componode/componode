# Research: spec 119

## D1. Scheduled times since the last completed run
**Decision**: two "next run" steps from `lastCompletedRunAt` using the time
matcher of the installed `node-cron` (`createTask(expr, noop)`, take
`timeMatcher.getNextMatch`, `destroy()`), cached per expression. `STALE` when
the second match is earlier than now. Any failure → `UNSCHEDULED`.
**Rationale**: exactly the semantics the scheduler runs with; no dependency.
The member is not in the public types, so a unit test pins it.
**Rejected**: `cron-parser` (second dialect, may disagree on day-of-month /
day-of-week); stepping `task.match` minute by minute (unbounded for yearly).
Ratified in: ADR-142 decision 3.

## D2. Where derivations run
Attention and freshness are computed from set-based queries (constant count),
then filtered, sorted and paged in memory. The sets are bounded by affected
items and importer configs. No stored columns, no migration.

## D3. One read per dashboard panel
`/dashboard/attention`, `/dashboard/gaps`, `/dashboard/summary` (inventory)
and the existing activity feed. Summary loses `attention`, `lastRuns`,
`coverage`, `importerIssues`. **Rejected**: a `sections` parameter (one query
key per subset for the same effect).

## D4. Counts without a list
There is no instance list. Instance totals, the status distribution and the
`GONE` count are plain figures, not links (`docs/ux.md` §7, ADR-142 d2).

## D5. Route splitting
`React.lazy` + `Suspense` in `routes.tsx`, inside the shell, so navigation
stays on screen. Auth pages and the settings frame stay eager. A failed chunk load reaches the
existing error boundary, whose retry reloads.

## D6. Run error types for non-ADMIN (F1, F2)
A closed `RUN_ERROR_TYPES` list in `core`. Non-ADMIN reads replace any other
value with `RUNTIME_ERROR`; sorting by `errorType` or `errorMessage` and the
`errorType` filter use the same replaced value. Stored rows are unchanged.

## D7. Follow-ups
- F1/F2: D6. F3: `app.tsx` checks `AUTH_FORBIDDEN`.
- F4: the test polls for the edge.
- F5: suspected cause is the 20-row attention cap shared by all tests on one
  stack; confirm in the test code, then read the kind-filtered worklist.

## Baseline (before this change, FR-018)

| Measure | Before |
| --- | --- |
| JS, single chunk | 1,391.50 kB (386.05 kB gzip) |
| CSS | 143.45 kB (22.04 kB gzip) |
| Dashboard route reads (ADMIN) | `/dashboard/summary`, every page of `/importer-configs`, `/audit/activity` |
| Shell badge reads (ADMIN) | `/suggestions` (1 row), every page of `/agents` |

After-figures are recorded at the end of `quickstart.md`.
