# Research: Import-Run Phase Telemetry Terminal Race

**Date**: 2027-01-02

## Evidence reviewed

- Failing job: https://github.com/Componode/componode/actions/runs/53230551643/job/164845217130
- Issue: https://github.com/Componode/componode/issues/413
- Backend log excerpt:

```text
error: Cannot modify import_runs in terminal state (ADR-100): FAILED
    at async updateRun (.../services/import-run-service.js:108:5)
    at async Object.reportPhase (.../services/import-run-service.js:982:13)
```

- Caddy then emitted repeated `dial tcp: lookup app ... server misbehaving`
  502 errors because the backend process/container was gone.
- `ImporterContext.reportPhase` is `(name: string) => void | Promise<void>`.
  In-tree importer implementations call it without `await`.
- Local worker implementation before the fix:

```ts
const reportPhase = async (name: string) => {
  if (controller.signal.aborted) return;
  await updateRun(runId, { currentPhase: name });
};
```

- `remote-run-service.ts` already handles the equivalent remote race:

```ts
try {
  await this.store.updateRun(runId, { currentPhase: payload.name });
} catch (err) {
  this.log.warn({ runId, err }, "phase write raced run finalization — discarded");
}
```

## Decision 1: warn-and-discard inside the local executor

**Decision**: Catch `updateRun` rejection inside the local `reportPhase`
callback and log `phase write raced run finalization — discarded` with run
context. The callback resolves instead of rejecting.

**Rationale**: Phase text is operational progress telemetry, not correctness
or audit state. Terminal bookkeeping is more important and is already written
through the worker's own bookkeeping path. This is also the established
remote-run semantic, so local and remote execution behave consistently.

**Alternatives considered**:

- **Require every importer to await `reportPhase`**: rejected. The contract
  explicitly permits `void | Promise<void>`, current in-tree importers use
  fire-and-forget calls, and this would turn telemetry into a synchronization
  bottleneck without removing every possible finalization race.
- **Serialize all phase writes through the worker queue**: rejected as
  unnecessary complexity. Serialization can order writes against each other
  but cannot make a late telemetry write more important than terminal state.
- **Conditionally update only non-terminal rows**: plausible hardening, but
  redundant with the database trigger and inconsistent with the existing
  remote-run behavior. It can be reconsidered later as a broader run-store
  refactor; it is not needed for the minimal bugfix.
- **Weaken the ADR-100 trigger for `currentPhase`**: rejected. Terminal
  immutability is the correct invariant and the trigger is doing its job.

## Decision 2: keep the database trigger unchanged

**Decision**: No migration or trigger change.

**Rationale**: The database error is the correct final guard. The bug is not
that PostgreSQL rejected the mutation; the bug is that the executor let a
telemetry rejection escape into an unhandled promise rejection.

## Decision 3: force the race client-side in regression coverage

**Decision**: In the integration test, wrap checked-out pg clients and hold
only the `update "import_runs" set "currentPhase" = ...` query before it is
sent to PostgreSQL until the test has observed terminal state. Then release
the write and wait for it to finish. Mock importers invoke `reportPhase`
without awaiting it on both failure and successful-completion paths.

**Rationale**: Holding the query client-side means it has not acquired a
PostgreSQL row lock. The terminal update can use another pooled connection,
win the race, and hit terminal state. When the held phase query is finally
sent, the ADR-100 trigger raises the same `P0001` error seen in CI. This is a
tight deterministic reproduction of the ordering without changing production
code or database rules.

**Alternative considered**: Adding a test-only PostgreSQL trigger or sleep to
production schema/migrations was rejected because it mutates the system under
test and can invert lock ordering.

## ADR fidelity assessment

No ADR amendment is required. ADR-056 and ADR-062 define `reportPhase` as a
progress callback but do not require rejection propagation or guarantee that
late telemetry wins over terminal bookkeeping. This bugfix clarifies an
executor race locally in implementation semantics while preserving ADR-100.
No endpoint, permission, error-code enum, message protocol, environment
variable, or importer package contract is extended.
