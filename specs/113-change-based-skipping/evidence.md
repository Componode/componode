# Evidence: Change-Based Skipping

**Spec**: [spec.md](spec.md)
**Branch**: `113-change-based-skipping`

This evidence log separates deterministic local proof, branch bootstrap CI
evidence, and effects that remain unmeasured because this feature is
report-only.

## Baseline

### Pre-change validation topology

Recorded before implementation on 2027-01-02 from `.github/workflows/ci.yml`,
`.github/workflows/codeql.yml`, and existing validators:

- Required aggregate correctness gate: `check`.
- Required aggregate end-to-end gate: `e2e`.
- `check` depends on `ci-config`, `release-version-guard`,
  `static-build-docs`, `unit-tests`, and `backend-integration` and evaluates
  every result with `scripts/ci/evaluate-check.mjs`.
- `e2e` depends on `ci-config`, `e2e-desktop`, and `e2e-browser-smoke` and
  evaluates every result with `scripts/ci/evaluate-check.mjs`.
- Backend integration uses a centralized matrix emitted by
  `scripts/ci/backend-integration-matrix.mjs` from
  `.github/ci/backend-integration-shards.json`.
- Playwright desktop uses a centralized matrix emitted by
  `scripts/ci/playwright-desktop-matrix.mjs` from
  `.github/ci/playwright-desktop-shards.json`.
- Production dependency audit is independently gated by
  `scripts/ci/detect-dependency-metadata-changes.mjs`; ordinary PRs audit only
  when dependency metadata changed, while non-PR validation audits.
- `codeql.yml` has a two-language matrix: `javascript-typescript` and
  `actions`. It has no change-based gating.
- Every job in `ci.yml` has `timeout-minutes: 15`.
- The branch starts with no change-based validation skipping and no
  workflow-level `paths` filter in `ci.yml` or `codeql.yml`.

### Pre-change command evidence

- `pnpm test:ci-scripts` pre-change baseline: **93/93 tests passed** in about
  1.88s.
- `node scripts/ci/validate-ci-speed-config.mjs` pre-change baseline: passed,
  **173 checks**.
- `node scripts/ci/validate-quick-wins-config.mjs` pre-change baseline:
  passed, **68 checks**.
- `node scripts/ci/validate-release-safety-config.mjs` pre-change baseline:
  passed.
- `bash scripts/validate-trunk-release-config.sh` pre-change baseline: passed.

## Red-first evidence

- Classifier red-first run after writing
  `scripts/ci/tests/change-classification.test.mjs`: `pnpm test:ci-scripts`
  exited 1 because `scripts/ci/classify-change.mjs` did not exist; **93
  passed / 1 failed**, with the only failure the new classifier test module.
- Report-only workflow validator red-first run: after adding classification
  topology expectations, `node scripts/ci/validate-ci-speed-config.mjs` failed
  with exactly 3 missing workflow integration problems (`ci-config` did not
  run/write/upload change classification).
- Fail-closed/base-unavailable validator red-first run: extended validator
  expectations failed with exactly 2 bootstrap integration problems (no
  fallback writer; unavailable classifier would have failed the job). An added
  bootstrap identity test initially failed because the test harness used an
  undefined `root` variable; the harness was corrected to `process.cwd()` and
  the implementation then went green.
- Evidence-writer red-first run: after adding
  `change-skipping-evidence.test.mjs`, `pnpm test:ci-scripts` reported 121
  tests with 120 passing and 1 failing because
  `scripts/ci/write-change-skipping-evidence.mjs` did not exist
  (`ERR_MODULE_NOT_FOUND`). The red suite covers schema fields, CLI parsing,
  granular-to-job rollup, comparison matrix, check/e2e scopes,
  missing/invalid classification, human summaries, and malformed CLI behavior.
- Aggregate evidence validator red-first run: workflow expectations failed
  with exactly 6 missing aggregate integration problems (`check`/`e2e` did not
  download/write/upload evidence).
- Contract-review regression red runs: incomplete schema-version-1
  classification JSON and out-of-enum lane decisions each failed before the
  evidence writer's semantic input validation was strengthened.

