# Research: Change-Based Skipping

**Date**: 2027-01-02
**Spec**: [spec.md](spec.md)

This file resolves the implementation choices needed by the plan. The ratified
product/CI research remains `researches/ci-path-aware-and-speed_research.md`;
this document records repository verification and design decisions specific to
the report-only implementation.

## Baseline facts accepted from ADR-141 and the CI research

- Start report-only with only two narrow change classes: **inert** and
  **docs**. Everything else is full validation.
- Unmatched paths, pushes, scheduled runs, and unknown diff state run
  everything.
- The docs class still needs dependency build output, docs checks/builds, and
  the tests that read `docs/`.
- Required check names and rulesets stay unchanged. Required workflows must
  not use workflow-level `paths` filters.
- Aggregates stay fail-closed; future enforcement may accept `skipped` only
  when change detection succeeded and declared that lane unnecessary.
- The classifier cannot judge itself. Pull-request runs execute the base
  branch's copy and diff with `--no-renames` after fetching enough history.
- Enforcement is separate and requires evidence from 30 PRs in which nothing
  that would have been skipped failed because of the PR.
- ADR-141 Amendment 1's dependency-audit behavior is already implemented in
  spec 111. It is independent supply-chain evidence, not implementation of
  broader test skipping.

## Decision 1: the path classes use exact conservative rules

**Decision**: Implement three file-level outcomes: `inert`, `docs`, and
`full`. `full` is the conservative outcome for every unmatched path rather
than a third ratified skip class.

Exact inert inputs:

```text
researches/
specs/
.specify/
.agents/
.claude/
.devin/
.changeset/
AGENTS.md
CLAUDE.md
LICENSE
.gitignore
```

Exact docs inputs, after inert precedence:

```text
docs/
docs-site/
root-level *.md
.env.example
docker-compose.yml
```

Every other path is `full`.

**Rationale**: These are the only surfaces ratified for the initial evidence
phase. Encoding exact lists makes local tests and reviews objective while the
`full` default prevents unreviewed surfaces from narrowing validation.

**Alternatives considered**:

- Implementing all research classes (repo automation, e2e harness, package
  tests, frontend, image): rejected because ADR-141 explicitly defers them.
- Treating `docker-compose.yml` as full because it is deployment-relevant:
  rejected for this phase because the ratified research table explicitly put
  it in the docs class. Enforcement remains blocked until evidence exists;
  any class correction is a later ADR-level decision, not silent implementation
  drift.

## Decision 2: pull-request aggregation is a simple conservative lattice

**Decision**: A pull request is:

1. `full` when any file is `full`, when input is missing/malformed/empty, or
   when the diff cannot be established;
2. otherwise `docs` when any file is `docs`;
3. otherwise `inert` for a non-empty all-inert set.

**Rationale**: This is the smallest rule that matches the research's union
semantics for the two initial classes. Mixed inert+docs changes need docs
work; any unrecognized input erases all narrowing.

**Alternatives considered**: exposing per-file lane unions without a single
overall class was rejected because maintainers need one obvious prediction and
the 30-PR evidence count needs a stable unit of comparison.

## Decision 3: one self-contained classifier script is the base-branch trust boundary

**Decision**: Implement the classifier as one dependency-free
`scripts/ci/classify-change.mjs` module that exports pure functions for tests
and also has a CLI. The workflow copies exactly this one file out of the base
branch with `git show` into a temporary `.mjs` path and executes that copy.

**Rationale**: A multi-file module cannot be reconstructed faithfully from a
base branch with one `git show`. A single dependency-free file preserves the
ADR-141 rule that a pull request cannot edit the classifier and thereby judge
itself.

**Evidence**: The spec-111 dependency detector already uses this pattern in
`ci-config`: fetch the base ref, `git show` the script into a temp file, and
fail closed when unavailable. Reusing the pattern keeps workflow behavior
consistent and reviewable.

**Alternatives considered**:

- A compiled or bundled classifier: rejected as unnecessary build complexity.
- A shared library plus wrapper: rejected because base-branch extraction would
  need multiple files or a bundle step.
- Trusting the head copy in report-only mode: rejected for steady state because
  it normalizes the exact self-judgment pattern ADR-141 forbids.

## Decision 4: the bootstrap fallback is constant full evidence

