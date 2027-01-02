# Quickstart: Change-Based Skipping Validation

**Spec**: [spec.md](spec.md)
**Contracts**: [contracts/change-classifier.md](contracts/change-classifier.md), [contracts/report-only-evidence.md](contracts/report-only-evidence.md)

This guide is the local validation runbook. The feature changes repository
automation rather than product runtime behavior, so proof combines
infrastructure-adapted test-first coverage, structural workflow validators,
fixture artifact inspection, and honest evidence from the branch's normal CI
run.

## Prerequisites

```bash
pnpm install --frozen-lockfile
```

Docker is not required for the classifier/evidence unit tests. Full root build
and documentation checks remain part of final verification.

## 1. Red-first infrastructure tests

Before implementing the helpers, add and run the new tests:

```bash
pnpm test:ci-scripts
```

Expected red-first evidence:

- `change-classification.test.mjs` fails because
  `scripts/ci/classify-change.mjs` does not yet exist or does not yet satisfy
  the path/aggregation/CLI contract
- `change-skipping-evidence.test.mjs` fails because
  `scripts/ci/write-change-skipping-evidence.mjs` does not yet exist or does
  not yet satisfy the artifact schema/comparison contract
- bootstrap coverage fails because
  `scripts/ci/write-change-classification-bootstrap.mjs` does not yet emit the
  constant full/unavailable artifact contract
- the updated CI-speed validator fails because the workflow does not yet wire
  report-only classification/evidence artifacts

Capture the failing output in the implementation evidence before making the
tests pass.

## 2. Classifier behavior proof

After implementation:

```bash
pnpm test:ci-scripts
```

Expected classifier coverage includes:

- every canonical inert path prefix/file
- every canonical docs path prefix/file
- root Markdown precedence after explicit inert files
- unmatched paths defaulting to full
- inert+docs mixed input aggregating to docs
- any full input aggregating to full
- empty, missing, malformed, or diff-error input failing closed to full
- `--no-renames --name-only` diff arguments
- non-pull-request events producing full/not-applicable evidence
- Windows separator normalization without case folding

Also run direct local fixtures and inspect JSON:

```bash
node scripts/ci/classify-change.mjs \
  --event-name pull_request \
  --base-sha <40-char-sha> \
  --head-sha <40-char-sha> \
  --output /tmp/change-classification.json
```

Expected outcome: valid schema-version-1 JSON, `enforcement_mode: report-only`,
complete lane decisions, and a human summary when `GITHUB_STEP_SUMMARY` is set.

## 3. Evidence-writer behavior proof

Use fixture classification JSON and representative lane outcomes:

```bash
node scripts/ci/write-change-skipping-evidence.mjs \
  --classification /tmp/change-classification.json \
  --scope check \
  --output /tmp/change-evidence-check.json \
  --outcome ci-config=success \
  --outcome release-version-guard=success \
  --outcome static-build-docs=success \
  --outcome unit-tests=success \
  --outcome backend-integration=success
```

Expected outcome: valid schema-version-1 evidence containing copied identity,
`classification_status`, rolled-up predicted decisions, actual results,
comparison labels, unsafe/indeterminate counts, and a human summary when
`GITHUB_STEP_SUMMARY` is set.

Negative fixtures must prove:

- missing classification emits `classification_status: missing` rather than
  crashing before output generation
- malformed classification emits `classification_status: invalid`
- a skipped lane with actual `failure` is labeled `unsafe`
- a partial lane failure is `indeterminate`, not falsely safe or unsafe
- malformed CLI invocation exits nonzero

## 4. Structural workflow validators

```bash
node scripts/ci/validate-ci-speed-config.mjs
node scripts/ci/validate-quick-wins-config.mjs
node scripts/ci/validate-release-safety-config.mjs
bash scripts/validate-trunk-release-config.sh
```

Expected outcome: all pass. The updated CI-speed validator proves:

- `ci-config` extracts the base-branch classifier for pull requests
- checkout history is sufficient for merge-base diffs
- bootstrap unavailable-classifier evidence is constant full/report-only
- classification and evidence artifacts are uploaded with SHA-pinned actions
- aggregate evidence is written after normal fail-closed evaluation and uses
  `if: always()`
- no validation job/step condition consumes classification outputs
- required job names, matrices, retry counts, dependency-audit behavior, and
  aggregate fail-closed evaluation are unchanged
- `codeql.yml` remains unfiltered and ungated by classification

## 5. Documentation and fidelity checks

```bash
pnpm build
pnpm --filter @componode/backend docs:api:check
pnpm --filter @componode/backend docs:importers:check
pnpm --filter @componode/backend docs:schema:check
pnpm --filter @componode/backend docs:sidebar:check
pnpm --filter @componode/backend docs:oracle:check
```

Expected outcome: all pass. No package source should change, so intelligent
verification normally takes the root-build-only path plus these cheap docs
checks.

## 6. Branch CI evidence inspection

On the implementation PR, expect the bootstrap truth:

- because `main` does not yet contain the classifier, the workflow artifact
  reports `overall_class: full` with reason/classifier source
  `base-classifier-unavailable`
- all normal lanes still execute
- `change-skipping-evidence-check` and `change-skipping-evidence-e2e` exist
  and link the same workflow run/pull request to actual aggregate outcomes

Do not interpret the bootstrap artifact as proof that real inert/docs
classification works in GitHub Actions. That proof comes from local tests plus
post-merge PRs whose base branch contains the classifier.

## 7. Post-merge evidence review

After merge, use subsequent PRs to inspect real report-only predictions:

- research/spec-only PRs should predict inert behavior while still running all
  validation
- docs-only PRs should predict docs/partial behavior while still running all
  validation
- source/workflow/dependency/unrecognized changes should predict full
- any failure in a lane marked future-skip must be counted unsafe; partial
  static/unit failures are indeterminate until manually attributed

Enforcement is not authorized by this feature. Thirty clean observed PRs and a
separate later decision/spec are required before any skip is enabled.