## Implementation evidence

- Classifier/bootstrap implementation green run: `pnpm test:ci-scripts`
  passed **118/118** tests in about 1.09s. This covered canonical path
  mappings, mixed aggregation, fail-closed input, schema, lane matrix, CLI,
  summary, and bootstrap behavior.
- Local fixture inspection: a pull-request fixture using the current
  `main...HEAD` empty diff emitted `full/empty-diff-unavailable`; a push
  fixture emitted `full/non-pull-request-event`; a bootstrap fixture emitted
  `full/base-classifier-unavailable`. All three artifacts contained all
  required top-level schema fields and 19 lane decisions.
- After wiring `ci-config`, the report-only validator passed **299 checks**,
  including proof that no job condition, step condition, or matrix consumed
  classification.
- After the fail-closed bootstrap wiring, `pnpm test:ci-scripts` passed
  **120/120** and the validator passed **303 checks**. The artifact now
  distinguishes `base-branch` execution from constant `base-unavailable`
  bootstrap evidence.
- Evidence implementation green run: `pnpm test:ci-scripts` passed
  **131/131**. Representative fixture inspection produced: inert
  classification plus failed `static-build-docs` => `unsafe`; successful
  `backend-integration` => `safe`; missing classification => explicit
  `classification_status: missing` and `not-collected` rows; malformed JSON =>
  explicit `classification_status: invalid`.
- After wiring aggregate evidence, the validator initially exposed an existing
  timing-artifact lookup ambiguity because evidence uploads precede timing
  uploads. The validator was corrected to select uploads by `ci-timing`
  artifact name. Aggregate evaluation remains first, evidence
  download/write/upload use `if: always()`, download is SHA-pinned and
  `continue-on-error`, uploads are SHA-pinned and fail when evidence files are
  missing, and no validation condition/matrix consumes classification.
- Final contract-review additions prove important edges with executable
  tests: a real temporary-git rename from a validation-relevant path into
  `docs/` still classifies the deleted old path as full because diffing uses
  `--no-renames`; syntactically valid classification JSON with missing or
  out-of-enum schema fields is treated as invalid evidence input; and a
  red-first convergence regression proved that an incomplete lane matrix is
  also invalid evidence input.
- Convergence hardening: the CI-speed validator now directly checks that all
  three classification/evidence scripts exist and that the classifier source
  retains `--no-renames` diff construction. After these corrections,
  `pnpm test:ci-scripts` passed **135/135** and the validator passed
  **371/371 checks**.
- Review hardening red-first proof: copying only
  `write-change-classification-bootstrap.mjs` into a temporary directory failed
  with `ERR_MODULE_NOT_FOUND` before the bootstrap was made self-contained;
  afterwards the same test passed and a contract regression test proved the
  bootstrap's full lane decisions exactly equal `buildLaneDecisions("full")`.
- Review hardening validator proof: a new structural check for extracted
  classifier execution failure was red before `.github/workflows/ci.yml` routed
  nonzero classifier execution into the same constant bootstrap fallback. The
  validator also gained the symmetric `ci.yml` `push.paths` prohibition.
- Second review hardening: structural evidence-identity checks were red before
  both aggregate evidence steps received `CHANGE_PR_NUMBER`, base/head refs,
  and base/head SHAs. The classification artifact upload now uses
  `if: always()` so cancellation after classification does not silently omit
  durable evidence. Evidence-input validation was also strengthened with
  red-first invalid-type fixtures: typed identity fields, nullable 40-hex
  SHAs, ISO timestamps, and granular lane decisions are checked, and `partial`
  is rejected inside granular classification input because it exists only as a
  job-rollup value.
- Third review hardening: unstated pull-request classifier provenance now
  defaults to `local`; it cannot silently claim `base-branch`. The workflow
  also extracts the base-branch bootstrap writer when available and uses the
  checkout writer only in the documented first-implementation window. Structural
  checks for that extraction/preference were red before the workflow change,
  and the extracted classify step shell passed `bash -n` syntax validation.