**Decision**: The first implementation pull request cannot load a base-branch
classifier because `main` does not contain it yet. In that case the workflow
must still emit a valid report-only artifact whose overall class is `full`,
whose reason is `base-classifier-unavailable`, and whose per-file list is
empty/unavailable. The fallback is a separate constant bootstrap writer,
`scripts/ci/write-change-classification-bootstrap.mjs`, not a head-copy
classification. The writer has one fixed output shape: full/unavailable
report-only evidence with the contract lane matrix.

**Rationale**: This satisfies the spec's fail-closed bootstrap assumption while
still leaving durable evidence that explains why the first run has no real
classification. It avoids trusting a classifier supplied by the pull request.

**Alternatives considered**: omitting the artifact on the bootstrap run was
rejected because missing evidence is harder to distinguish from automation
failure. Running the head copy anyway was rejected because it weakens the
trust-boundary habit even though report-only mode has no enforcement effect.

## Decision 5: prediction and execution remain physically separate

**Decision**: `ci-config` emits classification evidence and a human summary,
but no validation job, validation step, matrix, retry, shard, or required check
consumes the classification in an `if` condition. The artifact is downloaded
only by aggregate evidence-reporting steps after validation evaluation.

**Rationale**: This is the strongest local proof of report-only behavior.
Structural validators can scan the workflow and fail if classification outputs
influence execution.

**Alternatives considered**: pre-wiring disabled enforcement conditions was
rejected because dead enforcement logic invites accidental activation and makes
the report-only invariant harder to prove.

## Decision 6: use a granular capability matrix plus job-level evidence rollups

**Decision**: The classifier emits future-enforcement decisions for granular
validation capabilities, then evidence reporting rolls those capabilities up
to existing job-level lanes for comparison with actual `needs.*.result`
values.

Granular capabilities:

```text
ci-topology-validation
ci-script-tests
static-lint
static-typecheck
dependency-build
docs-validation
docs-build
unit-tests-docs-readers
unit-tests-other
backend-integration
e2e-desktop
e2e-browser-smoke
codeql-javascript-typescript
codeql-actions
```

Control/required-reporting lanes are `ci-config`, `release-version-guard`,
`dependency-review`, and aggregate checks. Dependency audit is `independent`
because spec 111 already owns its metadata/event policy.

Future-enforcement decision matrix:

| Capability | inert | docs | full |
|---|---|---|---|
| ci-topology-validation | skip | skip | run |
| ci-script-tests | skip | skip | run |
| static-lint | skip | skip | run |
| static-typecheck | skip | skip | run |
| dependency-build | skip | run | run |
| docs-validation | skip | run | run |
| docs-build | skip | run | run |
| unit-tests-docs-readers | skip | run | run |
| unit-tests-other | skip | skip | run |
| backend-integration | skip | skip | run |
| e2e-desktop | skip | skip | run |
| e2e-browser-smoke | skip | skip | run |
| codeql-javascript-typescript | skip | skip | run |
| codeql-actions | skip | skip | run |

Job rollups:

- `static-build-docs` is `skip` for inert, `partial` for docs, `run` for full.
- `unit-tests` is `skip` for inert, `partial` for docs, `run` for full.
- backend integration, e2e lanes, and CodeQL lanes directly mirror their
  capabilities.
- control lanes are always-run; dependency audit remains independent.

**Rationale**: The granular matrix documents the actual ADR-141 docs contract;
the job rollup acknowledges that current workflow evidence is job-scoped. A
`partial` job failure cannot be attributed automatically to the exact internal
step, so it is indeterminate rather than falsely counted safe or unsafe.

**Alternatives considered**: splitting `static-build-docs` or changing unit
test topology just for reporting was rejected because report-only must not
change validation topology. Capturing every step outcome in the workflow was
rejected as invasive instrumentation; the 30-PR review can manually inspect
the small number of indeterminate partial-lane failures.

## Decision 7: evidence is written by the existing aggregate jobs

**Decision**: `check` writes `change-skipping-evidence-check` and `e2e` writes
`change-skipping-evidence-e2e`. Both jobs download the `change-classification`
artifact after their normal fail-closed evaluation, invoke
`scripts/ci/write-change-skipping-evidence.mjs` with explicit
`needs.*.result` values, and upload a durable JSON artifact. Evidence steps use
`if: always()` so a validation failure does not suppress evidence.

