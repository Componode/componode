# Research: OpenShift Mandatory Hub-Managed Target

## R1 — Where the setting lives
**Decision**: a typed key in the existing workspace settings (`requireOpenshiftTarget`, default `false`), edited through `PATCH /settings` (`settings:update`, ADMIN). No env override (it is workspace policy, not infrastructure).
**Rationale**: reuses storage, validation (`updateSettingsSchema`, strict), audit path (`entityType: settings`) and the settings UI. No migration: `app_settings` is key/value and the default is in code.
**Alternatives**: per-importer-config flag (rejected: policy must be workspace-wide); env var (rejected: not runtime-changeable, no audit); new table (rejected: one boolean).

## R2 — Enforcement point and "connection change"
**Decision**: in `createImporterConfig`/`updateImporterConfig`, inside the save transaction, for `importerName === "openshift"` and effective `agentId` null, when the setting (read from the transaction) is on: compliant if `scope.targetId` is present; a typed `scope.endpoint` is accepted only on **update** when the config already was Hub-run and its `scope.endpoint` is unchanged (connection unchanged → label/schedule/pause/filter edits still save). Everything else (create, address change, Agent→Hub switch) is refused with `TARGET_REQUIRED`.
**Rationale**: matches FR-004/005/007/009; grandfathers existing configurations without a migration; evaluated at commit-time state (edge case on concurrency).
**Alternatives**: block all saves of non-compliant configs (rejected: breaks pause/label edits); block runs (rejected: SC-002 outage).

## R3 — Error code
**Decision**: new `TARGET_REQUIRED` (HTTP 400) in `packages/core` `ERROR_CODES`; ratified in ADR-138 Amendment 10 with a back-pointer on ADR-071. `docs:oracle:check` requires it in `docs/api.md`.
**Rationale**: a specific code lets the form and API clients distinguish policy refusal from generic `VALIDATION_FAILED`.
**Alternatives**: reuse `VALIDATION_FAILED` (rejected: not machine-distinguishable).

## R4 — Reading the policy and the non-compliant count
**Decision**: `GET /api/v1/settings/importer-policy` (`settings:update`, ADMIN) → `{ requireOpenshiftTarget: boolean, nonCompliantConfigCount: number }`. Count is a Kysely count over `importer_configs` where `importerName='openshift'`, `agentId IS NULL`, `scope ->> 'endpoint' IS NOT NULL`, returned as 0 when the setting is off. Not stored.
**Rationale**: importer-config management is ADMIN-only (`importer:config:*`), so the same permission covers reading; keeps `GET /settings` a plain settings read; no new stored field.
**Alternatives**: extend `GET /settings` with derived data (rejected: mixes derived data into a settings record); per-config `nonCompliant` field on every list item (rejected: the UI can derive it from the policy + `scope.endpoint`, `agentId`).

## R5 — Audit of the toggle
**Decision**: `updateSettings` already audits `changes` as `{key: newValue}`. When `requireOpenshiftTarget` is in the patch, add `requireOpenshiftTargetPrevious` and `nonCompliantOpenshiftConfigs` (count at that moment) to the same audit row's `changes`. No new audit entity type.
**Rationale**: FR-003 with no schema change.

## R6 — Form behavior
**Decision**: when the policy is on, the OpenShift importer form shows only the target picker for new configs and for Hub-run configs without a typed address; for a non-compliant existing config it shows the current address read-only with a warning and the target picker as the way to convert (so unrelated edits still save unchanged). Policy load failure never blocks the form (the server remains the control). Agent-bound OpenShift forms are unchanged.
**Rationale**: FR-013/FR-006 — UI is guidance, server enforces.

## R7 — ADR fidelity
New error code and a behavior change to Amendment 9 item 1 ("typed endpoint remains supported") ⇒ ADR-138 Amendment 10 + back-pointers (ADR-071 error codes; ADR-138 A9 "Amended by"); index updated. No ADR-122 change.
