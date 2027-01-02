# Data Model: Import-Run Phase Telemetry Terminal Race

**Date**: 2027-01-02

No schema or migration change.

## Existing entity: `import_runs`

Relevant fields only:

- `id` — UUID v7 run identifier.
- `status` — `PENDING`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`, or
  `INTERRUPTED`.
- `currentPhase` — optional operational progress text shown while a run is
  active and finalized by worker bookkeeping.
- `startedAt`, `completedAt` — lifecycle timestamps.
- `errorType`, `errorMessage`, `errorStack` — terminal failure facts.

## State invariant

```text
PENDING/RUNNING  --worker terminal bookkeeping-->  terminal state
                                                   (immutable)
```

Once `status` is terminal, the PostgreSQL
`prevent_import_runs_terminal_modification` trigger rejects further updates
except the explicitly ratified `configId -> NULL` FK refinement. This bugfix
adds no exception.

## Telemetry boundary

`currentPhase` updates reported by importers are best-effort operational
telemetry. They are valid while the run is active. A report that arrives after
terminal bookkeeping is stale and must be discarded by the executor without
changing the row or crashing the process.

Terminal bookkeeping remains authoritative:

- failed runs keep `currentPhase = "Failed"`, `errorType`, `errorMessage`,
  and `completedAt` from the worker catch path;
- completed runs keep `currentPhase = "Completed"` and completion counters;
- cancelled runs keep cancellation bookkeeping.
