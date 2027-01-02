# Implementation Plan: Change-Based Skipping

**Branch**: `113-change-based-skipping` | **Date**: 2027-01-02 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/113-change-based-skipping/spec.md`

## Summary

Implement the report-only phase of ADR-141 change-aware validation. Every CI
run receives a conservative changed-file classification; pull requests are
classified as inert, documentation-affecting, or full-validation using only
the two ratified initial classes. The workflow emits human-readable and
machine-readable predictions about what future enforcement *would* run or
skip, while every existing validation lane continues to execute exactly as it
does today.

The implementation has three coordinated slices:

1. **Classifier contract**: a dependency-free, self-contained
   `scripts/ci/classify-change.mjs` that classifies diff paths, aggregates
   them conservatively, emits schema-versioned JSON plus a GitHub step
   summary, and is test-covered before implementation.
2. **Workflow evidence plumbing**: `ci-config` executes the base branch's
   classifier for pull requests, falls back to constant full evidence when
   the base classifier is unavailable, uploads the classification artifact,
   and aggregate `check`/`e2e` jobs write comparison evidence after normal
   fail-closed evaluation. No validation lane consumes the classification.
3. **Guardrails and documentation**: new evidence-writer tests, updated
   CI-speed topology validators, contributor/operator documentation, ADR-141
   fidelity notes, and honest evidence that runner-minute savings are not yet
   realized because enforcement remains disabled.

The feature intentionally does not implement enforcement, broader research
classes, workflow `paths` filters, CodeQL gating, aggregate acceptance of
skipped dependencies, merge queues, test reduction, or dependency-audit
changes.

## Technical Context

**Language/Version**: Dependency-free Node.js 24 `.mjs` helpers and Node
built-in `node:test` tests; GitHub Actions YAML; Bash workflow glue; Markdown
documentation.

**Primary Dependencies**: Existing GitHub Actions hosted runners; existing
SHA-pinned `actions/checkout`, `actions/setup-node`, `actions/upload-artifact`,
and `actions/download-artifact`; git; the repository's existing
`scripts/ci/evaluate-check.mjs` aggregate contract. No new package dependency
is planned.

**Storage**: N/A for application data. Durable evidence is GitHub Actions
artifacts (`change-classification`, `change-skipping-evidence-check`, and
`change-skipping-evidence-e2e`) with schema documented in feature contracts.
No external observability system or database table is added.

**Testing**: Infrastructure-adapted test-first validation. Before
implementation, `node:test` tests cover classifier path mapping, aggregation,
fail-closed inputs, CLI behavior, lane matrix completeness, evidence rollup,
comparison outcomes, missing/invalid classification handling, and artifact
schema. Structural validators are updated and shown red before workflow edits.
No browser-visible product surface changes, so new product Playwright coverage
is not applicable; existing full CI/e2e coverage remains mandatory and
unreduced.

**Target Platform**: GitHub Actions `ubuntu-latest` hosted runners; Node.js 24
local automation; Windows-compatible local validation for repository scripts
where practical.

**Project Type**: Repository infrastructure / CI automation / validation
evidence. No application API, database schema, importer, frontend product, or
deployment runtime surface is expected to change.

**Performance Goals**: No runtime savings are claimed in this feature. The
goal is complete and comparable evidence collection with negligible workflow
overhead. Existing CI timing remains report-only and no wall-clock budget
becomes a correctness gate.

**Constraints**: Report-only mode; required check names (`check`, `e2e`,
dependency-review, both CodeQL `Analyze (...)` contexts), repository rulesets,
human merge authority, release gates, retry counts, test inventory, backend
and Playwright shard topology, and dependency-audit behavior remain unchanged.
Actions remain SHA-pinned. The classifier must execute from the base branch in
steady-state pull requests and diffs must use `--no-renames` with sufficient
history.

**Scale/Scope**: `scripts/ci/classify-change.mjs`,
`scripts/ci/write-change-skipping-evidence.mjs`,
`scripts/ci/write-change-classification-bootstrap.mjs`, two new CI-script test
files, `.github/workflows/ci.yml`, `scripts/ci/validate-ci-speed-config.mjs`,
`docs/branching-and-releasing.md`, `docs/contributing.md`,
`.github/ci/README.md`, ADR-141/index fidelity notes, and feature artifacts.
`codeql.yml` is inspected by validators but intentionally not modified.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Application | Verdict |
|-----------|-------------|---------|
| I. Single-organization/self-hosted | N/A — repository automation only; no tenant or SaaS surface. | PASS |
| II. Importer-first | N/A — importer contract and importer packages unchanged. | PASS |
| III. Two-level taxonomy | N/A — taxonomy unchanged. | PASS |
| IV. Environment-as-instance | N/A — catalog environment/model unchanged. | PASS |
| V. Factual vs. meaning layer | N/A — catalog graph and importer data contracts unchanged. | PASS |
| VI. Test-first | Adapted for infrastructure: pure classifier/evidence logic receives Node tests before implementation; workflow topology receives failing structural oracles before workflow edits. The changed surface is CI infrastructure rather than a product browser surface, so no new product journey spec is applicable. Existing full CI/e2e validation remains mandatory. | PASS (explicit adaptation) |
| VII. Observability | Adds structured non-secret classification/evidence artifacts and human summaries. It records enforcement mode, inputs, lane predictions, and outcomes without logging credentials. | PASS |
| Documentation rules | Contributor/CI operator documentation and ADR/roadmap fidelity update in the same change. No generated product documentation region is expected to change. | PASS |
| Dependency/supply-chain rules | No new package dependency. Artifact actions remain SHA-pinned. Dependency audit behavior from spec 111 is preserved and independent. | PASS |
| ADR fidelity | Implements ADR-141 report-only decisions 1-6 while explicitly preserving Amendment 1's separate audit policy. Does not implement enforcement or broader deferred classes. | PASS |

No violations requiring justification.

## Project Structure

### Documentation (this feature)

```text
specs/113-change-based-skipping/
├── plan.md                              # This file
├── research.md                          # Decision log and implementation facts
├── data-model.md                        # Classification/evidence entities and invariants
├── quickstart.md                        # Validation/evidence runbook
├── evidence.md                          # Final validation evidence and unmeasured boundaries
├── contracts/
│   ├── change-classifier.md             # Path/diff/CLI/lane-decision contract
│   └── report-only-evidence.md          # Artifact/workflow/evidence contract
└── tasks.md                             # (/speckit-tasks output)
```

### Source Code (repository root)

```text
.github/
├── workflows/
│   └── ci.yml                           # Report-only classification + evidence artifact plumbing
└── ci/
    └── README.md                        # Brief artifact/topology explanation

