# Contract: Change Classifier

**Spec**: [../spec.md](../spec.md)
**Data model**: [../data-model.md](../data-model.md)

This is an internal repository automation contract, not a product HTTP API;
`docs/openapi.yaml` is unaffected.

## `scripts/ci/classify-change.mjs`

The classifier is one dependency-free `.mjs` file. It exports pure functions
for `node:test` coverage and provides the workflow CLI.

### CLI shape

```bash
node scripts/ci/classify-change.mjs \
  --event-name pull_request \
  --base-sha <base-commit> \
  --head-sha <head-commit> \
  --output change-classification/classification.json
```

`--base-sha` and `--head-sha` are required only for `pull_request`. `--output`
is optional in local use; workflow integration always provides it.

### Diff behavior

For pull requests the CLI invokes git as:

```text
git diff --no-renames --name-only <base>...<head>
```

Rules:

- rename detection is disabled so old and new paths remain visible
- diff failure, malformed revisions, empty output, or unreadable output fails
  closed to `overall_class: full`
- push/schedule/dispatch events do not diff; they produce full/not-applicable
  evidence because non-PR validation always runs everything
- the CLI never prints secrets; it reports paths, rule ids, reasons, and run
  identity only

### File classification rules

Normalize only leading `./` and `\` separators. Do not case-fold.

Inert rules, evaluated first:

| Rule id | Path input |
|---|---|
| `inert-prefix` | `researches/`, `specs/`, `.specify/`, `.agents/`, `.claude/`, `.devin/`, `.changeset/` |
| `inert-file` | `AGENTS.md`, `CLAUDE.md`, `LICENSE`, `.gitignore` |

Docs rules, evaluated after inert:

| Rule id | Path input |
|---|---|
| `docs-prefix` | `docs/`, `docs-site/` |
| `docs-file` | `.env.example`, `docker-compose.yml` |
| `root-markdown` | any root-level `*.md` not already inert |

Everything else:

| Rule id | Path input |
|---|---|
| `unmatched-full` | every unmatched path |

### Pull-request aggregation

```text
if input invalid/unavailable/empty       => full
else if any file.class == full           => full
else if any file.class == docs           => docs
else                                     => inert
```

Stable reasons include at least:

- `inert-only`
- `docs-surface-changed`
- `full-validation-path`
- `diff-unavailable`
- `empty-diff-unavailable`
- `non-pull-request-event`
- `base-classifier-unavailable`

Implementations may add more specific reason detail fields, but these reason
strings are contract-stable for tests and reviewers.

### Lane decision matrix

The artifact always includes the complete future-enforcement matrix. Decisions
are predictions only; report-only mode never executes them.

| Lane/capability | Scope | inert | docs | full |
|---|---|---|---|---|
| `ci-config` | control | always-run | always-run | always-run |
| `release-version-guard` | control | always-run | always-run | always-run |
| `dependency-review` | control | always-run | always-run | always-run |
| `aggregate-checks` | control | always-run | always-run | always-run |
| `dependency-audit` | independent | independent | independent | independent |
| `ci-topology-validation` | validation | skip | skip | run |
| `ci-script-tests` | validation | skip | skip | run |
| `static-lint` | validation | skip | skip | run |
| `static-typecheck` | validation | skip | skip | run |
| `dependency-build` | validation | skip | run | run |
| `docs-validation` | validation | skip | run | run |
| `docs-build` | validation | skip | run | run |
| `unit-tests-docs-readers` | validation | skip | run | run |
| `unit-tests-other` | validation | skip | skip | run |
| `backend-integration` | validation | skip | skip | run |
| `e2e-desktop` | validation | skip | skip | run |
| `e2e-browser-smoke` | validation | skip | skip | run |
| `codeql-javascript-typescript` | validation | skip | skip | run |
| `codeql-actions` | validation | skip | skip | run |

`dependency-audit` is independent because ADR-141 Amendment 1 and spec 111 own
its metadata/event behavior. This feature must not replace or widen that
policy.

### Output artifact

With `--output`, the CLI writes schema-version-1 `change-classification` JSON
as described in `data-model.md`. Required top-level fields:

```text
schema_version
kind
enforcement_mode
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
classifier_source
diff_status
overall_class
reason
files
lane_decisions
generated_at
```

The workflow may set identity environment variables. Missing optional identity
uses explicit `null`/`local` values rather than omitting fields. Pull-request
classification without an explicit trusted `CHANGE_CLASSIFIER_SOURCE` is
`local`; only base-branch extraction may claim `base-branch` provenance.

### Human summary

When `GITHUB_STEP_SUMMARY` is set, the CLI appends a concise Markdown summary
containing:

- overall class and reason
- enforcement mode (`report-only`)
- per-class file counts
- lane decision counts or table
- explicit statement that no validation was skipped by this report

### Exit behavior

- malformed CLI invocation exits nonzero
- diff/classification input failures do **not** exit nonzero when an output
  report can be written; they produce full/fail-closed evidence
- output write failure exits nonzero because durable evidence is part of the
  feature contract

## Base-branch trust contract

In pull-request workflow runs:

1. fetch the base branch ref with enough history for the merge base
2. extract `scripts/ci/classify-change.mjs` from `origin/<base-ref>` using
   `git show`
3. execute that temporary `.mjs` copy
4. extract `scripts/ci/write-change-classification-bootstrap.mjs` from
   `origin/<base-ref>` when available
5. if classifier extraction fails, the extracted classifier exits nonzero, or it
   leaves no usable classification output, execute the extracted base-branch
   bootstrap writer when available. The bootstrap emits only constant full
   evidence with `classifier_source: base-unavailable` and
   `reason: base-classifier-unavailable`
6. use the checkout bootstrap writer only when the base branch does not yet
   contain one, which is the documented first-implementation/transitional case

The workflow must not execute the pull request's copy as the classifier in
steady state. The bootstrap writer is not a classifier: it has no path input,
no diff behavior, and only serializes constant full/unavailable report-only
evidence with the contract lane matrix. In steady state the bootstrap writer is
also base-branch extracted when available; like every workflow step, this remains
maintainer-reviewed workflow behavior rather than independent attestation against
a pull request that modifies the workflow itself.
