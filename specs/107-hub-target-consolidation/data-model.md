# Data Model: Hub Target Registry Generalisation

## Table rename (migration 042, reversible)

| Before | After |
| --- | --- |
| `docker_targets` | `hub_targets` |
| `docker_targets_target_id_len` (CHECK) | `hub_targets_target_id_len` |
| `docker_targets_target_id_unique` (UNIQUE) | `hub_targets_target_id_unique` |
| `docker_targets_kind_check` (CHECK `kind` IN built-in kinds) | `hub_targets_kind_check` |
| `docker_targets_enabled_idx` | `hub_targets_enabled_idx` |
| `docker_targets_kind_idx` | `hub_targets_kind_idx` |

Columns, types and data are unchanged. `down` renames everything back.
Primary-key and any implicit constraint names are renamed only if they carry the old prefix (verified in the migration test against `pg_constraint`/`pg_indexes`).

## Kind registry entry (core, in-memory)

| Field | Rule |
| --- | --- |
| `kind` | UPPER_SNAKE, unique, matches the DB CHECK |
| `label` | display name |
| `importerName` | importer whose manifest declares `targetKind` = this kind and `targetProfileSchema` |
| `entityType` | audit type; built-ins `docker_target`, `openshift_target`; new kinds `<kind lowercased>_target` |
| `urlSlug` | built-ins `docker`, `openshift` (alias path `/<slug>-targets`) |
| `testRequiresConfig` | boolean |
| `capabilities.probe` | boolean |

## Manifest additions
- `targetAlternativeKey?: string` (OpenShift: `endpoint`); `targetKind` becomes `string`.

## Audit
No change to `entity_changes`; historic `docker_target` / `openshift_target` rows untouched.
