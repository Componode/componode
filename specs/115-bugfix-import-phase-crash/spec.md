# Feature Specification: Import-Run Phase Telemetry Terminal Race

**Feature Branch**: `bugfix/115-import-phase-crash`

**Created**: 2027-01-02

**Status**: Shipped

**Input**: User description: "Failing e2e run: backend crashes when importer phase telemetry races terminal import-run bookkeeping"

**Origin issue**: https://github.com/Componode/componode/issues/413

**Failing run**: https://github.com/Componode/componode/actions/runs/53230551643/job/164845217130

## Context and Problem Statement

The `e2e-desktop (1, 3)` lane failed because the backend container crashed in
the middle of the Playwright workload. Caddy then returned repeated `502`
responses for unrelated login, session, health, and importer tests.

The backend container logs end with an uncaught promise rejection:

```text
error: Cannot modify import_runs in terminal state (ADR-100): FAILED
    at async updateRun (.../packages/backend/dist/services/import-run-service.js:108:5)
    at async Object.reportPhase (.../packages/backend/dist/services/import-run-service.js:982:13)
```

The mechanism is a race in local import execution:

1. `ImporterContext.reportPhase` is typed as `void | Promise<void>`, and the
   in-tree importers treat it as fire-and-forget telemetry rather than awaiting
   it.
2. The local worker implements `reportPhase` as an asynchronous write to
   `import_runs.currentPhase` without catching rejection.
3. Importers commonly report a final phase immediately before returning or
   throwing. That unawaited write can still be in flight while the worker
   writes terminal `COMPLETED`, `FAILED`, or `CANCELLED` bookkeeping.
4. If the terminal write wins, the ADR-100 terminal-state trigger correctly
   rejects the late phase mutation. Because the importer did not await the
   promise, the rejection is unhandled and terminates the Node process.
5. The remote agent path already treats equivalent phase writes as
   best-effort telemetry: `remote-run-service` catches the race and logs
   `phase write raced run finalization — discarded`. The local worker lacks
   the same protection.

The fix must preserve terminal immutability. It must not weaken ADR-100,
allow mutation of terminal run rows, reorder terminal bookkeeping, or hide
actual import failures. Only best-effort phase telemetry may be discarded
after finalization.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Backend survives terminal phase telemetry races (Priority: P1)

As an operator, I need importer progress reporting to be safe telemetry that
can never terminate the backend, even when an importer reports a phase at the
same moment its run reaches a terminal state.

**Why this priority**: A backend crash interrupts every user and turns one
importer race into a workload-wide outage; in CI it produced many unrelated
Playwright failures.

**Independent Test**: A regression test forces a fire-and-forget phase write
to arrive after terminal bookkeeping and proves the process observes no
unhandled rejection while the run retains its terminal state.

**Acceptance Scenarios**:

1. **Given** a local importer invokes `reportPhase` without awaiting it and
   then fails, **When** the terminal `FAILED` write wins the race, **Then**
   the late phase write is discarded without an unhandled rejection and the
   backend remains alive.
2. **Given** the same race on a successful completion path, **When** the
   terminal `COMPLETED` write wins, **Then** the run remains `COMPLETED` and
   its `currentPhase` remains the terminal phase rather than being overwritten.
3. **Given** a normal non-racing run, **When** the importer reports phases,
   **Then** those phases continue to be visible while the run is active.

### User Story 2 - Terminal immutability remains intact (Priority: P1)

As a maintainer, I need the fix to respect ADR-100: once a run is terminal,
its audit-facing row must not be modified by late telemetry.

**Why this priority**: The database trigger is the correct safety control;
the bug is the unhandled application-level race, not the trigger.

**Independent Test**: Regression coverage inspects the terminal row after the
forced race and verifies that terminal status, completion time, terminal
phase, error type, and error message are unchanged by the late phase report.

**Acceptance Scenarios**:

1. **Given** a late phase report after finalization, **When** the write would
   violate terminal immutability, **Then** the application handles the race
   before it can become an unhandled rejection and the row remains terminal.
2. **Given** the database trigger, **When** the fix is reviewed, **Then** no
   migration weakens or bypasses it.

### User Story 3 - CI no longer collapses into unrelated 502 failures (Priority: P2)

As a maintainer, I need one importer telemetry race not to cascade into
workload-wide 502s that obscure the real failure.

**Why this priority**: The linked CI failure cost a full e2e lane and made a
single backend crash look like dozens of unrelated test failures.

