# Data Model: Change-Based Skipping

**Spec**: [spec.md](spec.md)
**Research**: [research.md](research.md)

This feature has no application database entities. Its data model is the
report-only classification and evidence schema exchanged between workflow
jobs. JSON field names use `snake_case`, matching the existing CI timing
artifacts.

## Entity: ChangedFileClassification

One row per path reported by the pull-request diff.

| Field | Type | Rule |
|---|---|---|
| `path` | string | Normalized repository-relative path; leading `./` removed and `\` converted to `/` |
| `class` | enum `inert`/`docs`/`full` | Exactly one deterministic class |
| `rule` | string | Stable machine-readable rule id such as `inert-prefix`, `docs-prefix`, `root-markdown`, `unmatched-full` |

Validation rules:

- Paths are never empty after normalization.
- Classification is case-sensitive apart from separator normalization.
- Duplicate input paths may remain duplicate evidence rows; aggregation is
  unaffected because classes are conservative.
- Rename/copy detection is disabled at diff construction, so old and new paths
  appear as independent rows when both are relevant.

## Entity: PullRequestClassification

The conservative aggregate for one workflow classification attempt.

| Field | Type | Rule |
|---|---|---|
| `schema_version` | integer | Constant `1` for this feature |
| `kind` | string | Constant `change-classification` |
| `enforcement_mode` | string | Constant `report-only` |
| `event_name` | string | GitHub event or `local` in local fixtures |
| `workflow` | string | Workflow name when available |
| `run_id` / `run_attempt` | string | GitHub run correlation identifiers |
| `repository` | string | `owner/repo` when available |
| `pr_number` | number/null | Pull request number when available |
| `base_ref` / `head_ref` | string/null | Ref correlation when available |
| `base_sha` / `head_sha` | string/null | Exact comparison revisions when available |
| `classifier_source` | enum | `base-branch`, `base-unavailable`, or `not-pull-request` |
| `diff_status` | enum | `ok`, `unavailable`, or `not-applicable` |
| `overall_class` | enum `inert`/`docs`/`full` | Conservative aggregate |
| `reason` | string | Stable machine-readable reason |
| `files` | ChangedFileClassification[] | Empty when diff unavailable/not applicable |
| `lane_decisions` | PredictedLaneDecision[] | Complete granular capability matrix |
| `generated_at` | ISO timestamp | Report generation time |

Aggregation invariants:

```text
if input invalid/unavailable/empty       => full
else if any file.class == full           => full
else if any file.class == docs           => docs
else                                     => inert
```

## Entity: PredictedLaneDecision

One future-enforcement prediction for a granular validation capability or an
always-present/independent control lane.

| Field | Type | Rule |
|---|---|---|
| `lane` | string | Stable capability/control identifier |
| `decision` | enum | `run`, `skip`, `always-run`, or `independent`; `partial` is not valid here because it is a job-rollup result, not a granular capability decision |
| `scope` | enum | `validation`, `control`, or `independent` |
| `job_lane` | string/null | Existing job lane used for evidence rollup when applicable |
| `reason` | string | Short stable explanation |

Decision meanings:

- `run`: future enforcement would run the capability.
- `skip`: future enforcement would skip the capability.
- `always-run`: control/required-reporting presence is never skipped by change
  classification.
- `independent`: another ratified policy owns the decision; currently this is
  production dependency audit.

## Entity: EvidenceLaneOutcome

One comparison row in aggregate evidence.

| Field | Type | Rule |
|---|---|---|
| `lane` | string | Existing job/control lane identifier |
| `predicted_decision` | enum | Rolled-up `run`/`skip`/`partial`/`always-run`/`independent`/`unknown` |
| `actual_result` | string/null | GitHub `needs.*.result` value when collected |
| `outcome_source` | enum | `aggregate-needs`, `external-required-check`, `not-collected`, or `classification-missing` |
| `comparison` | enum | `safe`, `unsafe`, `indeterminate`, `not-applicable`, or `not-collected` |
| `reason` | string | Stable machine-readable explanation |

`partial` is valid only in this rolled-up evidence field: the existing job contains
both run and skip capabilities, so a job-level outcome cannot attribute failures
internally.

Comparison rules:

- `skip + failure` => `unsafe`
- `skip + success` => `safe`
- `skip + cancelled` or missing => `indeterminate`/`not-collected`
- `partial + failure` => `indeterminate` because current job-level outcomes
  cannot prove which internal capability failed
- `run` or `always-run` outcomes => `not-applicable` because the lane would not
  have been skipped
- `independent` => `not-applicable` because change-based test skipping does
  not own that decision

## Entity: ReportOnlyEvidenceRecord

The machine-readable artifact emitted by each aggregate scope.

| Field | Type | Rule |
|---|---|---|
| `schema_version` | integer | Constant `1` |
| `kind` | string | Constant `change-skipping-evidence` |
| `enforcement_mode` | string | Constant `report-only` |
| `evidence_scope` | enum | `check` or `e2e` for this feature |
| identity fields | same as classification | Copied when classification exists; otherwise workflow env identity |
| `classification_status` | enum | `available`, `missing`, or `invalid` |
| `overall_class` | enum/null | Copied classification result when valid |
| `outcomes` | EvidenceLaneOutcome[] | One row per lane in scope plus explicitly not-collected external rows when useful |
| `unsafe_count` | integer | Count of rows whose comparison is `unsafe` |
| `indeterminate_count` | integer | Count of rows whose comparison is `indeterminate` |
| `generated_at` | ISO timestamp | Evidence generation time |

Invariants:

- Evidence never changes `enforcement_mode` away from `report-only` in this
  feature.
- Evidence may be incomplete, but incompleteness must be explicit.
- A validation failure must still produce evidence because aggregate evidence
  steps run with `if: always()` after evaluation.
- Artifact schema changes require validator/test updates in the same change.

## State transitions

There is no enforcement state machine in this feature. The only lifecycle is
evidence maturity:

```text
report-only evidence accumulation
  -> maintainer reviews 30 pull requests
  -> separate later enforcement decision/spec (out of scope here)
```

No artifact or workflow state in this feature can transition itself into
enforcement.
