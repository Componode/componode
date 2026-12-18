# Contract: importer configuration enforcement

Applies to `POST /api/v1/importer-configs` and `PATCH /api/v1/importer-configs/{id}` when `requireOpenshiftTarget` is on, `importerName` is `openshift` and the effective `agentId` is null.

| Case | Result |
|---|---|
| create with `scope.targetId` (enabled OpenShift target) | accepted (existing spec 104 rules) |
| create with `scope.endpoint` | 400 `TARGET_REQUIRED` |
| update, connection unchanged (same Hub executor and same `scope.endpoint`, or already a target) | accepted — label, schedule, enabled, filters, credentials may change |
| update changing `scope.endpoint` to another typed address | 400 `TARGET_REQUIRED` |
| update switching to a target | accepted; Source, Components, run history unchanged (spec 104 FR-010) |
| Agent-bound OpenShift config (create or update) | exempt; unchanged behavior |
| Agent → Hub switch with typed address | 400 `TARGET_REQUIRED` |
| any non-OpenShift importer | unchanged |
| setting off | unchanged (spec 104 rules) |

The setting is read from the save transaction, so the decision uses the committed value. Runs are never gated by this setting.
