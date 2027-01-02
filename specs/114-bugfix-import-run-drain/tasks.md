# Tasks: Import-Run Worker Drain

## Phase 1: Red-first regression coverage

<!-- Design-drift annotation (T012/review round 1): T001/T002's original mechanism —
web-url mock fetch and repeated literal terminal-edge race iterations — was replaced
during implementation by the sbom-file registry seam and the deterministic gate-parked
contract test; see spec.md FR-006 and evidence.md for the mutation-testing rationale. -->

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

## Phase 5: Review round 1

- [x] T014 [code-review: spec] Correct the remote-writer overclaim: hub-side remote finalization writes post-terminal in-process through the fire-and-forget frame queue (remote-run-service.ts:850-872, agent-session-service.ts:389-397). Narrow the drain doc comment in import-run-service.ts, the spec edge-case rationale, and evidence.md to local-queue scope; file a follow-up GitHub issue for the remote-finalizer race instead of expanding this spec (extending the drain there requires new machinery, violating FR-002)
- [x] T015 [code-review: spec+standards] Replace the unsound DATABASE_URL guard with try/catch dynamic import semantics (if the module cannot evaluate no workers can exist; if cached it drains regardless of later env manipulation) and extract the shared guarded-drain helper used by both funnels, removing the exact duplication
- [x] T016 [code-review: spec] Make gate entry directly observable in the truncation contract test (flag set inside the generator before `await gate`, polled by the test instead of relying on RUNNING alone) and amend spec FR-006/SC-001 wording to describe the bounded-window design honestly
- [x] T017 [code-review: spec+standards] Implement the US2 independent teardown test the spec requires: gate-parked worker + `TestDb.cleanup()` initiated while parked, assert cleanup pending, release gate, assert completion with no error noise — the gate seam makes the structural-coverage escape hatch inapplicable
- [x] T018 [code-review: standards] Smell batch in the test file: merge makeImporter/makeGatedImporter via optional gate, extract shared component-row factory, parameterize the config/trigger helper instead of the inline copy, rename countProbeSuggestions honestly (or filter by probe), extract the padding count constant and drop the unused parameter; annotate T001/T002 drift in this file

## Phase 6: Review round 2

- [x] T019 [code-review: spec+standards] Fix the cleanup-test assertion hole: capture cleanup rejection in a `cleanupError` variable and assert it is undefined after settlement — currently both fulfill and reject paths only set the settled flag, so a failed cleanup passes invisibly, violating SC-003's no-error-noise requirement
- [x] T020 [code-review: spec] Document the `vi.resetModules` limitation honestly in the import-run-drain helper comment, spec edge cases, and evidence.md: once modules reset, the old service instance's queue is orphaned and unreachable, so the funnel protection requires the discipline that tests never reset modules while workers are in flight (no current suite does); correct the "provably exact" overclaim
- [x] T021 [code-review: spec] Document the scheduler-cron residual in spec edge cases: cron-fired runs can enqueue after the point-in-time drain but before truncate/drop completes; accepted residual because pausing the scheduler violates FR-002 and exposure is minute-scale
- [x] T022 [code-review: standards] Extract the shared probe config-create/trigger flow into drain-fixtures.ts so both drain suites use it instead of the inline duplicate
- [x] T023 [code-review: spec+standards] Correct stale artifacts: evidence.md must record the actual round-1 lane result (134/134 files, 1039/1039 tests — the 133/1038 numbers predate the cleanup test); plan.md regression design must reflect three tests across two files with real teardown coverage; replace the volatile "21 test files" count with caller-neutral wording in spec/evidence

## Phase 7: Review round 3

- [x] T024 [code-review: spec+standards] Align artifact language with implementation reality: plan wiring diagram shows the guarded helper; T007 evidence section marked SUPERSEDED with the round-1 replacement noted; determinism/impossibility overclaims scoped in spec SC-001, test comment, api.ts comment, and roadmap (impossible-for-queued-local-workers with documented cron/reset/remote residuals); drain-fixtures exports tightened to externally-used surface only. Rejected: gate/park scaffolding extraction (explicitness is the test narrative; reviewer non-blocking)

## Dependencies

- T001/T002 independent of each other, both before T003/T004
- T005 independent of T003/T004 but shares the drain export from T003
- T006+ after implementation complete
