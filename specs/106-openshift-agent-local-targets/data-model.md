# Data Model: OpenShift Agent-Local Target Registry

No database change, no migration, no new table or column.

## Agent registry file (operator-provisioned, Agent-side only)

`${SECRETS_DIR}/openshift-targets.json`

| Field | Rules |
| --- | --- |
| `version` | literal `1` |
| `targets` | map of `targetId` (1–200 chars) → profile |
| profile | strict `{ endpoint }`; `endpoint` = https URL, no userinfo/query/fragment (`openshiftTargetProfileSchema`); `transport` not required |

`targetId` is an immutable route identifier: changing an address means a new ID (ADR-116 A5). Unknown/missing/malformed → `TARGET_RESOLUTION_FAILED` (non-secret message).

## Importer configuration (`importer_configs.scope`, unchanged shape)

`scope` carries exactly one of `endpoint` or `targetId` (spec 104 rule, now valid for `agentId != null` too). For Agent-bound configs `targetId` is an Agent-registry ID the Hub does not resolve.

## Derived: non-compliant configuration

`importerName = 'openshift' AND scope.endpoint is non-empty` (either executor) while `requireOpenshiftTarget` is on. Not stored.