**Rationale**: The aggregate jobs already know lane outcomes and already run
after validation. Keeping evidence there avoids touching every validation job
and avoids making lane execution depend on reporting.

**Alternatives considered**:

- Writing evidence in every validation job: rejected because it duplicates
  artifact plumbing and does not know aggregate outcomes.
- A separate final workflow: rejected because workflow-run completion triggers
  and permissions add complexity beyond the report-only need.
- Only relying on GitHub's UI/API: rejected because durable checked-in-schema
  artifacts make the 30-PR evidence review easier and less manual.

## Decision 8: CodeQL remains native required-check evidence in this phase

**Decision**: The classification artifact includes predicted decisions for
`codeql-javascript-typescript` and `codeql-actions`, but this feature does not
modify `codeql.yml` or duplicate its outcomes into artifacts. Actual CodeQL
outcomes remain the native required `Analyze (...)` checks for the same pull
request/head SHA. Their rows use `external-required-check` as the outcome
source; because outcomes are not duplicated into the artifact, future-skippable
CodeQL predictions compare as `not-collected`, while full-validation `run`
predictions remain `not-applicable` under the comparison matrix.

**Rationale**: Report-only scope does not need to alter CodeQL topology, and
ADR-141 only requires that future enforcement gate it at step level. Adding a
classification job dependency inside `codeql.yml` would risk required-check
reporting shape; duplicating classification inside each matrix job would be
unnecessary complexity.

**Alternatives considered**: adding a CodeQL preflight job was rejected because
a failed evidence preflight could skip or distort required matrix reporting.
Adding outcome artifact plumbing to each matrix job was deferred as optional
future evidence polish, not required for the first report-only loop.

## Decision 9: artifact failure must not mask validation failure

**Decision**: Normal evaluation remains the first mutating/failing step in
aggregate jobs. Evidence download/write/upload runs afterward with
`if: always()`. Download uses `continue-on-error` so a missing bootstrap or
expired artifact yields explicit `classification-missing` evidence instead of
preventing evaluation. A malformed writer invocation or missing output remains
a job failure because evidence generation is part of this feature's contract.

**Rationale**: Validation failure stays visible and evidence failure is explicit.
This follows the existing timing-artifact pattern while avoiding a dependency
of correctness evaluation on observability.

**Alternatives considered**: best-effort evidence that never fails was rejected
because silent evidence drift would undermine the 30-PR enforcement decision.

## Decision 10: structural validators are part of the same change

**Decision**: `validate-ci-speed-config.mjs` gains report-only assertions that
prove:

- the classifier script exists and is invoked by `ci-config`;
- pull-request classification extracts the base-branch copy with sufficient
  history;
- the diff helper uses `--no-renames`;
- the bootstrap fallback is constant full/base-unavailable evidence;
- classification artifacts are uploaded and aggregate evidence artifacts are
  written;
- no validation job/step condition consumes classification outputs;
- required check names, matrix shape, aggregate evaluation, retry counts, and
  dependency-audit gating remain unchanged;
- CodeQL has no workflow-level path filter and no job-level skip condition.

**Rationale**: The risky part of this feature is workflow topology, not just
path matching. Local structural oracles are the repository's established way
to test GitHub Actions behavior that cannot fully exercise itself before
merge.

**Alternatives considered**: relying on PR CI observation alone was rejected
because the first PR is exactly the bootstrap case where real base-branch
classification cannot run.

## Decision 11: path normalization is narrow and conservative

**Decision**: Normalize leading `./` and Windows-style `\` separators to `/`.
Do not case-fold. Preserve the input order in per-file evidence.

**Rationale**: Git paths are case-sensitive on the Linux validation runners;
case-folding could incorrectly classify a validation-relevant `Docs/` or
`SPECS/` path as harmless. Separator normalization only makes tests and
platform-generated fixtures deterministic.

## Decision 12: no runtime or product documentation regeneration is expected

**Decision**: This feature changes repository automation and docs only. It
must not edit `packages/**` source, public API surfaces, importer manifests,
schemas, migrations, frontend code, or deployment runtime files. Docs updates
are limited to contributor/CI operator explanations and ADR/roadmap fidelity.

**Rationale**: This keeps the intelligent verification surface small and makes
any product-looking diff an immediate review anomaly.
