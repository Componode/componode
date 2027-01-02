# Contract: Import Phase Telemetry Race Handling

**Feature**: `115-bugfix-import-phase-crash`
**Date**: 2027-01-02

This is an internal executor contract clarification. It does not change the
TypeScript `ImporterContext` signature, any public API endpoint, OpenAPI, or
importer package behavior.

## Existing importer-facing signature

```ts
reportPhase: (name: string) => void | Promise<void>;
```

Importers may fire-and-forget the callback or await it.

## Executor semantics

While the run is active, the executor attempts to persist `name` to
`import_runs.currentPhase` so users can see qualitative progress.

Phase reporting is best-effort telemetry:

1. It must never terminate the backend process.
2. It must never overwrite terminal run bookkeeping.
3. If terminal bookkeeping wins the race, the executor discards the stale
   phase write and logs a warning with run context.
4. Whether the importer awaits the callback or not, a stale phase write does
   not fail the importer for that reason alone.
5. Errors in the worker's own terminal bookkeeping are not telemetry and keep
   their existing failure behavior.

## Terminal immutability

The ADR-100 database trigger remains the final enforcement point. This
contract does not permit terminal-row mutation; it requires the executor to
handle the expected rejection/race without producing an unhandled promise
rejection.

## Observability

The warning message uses the established remote-run wording:

```text
phase write raced run finalization — discarded
```

The log includes run context and the error object through the structured
logger. It must not include importer secrets.
