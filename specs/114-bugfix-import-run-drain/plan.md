# Implementation Plan: Import-Run Worker Drain

**Branch**: `bugfix/114-import-run-drain` | **Spec**: `specs/114-bugfix-import-run-drain/spec.md`

## Summary

Export a passive drain seam from the import-run service and call it from the
two existing test-infrastructure funnels — `truncateImportTables` and the
shared `TestDb.cleanup()` — so truncation and database teardown cannot begin
while any local import worker (including its post-completion passes) is still
in flight. One additive `src` export; everything else is test infrastructure
and regression coverage.

## Technical Context

- TypeScript backend, Vitest integration tests, p-queue v10 (already installed)
- Template-database test world (spec 112): per-file clone databases,
  `startTestDb()`/`TestDb.cleanup()` in `test/helpers/testcontainers.ts`
- The worker's queue task promise covers the entire `worker()` body —
  including post-completion passes — so `queue.onIdle()` is a proven
  whole-worker wait (validated by harness on issue #410)

## Design

```
import-run-service.ts
  export async function drainImportRunQueue(): Promise<void> {
    await queue.onIdle();   // waits for queued AND in-flight tasks
  }

test/helpers/import-run-drain.ts — drainImportRunQueueIfAvailable()
  try/catch dynamic import of the service (exact worker-existence test
  within any single module instance graph: workers exist only if the
  module evaluated, in which case the import resolves from cache regardless
  of later env manipulation; vi.resetModules() orphaning is the documented
  exception — see spec edge cases), then drain

test/helpers/api.ts — truncateImportTables(db)
  await drainImportRunQueueIfAvailable()   // before TRUNCATE
  TRUNCATE ...

test/helpers/testcontainers.ts — both cleanup paths
  performCleanup = async () => {
    await drainImportRunQueueIfAvailable()   // before drop/destroy
    ...existing drop/teardown...
  }
```

(The guarded-helper indirection was added in review round 1; the diagram
above reflects final wiring.)

### Why funnels, not test files

`truncateImportTables` (every funnel caller) and `TestDb.cleanup()` (all files) are the
only two places tests take database-destroying actions. Fixing the funnels
fixes every current and future test file with zero per-file edits (SC-004).

### Import layering

Test helpers already import `src` services in test code throughout the suite.
`import-run-service.ts` never imports test helpers, so no cycle is possible.

### What is deliberately NOT done

- No `app.close()`/shutdown drain — production behavior unchanged (FR-002,
  FR-007); `INTERRUPTED` recovery already covers production restarts.
- No reordering of terminal write vs passes (FR-008, ADR contract).
- No deadlock retry/lock-timeout masking (FR-009).

## Regression coverage design

Three focused integration tests across two files
(`packages/backend/test/integration/import-run-drain.test.ts` and
`import-run-drain-cleanup.test.ts`):

1. **Drain materializes post-completion artifacts** (US3/FR-005): run a
   local import through the `importer-registry` mock seam (sbom-file shape
   with `bomEntries` — chosen over web-url because staged
   `bom_component_suggestions` rows are a directly assertable post-completion
   artifact), poll for terminal status, call `drainImportRunQueue()`, then
   assert — with no further waiting — that artifacts exist. Before the fix
   this test cannot exist (no drain export), so it is red by import failure.
2. **Truncation never overlaps a live worker** (US1/FR-006): a gate-parked
   mock importer holds the worker inside the queue before any ingestion write
   (therefore lock-free); the test initiates `truncateImportTables` and
   asserts it cannot resolve before the gate opens. This deterministic form
   replaced the originally planned literal terminal-edge race after mutation
   testing proved that pattern non-discriminating — `TRUNCATE` blocks on
   worker row locks in both worlds, so the broken world was only
   intermittently observable (two mutation runs stayed green). Red evidence:
   mutation runs fail in ~800 ms on both discriminators.

Teardown coverage (US2/FR-004) was initially planned as structural, but
review round 1 noted the gate seam makes a real test practical — so the
final coverage is three tests across two files: the dedicated
`import-run-drain-cleanup.test.ts` parks a worker at the gate, initiates
`TestDb.cleanup()`, proves it cannot settle, releases the gate, and asserts
error-free completion. It lives in its own file because the test
deliberately consumes the clone database.

## Validation plan

- Focused suite red → green
- Repetition loop of the race-free test (widened window) — stable green
- Full backend integration lane (the lane that flaked)
- `pnpm lint && pnpm typecheck && pnpm test && pnpm build` in backend
- Root build + docs checks (additive export only — no API surface change)

## Documentation impact

- `docs/` — no user-facing change; test-infrastructure internals only.
- Issue #410 — close with reference to the fix PR.
- No ADR amendment needed: no contract surface extended; the additive export
  is internal. Roadmap entry for the bugfix spec per repo convention.
