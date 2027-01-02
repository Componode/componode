# Contract: Report-Only Evidence and Workflow Integration

**Spec**: [../spec.md](../spec.md)
**Classifier contract**: [change-classifier.md](change-classifier.md)
**Data model**: [../data-model.md](../data-model.md)

These are internal GitHub Actions/repository automation contracts. They do not
alter product APIs, release gates, required check names, or rulesets.

## Artifact inventory

| Artifact | Producer | Contents |
|---|---|---|
| `change-classification` | `ci-config` | schema-version-1 classification JSON |
| `change-skipping-evidence-check` | aggregate `check` | schema-version-1 evidence for check-scope lanes |
| `change-skipping-evidence-e2e` | aggregate `e2e` | schema-version-1 evidence for e2e-scope lanes |

Artifacts use the existing SHA-pinned upload/download artifact actions and a
short retention consistent with CI timing artifacts.

## `ci-config` integration contract

`ci-config` continues to emit existing matrix and dependency-audit outputs.
It additionally:

1. checks out with `fetch-depth: 0`
2. resolves the base-branch classifier for pull requests as described in the
   classifier contract
3. runs classification for every event, with non-PR events represented as
   full/not-applicable report-only evidence
4. writes `change-classification/classification.json`
5. uploads it as `change-classification` with `if: always()` so cancellation after
   classification does not silently omit already-produced durable evidence
6. appends the human summary to `GITHUB_STEP_SUMMARY`

Classification must not appear in any validation job/step `if` expression.
The only permitted consumers are evidence download/write steps in aggregate
jobs.

## Aggregate evidence writer

### `scripts/ci/write-change-skipping-evidence.mjs`

CLI shape:

```bash
node scripts/ci/write-change-skipping-evidence.mjs \
  --classification change-classification-download/classification.json \
  --scope check \
  --output change-evidence/check.json \
  --outcome ci-config=success \
  --outcome release-version-guard=success \
  --outcome static-build-docs=success \
  --outcome unit-tests=success \
  --outcome backend-integration=success
```

Rules:

- `--scope` is `check` or `e2e`
- repeated `--outcome <lane>=<result>` supplies actual job results
- missing classification still produces an output artifact with
  `classification_status: missing` when invocation is otherwise valid
- malformed classification JSON produces `classification_status: invalid`
- malformed CLI invocation exits nonzero
- output write failure exits nonzero
- the writer appends a concise human summary when `GITHUB_STEP_SUMMARY` is set
- aggregate workflow invocation supplies `CHANGE_PR_NUMBER`, `CHANGE_BASE_REF`,
  `CHANGE_HEAD_REF`, `CHANGE_BASE_SHA`, and `CHANGE_HEAD_SHA` so missing or
  invalid classification still produces evidence with pull-request/revision
  fallback identity

### Trust boundary

The evidence writer executes in the aggregate job's pull-request workflow
context. Unlike the classifier, it is not a base-branch trust boundary and is
not tamper-proof against a pull request that also modifies the workflow or
writer. The base-branch requirement is specific to classifier logic because
the classifier cannot judge itself. Evidence artifacts are maintainer-reviewed
observational inputs to the future enforcement decision, not independent
attestation; any workflow or evidence-writer modification is a full-validation
change requiring explicit review.

### Check scope lanes

`check` evidence collects:

- `ci-config`
- `release-version-guard`
- `static-build-docs`
- `unit-tests`
- `backend-integration`

It may also include explicit not-collected rows for external required checks
such as dependency-review and both CodeQL analyses.

### E2E scope lanes

`e2e` evidence collects:

- `ci-config`
- `e2e-desktop`
- `e2e-browser-smoke`

### Job rollup mapping

Granular capabilities roll up to current job lanes as follows:

| Job lane | Capabilities |
|---|---|
| `static-build-docs` | `ci-topology-validation`, `ci-script-tests`, `static-lint`, `static-typecheck`, `dependency-build`, `docs-validation`, `docs-build` |
| `unit-tests` | `unit-tests-docs-readers`, `unit-tests-other` |
| `backend-integration` | `backend-integration` |
| `e2e-desktop` | `e2e-desktop` |
| `e2e-browser-smoke` | `e2e-browser-smoke` |

Rollup logic:

- all validation capabilities `run` => `run`
- all validation capabilities `skip` => `skip`
- mixed run/skip capabilities => `partial`
- control lanes => `always-run`
- independent lanes => `independent`

Therefore:

| Job lane | inert | docs | full |
|---|---|---|---|
| `static-build-docs` | skip | partial | run |
| `unit-tests` | skip | partial | run |
| `backend-integration` | skip | skip | run |
| `e2e-desktop` | skip | skip | run |
| `e2e-browser-smoke` | skip | skip | run |

## Evidence JSON contract

The writer emits schema-version-1 `change-skipping-evidence` JSON as described
in `data-model.md`. Required top-level fields:

```text
schema_version
kind
enforcement_mode
evidence_scope
event_name
workflow
run_id
run_attempt
repository
pr_number
base_ref
head_ref
base_sha
head_sha
classification_status
overall_class
outcomes
unsafe_count
indeterminate_count
generated_at
```

When classification is missing or invalid, identity fields fall back to the
writer's workflow environment and `overall_class` is `null`.

## Comparison contract

| Predicted decision | Actual result | Comparison |
|---|---|---|
| `skip` | `success` | `safe` |
| `skip` | `failure` | `unsafe` |
| `skip` | `cancelled` | `indeterminate` |
| `skip` | missing/other | `not-collected` or `indeterminate` with reason |
| `partial` | `failure` | `indeterminate` |
| `partial` | `success` | `safe` only in the weak job-level sense that no partial component failed |
| `run`/`always-run` | any | `not-applicable` |
| `independent` | any | `not-applicable` |
| unknown/missing | any | `not-collected` |

A partial static/unit failure is deliberately not counted as safe or unsafe:
current job-level outcomes cannot prove whether the failing step would have
been kept under docs enforcement. The 30-PR reviewer must manually attribute
those failures.

## Workflow ordering contract

Aggregate jobs preserve normal fail-closed evaluation first:

1. evaluate required fan-out results using the existing `evaluate-check.mjs`
2. download `change-classification` with evidence-only permissions and
   `if: always()`
3. write evidence with explicit `needs.*.result` values and `if: always()`
4. upload evidence artifact with `if: always()`

Because steps after a failure require explicit `if: always()`, validation
failure does not suppress evidence. Evaluation remains independent of artifact
generation.

Artifact download may use `continue-on-error` so missing bootstrap evidence is
represented as `classification_status: missing` instead of preventing the
writer from running. Upload uses `if-no-files-found: error`, consistent with
the existing timing artifact contract.

## Report-only prohibitions

The workflow diff must not introduce:

- workflow-level `paths` filters in `ci.yml` or `codeql.yml`
- job-level skipping controlled by classification
- step-level validation skipping controlled by classification
- matrix mutation controlled by classification
- acceptance of `skipped` dependencies as success in aggregate evaluation
- changes to required check names, rulesets, retry counts, backend integration
  shard count, Playwright shard count, or test inventory
- any change to `codeql.yml` enforcement shape

## Human summary contract

The aggregate evidence summary states:

- classification status/overall class
- safe, unsafe, indeterminate, and not-collected counts
- explicit report-only reminder
- whether any unsafe prediction was observed

The summary never claims saved runner minutes or wall-clock time because all
validation still ran.
