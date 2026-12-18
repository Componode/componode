# Data Model: OpenShift Registry Credential

No schema change.

| Item | Where | Rules |
|---|---|---|
| `registryUsername` | integration secret (optional) | both-or-neither with `registryPassword`; write-only |
| `registryPassword` | integration secret (optional) | write-only; never logged/stored in assets |
| `registryCredentialHosts` | config `string[]`, default `[]` | ≤20 entries; each `host` or `host:port`, 1–253 chars, `^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$`; trimmed; no scheme/path/userinfo/wildcard |
| `RegistryCredential` (core) | `{ username: string; secret: string; hosts: readonly string[] }` | hosts pre-normalised by the caller via `normalizeRegistryHost` |

Markers (`podImageSbom`, per-workload `bomInventory`): `FORBIDDEN` "registry authentication failed for {registry}"; `UNAVAILABLE` "registry credential configuration is incomplete".
