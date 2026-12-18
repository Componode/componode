# Quickstart: validating OpenShift mandatory target

Prerequisites: a Hub with an admin session, one registered, enabled OpenShift target, and the OpenShift mock cluster (`playwright/` stack).

1. **Default off**: create an OpenShift config with `scope.endpoint` → accepted.
2. **Turn on**: `PATCH /settings { "requireOpenshiftTarget": true }` → 200; Activity shows the change with previous value and count (1).
3. **Policy read**: `GET /settings/importer-policy` → `{ requireOpenshiftTarget: true, nonCompliantConfigCount: 1 }`.
4. **Enforcement**: create with `scope.endpoint` → 400 `TARGET_REQUIRED`; create with `scope.targetId` → 201.
5. **Grandfathering**: the step-1 config still runs (`COMPLETED`); renaming/pausing it succeeds; changing its endpoint → 400.
6. **Convert**: PATCH its scope to `{ targetId }` → 200; next run keeps the same Source and Components (no retirements).
7. **Agent exemption**: an Agent-bound OpenShift config with `scope.endpoint` still saves.
8. **Off again**: `PATCH /settings { "requireOpenshiftTarget": false }` → typed addresses accepted; no config changed.
9. **UI**: with the setting on, the importer form offers only the target picker (new config) and the list flags non-compliant configs.