**Independent Test**: The focused backend regression test reproduces the race
without requiring a full Playwright lane; the standard e2e lane subsequently
validates the workload-level behavior.

**Acceptance Scenarios**:

1. **Given** the regression scenario, **When** the race occurs, **Then** the
   backend continues serving health and API requests.
2. **Given** the fixed code in CI, **When** e2e lanes run, **Then** this
   failure mode no longer appears as repeated Caddy `lookup app` 502 errors.

## Edge Cases

- **Failed runs**: the terminal error type/message must remain authoritative;
  a late importer phase must not erase or overwrite them.
- **Completed runs**: post-terminal progress text such as `Completed` from the
  importer must not replace the worker's terminal phase if the terminal write
  has already landed.
- **Cancelled runs**: cancellation and abort behavior remain unchanged.
- **Multiple unawaited reports**: several in-flight phase writes must all be
  handled; one late write must not crash the process even if another already
  lost the race.
- **Database errors unrelated to finalization**: phase telemetry is
  best-effort and must not crash through an unawaited promise; the worker's
  own import bookkeeping still fails the run through the existing catch path.
- **Remote agent runs**: the existing remote-run handling already catches this
  race; this bugfix aligns the local worker with that behavior rather than
  redesigning remote execution.
- **Awaited reportPhase calls**: test importers or future importers that await
  phase reporting must observe the same non-throwing telemetry contract, so
  they are not failed solely because terminal bookkeeping won the race.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Local import-run `reportPhase` handling MUST treat phase updates
  as best-effort telemetry and MUST NOT allow a phase-update rejection to escape
  as an unhandled promise rejection.
- **FR-002**: A phase update that loses the race with terminal bookkeeping MUST
  be discarded and logged as a warning with the run context, matching the
  remote-run service's existing semantics.
- **FR-003**: The fix MUST preserve ADR-100 terminal immutability. It MUST NOT
  modify or weaken the `prevent_import_runs_terminal_modification` trigger,
  add a terminal-mutating exception for `currentPhase`, or overwrite terminal
  bookkeeping.
- **FR-004**: The fix MUST NOT change importer contracts, importer packages,
  terminal status ordering, cancellation semantics, counters, reconciliation,
  post-completion passes, metrics, or remote dispatch behavior.
- **FR-005**: Regression coverage MUST force the exact race deterministically
  enough to fail before the fix: a fire-and-forget phase write is delayed until
  after terminal bookkeeping and would otherwise produce the ADR-100 `P0001`
  rejection seen in CI.
- **FR-006**: Regression coverage MUST assert both process safety (no unhandled
  rejection/backend crash) and terminal-row integrity after the race.
- **FR-007**: Regression coverage MUST also prove active-run phase reporting
  still works, so the fix does not make telemetry silently useless.
- **FR-008**: Because the changed surface is backend import execution rather
  than a user interface, existing Playwright importer/catalog flows are the
  applicable end-to-end coverage; no new browser-only test is required beyond
  the targeted backend regression and relevant existing e2e validation.

### Key Entities

- **Import run**: operational record of one importer execution; mutable while
  `PENDING`/`RUNNING`, immutable after terminal state.
- **Phase telemetry**: human-facing progress text on the active run; useful
  operational detail but not audit-critical state.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The focused regression test fails before the fix with the same
  terminal-state rejection mechanism observed in CI and passes after the fix.
- **SC-002**: After the fix, 100% of forced terminal phase races complete
  without an unhandled rejection or backend process exit.
- **SC-003**: The terminal run row remains unchanged in 100% of forced races:
  terminal status, completion timestamp, terminal phase, error type, and error
  message are preserved.
- **SC-004**: The backend integration suite passes with no new failures, and
  the applicable e2e importer smoke coverage no longer exhibits the linked
  Caddy 502 cascade.

## Out of Scope

- Changing the importer context type or requiring every importer to await
  `reportPhase`.
- Reordering post-completion passes before terminal bookkeeping.
- Reworking remote agent run-finalization logic.
- Changing ADR-100, audit tables, or the terminal-state trigger.
- Solving unrelated e2e flakes or CI shard timing issues.

## Assumptions

- Phase text is operational telemetry, not audit-critical state; losing a
  phase update after finalization is acceptable, while losing terminal
  bookkeeping is not.
- The remote-run service's existing warning-and-discard behavior is the
  intended semantic for this race and should be mirrored by local runs.
- A warning log is sufficient observability for discarded phase telemetry;
  no metric or user-facing error is required for this internal race.