scripts/ci/
├── classify-change.mjs                  # Self-contained base-branch classifier
├── write-change-skipping-evidence.mjs   # Aggregate evidence writer
├── validate-ci-speed-config.mjs         # Updated report-only topology oracle
└── tests/
    ├── change-classification.test.mjs   # Path/aggregation/CLI/schema coverage
    └── change-skipping-evidence.test.mjs # Evidence schema/comparison coverage

docs/
├── branching-and-releasing.md           # CI operator report-only topology note
└── contributing.md                      # Contributor explanation that reports do not skip checks

researches/
├── adrs/ADR-141-change-aware-validation.md # Implementation note/back-pointer
└── architecture-decisions.md             # ADR index back-pointer
```

## Phase 0 Research Outcome

Research is complete in [research.md](research.md). Key resolved decisions:

1. Only exact inert/docs surfaces are classified narrowly; every unmatched
   path is full validation. `docker-compose.yml` remains in the docs class
   because that is the ratified research table, and enforcement is not enabled
   here.
2. Pull-request aggregation is conservative: any full path, invalid input, or
   unavailable/empty diff means full; otherwise any docs path means docs;
   otherwise a non-empty all-inert set means inert.
3. The classifier is one self-contained dependency-free script so the workflow
   can execute the base branch's exact copy with one `git show` extraction.
4. The first implementation PR is a bootstrap exception: because `main` has no
   classifier yet, the workflow emits constant full evidence with
   `base-classifier-unavailable`; it does not classify with the head copy.
5. Prediction and execution stay physically separate: validation jobs/steps do
   not consume classification outputs, and validators scan for accidental
   enforcement wiring.
6. The future-enforcement model uses granular capabilities, while evidence
   comparison rolls them up to existing job lanes. Docs-class static/unit
   lanes are therefore `partial`; partial failures are indeterminate rather
   than falsely safe or unsafe.
7. Aggregate `check`/`e2e` jobs write evidence after normal fail-closed
   evaluation using explicit `needs.*.result` values. Evidence steps run with
   `if: always()` so validation failures still leave evidence.
8. CodeQL predictions are included, but `codeql.yml` is not modified in this
   phase. Actual CodeQL outcomes remain native required checks correlated by
   pull request/head SHA rather than duplicated artifacts.
9. Validators must prove report-only workflow shape in the same change; PR CI
   alone cannot prove steady-state behavior because the first PR is the
   bootstrap case.

## Phase 1 Design

### Classifier design

`scripts/ci/classify-change.mjs` exports pure helpers for tests and exposes a
CLI:

```bash
node scripts/ci/classify-change.mjs \
  --event-name pull_request \
  --base-sha <sha> \
  --head-sha <sha> \
  --output change-classification/classification.json
