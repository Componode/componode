# Contract: importer configuration + policy deltas

No endpoint is added or removed (`docs/openapi.yaml` gets description-only changes, ADR-104 contract test must still pass).

| Operation | Before (spec 104/105) | After (spec 106) |
| --- | --- | --- |
| `POST/PUT /importer-configs` openshift, `agentId` set, `scope.targetId` | `400 VALIDATION_FAILED` | accepted (shape-validated; exactly one of `endpoint`/`targetId`) |
| same, policy on, `scope.endpoint` typed, `agentId` set | accepted (exempt) | `400 TARGET_REQUIRED` unless unchanged on an existing same-executor config |
| executor switch Hub↔Agent with typed endpoint, policy on | Agent→Hub refused | refused both directions |
| `GET /settings/importer-policy` `nonCompliantConfigCount` | Hub-run typed only | Hub-run and Agent-run typed |
| Agent job/credential test, scope has `targetId` | `targetId` ignored | resolved from `openshift-targets.json`; failure → `TARGET_RESOLUTION_FAILED` |
| Agent job, scope has `endpoint` only | runs | runs (unchanged) |

Wire protocol: unchanged (`AGENT_PROTOCOL_VERSION` 5). Manifest `openshift` version 1.8.0.