- Fourth review hardening: classifier output must now be non-empty AND
  parseable JSON before acceptance; malformed output triggers the same constant
  bootstrap fallback as a nonzero exit. The JSON-parse structural check was red
  before the workflow change, the shell condition was verified functionally
  (valid JSON accepted; malformed and empty output rejected), and the
  non-pull-request invocation oracle was demonstrated red against a workflow
  copy with the else-branch invocation deleted.

## Final validation evidence

Final full validation after the last code/docs/test edit:

- `pnpm test:ci-scripts`: **140/140 passed**.
- `node scripts/ci/validate-ci-speed-config.mjs`: **388/388 checks passed**.
- `node scripts/ci/validate-quick-wins-config.mjs`: **68 checks passed, 0
  failed**.
- `node scripts/ci/validate-release-safety-config.mjs`: passed.
- `bash scripts/validate-trunk-release-config.sh`: passed.
- `pnpm build`: **15/15 package builds successful** (all Turbo cache hits in
  the final local run).
- `pnpm --filter @componode/backend docs:api:check`: passed; `docs/api.md` is
  up to date.
- `pnpm --filter @componode/backend docs:importers:check`: passed; importer
  docs are up to date.
- `pnpm --filter @componode/backend docs:schema:check`: passed; persistence
  table documentation is up to date.
- `pnpm --filter @componode/backend docs:sidebar:check`: passed; all docs
  pages are linked from the site chrome.
- `pnpm --filter @componode/backend docs:oracle:check`: passed; no docs drift
  detected.

The first full-validation attempt exposed that spec 113 was missing from the
roadmap oracle. The roadmap was updated in the same branch and the final
sequence above passed end to end.

## Boundary inspection

- `.github/workflows/codeql.yml`, Playwright retry config, both shard-count
  JSON files, `docker-compose.yml`, `docs/openapi.yaml`, and `pnpm-lock.yaml`
  are unchanged relative to `main`.
- Working-tree inspection found no `packages/`, importer, schema/migration,
  public API, deployment runtime, or `docs/importers/` changes.
- Neither `ci.yml` nor `codeql.yml` contains a `paths:` filter.
- CodeQL remains a two-entry `javascript-typescript`/`actions` matrix with no
  job- or step-level change-classification gate.
- Required check names, aggregate evaluation, retry counts, shard counts,
  backend test inventory, release gates, and the spec-111 dependency-audit
  policy are unchanged.
- The unrelated untracked `.devin/sec-review_OLD/` archive remains outside the
  implementation and will not be committed.

## Honest boundaries and unmeasured effects

- **Proven locally/deterministically:** path classification precedence and
  aggregation, rename/delete visibility through `--no-renames`, fail-closed
  unavailable/empty/non-PR handling, base-unavailable bootstrap identity,
  evidence rollup/comparison semantics, schema validation, and structural
  workflow prohibitions/topology.
- **Branch bootstrap CI evidence:** the first implementation PR is expected
  to emit constant `full/base-unavailable` classification because `main` does
  not yet contain `scripts/ci/classify-change.mjs`. That evidence proves the
  fallback path only; it must not be interpreted as proof that real inert/docs
  base-branch classification works in steady state.
- **Post-merge steady-state evidence:** real `base-branch` classifier
  execution and accumulated comparisons remain pending until this
  implementation exists on the target branch and subsequent PRs run.
- **Evidence-writer trust boundary:** the aggregate evidence writer runs in
  the pull-request workflow context and is not independent tamper-proof
  attestation against workflow or writer modification. The base-branch trust
  boundary applies to classifier logic because the classifier cannot judge
  itself; accumulated evidence remains maintainer-reviewed observational data.
- **Runner-minute and wall-clock effects:** unmeasured and unrealized in this
  spec because enforcement is inactive. Change classification skips no
  validation work; every lane that ran before this feature still runs under
  the same pre-existing dependency-audit and event rules. This branch
  intentionally produces no CI latency or runner-minute savings.
- **Enforcement:** remains out of scope until the ADR-141 observation period
  and a separate later decision/spec.
