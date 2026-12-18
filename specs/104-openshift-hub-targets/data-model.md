# Data Model: Hub-Managed OpenShift Targets

## `docker_targets` (extended; name historical, ADR-122)

| Column | Type | Change |
|---|---|---|
| `kind` | text NOT NULL DEFAULT `'DOCKER'`, CHECK IN (`HUB_TARGET_KINDS`) | **new** (migration 041); existing rows backfill to `DOCKER` |
| `profile` | jsonb | for `OPENSHIFT`: strictly `{ "endpoint": "https://…" }` |
| others | — | unchanged (`id` UUIDv7, `targetId` unique, `label`, `description`, `enabled`, audit columns) |

`HUB_TARGET_KINDS = ["DOCKER","OPENSHIFT"]` lives in `packages/core` (CHECK is generated from it, no native enum). Index: `docker_targets_kind_idx (kind)`. Down-migration fails safely while `OPENSHIFT` rows exist, then drops column and index.

**Validation**: `targetId` 1–200 trimmed chars; `label` 1–100; `description` ≤1000; OpenShift `endpoint` https, no userinfo/query/fragment, ≤2048 chars. Kind and route immutable; only `label`/`description` patchable.

**State**: `enabled` true ⇄ false. Disable cancels active Hub runs/tests (`cancelReason = TARGET_DISABLED`).

## `importer_configs.scope` (OpenShift)

| Key | Rule |
|---|---|
| `endpoint` | now optional |
| `targetId` | new, optional, string 1–200; exactly one of `endpoint`/`targetId` |

Reference integrity is enforced in the service (as Docker): save-time checks target exists, enabled, `kind = OPENSHIFT`, credential coverage of `token`. Delete is blocked with `409 TARGET_IN_USE` via a scope-key query (`importerName = 'openshift'`).

Agent-bound OpenShift configs may not carry `targetId` (`400 VALIDATION_FAILED`); switching executor clears `targetId` and credential selections.

## Audit

`entityType: openshift_target`; actions `created|updated|enabled|disabled|deleted|tested`; changes = `{ targetId, label, profile }` (+ `ok`/`error` for `tested`). No secret material.

## Relationships

`importer_configs (scope.targetId) → docker_targets.targetId` (soft reference by selector, existing pattern); `import_runs.cancelReason` unchanged.
