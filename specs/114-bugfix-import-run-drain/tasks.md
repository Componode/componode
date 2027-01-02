# Tasks: Import-Run Worker Drain

## Phase 1: Red-first regression coverage

- [x] T001 [US3] Create `packages/backend/test/integration/import-run-drain.test.ts` with the drain-semantics test: real web-url import (mocked fetch mirroring `importers-other.test.ts` setup), poll terminal status, call `drainImportRunQueue` imported from `../../src/services/import-run-service.js`, then assert post-completion artifacts (edge suggestions or BOM/edge-pass effects as applicable to the import shape) are fully materialized with no further waiting. Run red — the export does not exist
- [x] T002 [US1] Add the race-free truncation test to the same file: repeated iterations of terminal-observed → immediate `truncateImportTables` with enough components per run (e.g. 30+) to widen the post-completion pass window; assert no deadlock error and capture/assert zero pass-failure noise. Run red — truncate does not drain yet

## Phase 2: Implement the drain seam

- [x] T003 [US3] Export `drainImportRunQueue()` from `packages/backend/src/services/import-run-service.ts` using `queue.onIdle()`, with a doc comment stating it is the passive quiesce seam covering queued and in-flight workers including post-completion passes, and that it changes no production behavior. Verify T001 goes green
- [x] T004 [US1] Wire `await drainImportRunQueue()` at the top of `truncateImportTables` in `packages/backend/test/helpers/api.ts`. Verify T002 goes green
- [x] T005 [US2] Wire `await drainImportRunQueue()` into both cleanup paths in `packages/backend/test/helpers/testcontainers.ts` (template-clone and legacy fallback) before database drop/destroy, inside the existing `performCleanup` bodies

## Phase 3: Validation hardening

- [x] T006 [US1] Run the race-free truncation test repeatedly (10+ iterations of the file) to confirm stable green; record evidence in `specs/114-bugfix-import-run-drain/evidence.md` including the original harness baseline (4/4 overlap without drain, 0/4 with prototype drain) from issue #410
- [x] T007 [US2] Verify teardown behavior: a late-started run plus immediate cleanup produces no `driver has already been destroyed` noise or unhandled rejection; add coverage to the focused test file if a practical seam exists, otherwise document the structural reasoning in evidence.md
- [x] T008 Run the full backend integration lane and confirm green with no new timeouts; run backend `lint`, `typecheck`, `test`, `build`
- [x] T009 Verify the production-behavior constraint by diff inspection: the only `src/` change is the additive drain export — no behavioral edits in `import-run-service.ts` or elsewhere; no terminal-write reordering; no retry/timeout masking added
- [x] T010 Run root build plus all five documentation checks; update `docs/roadmap.md` with the bugfix entry per repo convention; confirm no other docs surface is affected (internal test infrastructure only)
- [x] T011 Final diff audit: confirm zero modifications to existing test files outside the two shared helpers and the one new test file; confirm no new dependencies; confirm spec Status preparation for ship

## Phase 4: Convergence round 1

- [x] T012 Amend spec.md (FR-006, SC-001, US1 independent test) and plan.md regression design to document the deterministic gate-parked contract test in place of the literal terminal-edge race test, with the mutation-testing rationale (the literal pattern cannot discriminate because TRUNCATE blocks on worker row locks in both worlds)
- [x] T013 Add the symmetric `DATABASE_URL` guard to the drain call in `truncateImportTables` so db-only callers without an app boot cannot hit a module-load throw; re-run the focused suite green

## Dependencies

- T001/T002 independent of each other, both before T003/T004
- T005 independent of T003/T004 but shares the drain export from T003
- T006+ after implementation complete
