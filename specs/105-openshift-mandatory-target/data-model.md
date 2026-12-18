# Data Model: OpenShift Mandatory Hub-Managed Target

No schema change and no migration.

## Workspace setting
| Key | Type | Default | Stored in | Notes |
|---|---|---|---|---|
| `requireOpenshiftTarget` | boolean | `false` | `app_settings` (key/value JSON) | Written via `PATCH /settings`; strict Zod; no env override |

`AppSettings` (core) and `updateSettingsSchema` gain the optional boolean. `getSettings()` default map gains `requireOpenshiftTarget: false`.

## Derived: non-compliant configuration (not stored)
A row in `importer_configs` with `importerName = 'openshift'`, `agentId IS NULL` and `scope ->> 'endpoint'` present, counted only while the setting is on.

## Audit
`settings` / `updated` row: `changes` gains `requireOpenshiftTargetPrevious` (boolean) and `nonCompliantOpenshiftConfigs` (integer) when the setting is in the patch. No secret values.

## Unchanged
`docker_targets` (kind column from spec 104), `importer_configs.scope`, importer sources/memberships.