```

The pull-request diff is exactly
`git diff --no-renames --name-only <base>...<head>`. Paths are normalized only
for leading `./` and Windows separators; case is preserved because git paths
are case-sensitive on the Linux validation runners.

Exact file rules are documented in
[contracts/change-classifier.md](contracts/change-classifier.md). The script
emits schema-version-1 JSON with stable identity fields, per-file classes,
overall class/reason, enforcement mode, and the complete lane decision matrix.
When `GITHUB_STEP_SUMMARY` is present it appends a compact table and states
that no validation was skipped.

Input failures are fail-closed but not workflow-fatal when a report can be
written: malformed/missing diffs produce `overall_class: full` and an explicit
reason. Malformed CLI invocation and output-write failures still exit nonzero.

### Base-branch trust design

`ci-config` already checks out with `fetch-depth: 0` for dependency diffing.
The new classification step follows the same trust pattern as the dependency
detector:

1. for pull requests, fetch `origin/<base-ref>`
2. extract `scripts/ci/classify-change.mjs` from that base ref into a temp
   `.mjs` file
3. execute the extracted copy against the pull-request diff
4. extract the constant bootstrap writer from the same base ref when available
5. if classifier extraction fails, classifier execution exits nonzero, or no
   usable classification output exists, run the extracted base-branch bootstrap
   writer when available; it emits `classifier_source: base-unavailable`,
   `diff_status: unavailable`, `overall_class: full`, and
   `reason: base-classifier-unavailable`
6. use the checkout bootstrap writer only in the first-implementation window
   where the base branch does not yet contain that writer

The bootstrap fallback does not use the pull request's classifier logic. The
writer cannot classify paths at all; it only serializes the fixed
full/unavailable evidence shape and the contract lane matrix. This
means the implementation PR itself reports full/unavailable, as documented in
the spec assumptions. Post-merge PRs use the base classifier copy and exercise
real classification; when bootstrap is needed, its writer is also extracted
from the base branch when available.

### Artifact and evidence design

`ci-config` writes `change-classification/classification.json` and uploads it
as artifact `change-classification`. Human output appears in the job summary.

Aggregate jobs keep normal correctness evaluation first. After
`evaluate-check.mjs` runs, each aggregate executes evidence steps with
`if: always()`:

1. download `change-classification` (download failure is allowed to continue
   so missing evidence can be represented explicitly)
2. invoke `scripts/ci/write-change-skipping-evidence.mjs` with explicit
   `needs.<job>.result` values
3. upload schema-versioned evidence JSON as
   `change-skipping-evidence-check` or `change-skipping-evidence-e2e`

The writer never needs GitHub API access. It copies classification identity,
rolls granular capability predictions up to existing job lanes, compares them
with actual job results, and labels each row `safe`, `unsafe`,
`indeterminate`, `not-applicable`, or `not-collected`. `skip + failure` is the
only automatic unsafe combination. `partial + failure` is indeterminate
because current job-level outcomes cannot identify whether the failing internal
step would have remained under docs enforcement.

Evidence artifacts never claim time saved. They exist to support the future
30-PR review required by ADR-141.

The evidence writer has a narrower trust boundary than the classifier. The
base-branch execution requirement applies to classifier logic because the
classifier cannot judge itself. Aggregate evidence writing runs in the same
pull-request-controlled workflow context as the rest of the workflow, so it is
not independent attestation against a pull request that also modifies the
workflow or writer. Evidence remains useful for maintainer-reviewed
observation; workflow or evidence-writer diffs are full-validation changes and
require explicit scrutiny during the observation period.

### Report-only topology design

No validation job, matrix, validation step, shard count, retry count, or
required check is conditioned on classification output. Specifically:

- existing lane job `if` conditions remain unchanged
- `backend-integration` and Playwright matrices remain generated exactly as
  before
- aggregate `evaluate-check.mjs` behavior remains strict success-only
- dependency-review remains independent
- dependency-audit gating remains the spec-111 metadata detector, not the new
  classifier
- `codeql.yml` is untouched; both matrix entries still initialize and analyze
- no workflow-level `paths` filter is added

The only new consumers of classification artifacts are evidence/reporting
steps in aggregate jobs. This separation is intentionally structural so the
validator can grep/parse for accidental enforcement.

### Validator and test design

New `node:test` files:

- `scripts/ci/tests/change-classification.test.mjs`
- `scripts/ci/tests/change-skipping-evidence.test.mjs`

They are written first and shown failing before implementation. Coverage
includes canonical mappings, mixed aggregation, empty/malformed input,
non-PR behavior, diff args, output schema, lane matrix completeness, evidence
schema, safe/unsafe/indeterminate comparisons, missing/invalid artifacts, and
CLI misuse.

`scripts/ci/validate-ci-speed-config.mjs` gains checks for:

- classifier/evidence script existence and workflow invocation
- base-branch extraction, full-history checkout, `--no-renames`, bootstrap
  fallback, artifact upload/download, and aggregate ordering
- absence of classification-controlled validation execution
- unchanged required job/aggregate/matrix/retry/audit contracts
- absence of CodeQL workflow path filters or classification gating
- SHA-pinned artifact actions

Existing quick-wins, release-safety, and trunk-release validators continue to
run unchanged unless their own asserted behavior is touched.

### Documentation and ADR fidelity design

Documentation updates are deliberately concise:

- `docs/branching-and-releasing.md` explains report-only classification,
  artifact meanings, bootstrap behavior, and the fact that all validation
  still runs.
- `docs/contributing.md` tells contributors that change-classification reports
  are informational and do not reduce required validation.
- `.github/ci/README.md` links the centralized CI config concept to the new
  evidence artifacts without duplicating schema details.
- ADR-141 receives an implementation note stating that only report-only
  evidence shipped; enforcement and broader classes remain deferred.
- `researches/architecture-decisions.md` receives the corresponding index
  back-pointer.
- `docs/roadmap.md` is updated only at ship time per the normal done criteria.

No product user-guide page is needed because there is no product-visible
feature.

## Post-Design Constitution Check

The design preserves importer, taxonomy, product-model, auth, API, runtime,
and documentation boundaries. It uses test-first infrastructure coverage,
adds structured observability evidence, introduces no dependencies, does not
skip validation, does not change required checks or release gates, and does
not implement enforcement before the ADR-required evidence exists.
Post-design verdict: **PASS**.

## Complexity Tracking

No constitution violations requiring justification.
