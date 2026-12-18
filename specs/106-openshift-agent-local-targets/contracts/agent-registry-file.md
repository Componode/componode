# Contract: Agent OpenShift registry file

```json
{
  "version": 1,
  "targets": {
    "prod-ocp": { "endpoint": "https://api.prod.example.com:6443" }
  }
}
```

- Path: `${SECRETS_DIR}/openshift-targets.json` (default `/run/secrets`). Read fresh per job and per credential test; read-only.
- The set of keys is the allowlist.
- Failures (all `TARGET_RESOLUTION_FAILED: <reason>`, no paths/addresses/contents):
  `target registry is not provisioned`, `target registry is not valid JSON`, `target registry is malformed`, `target "<id>" is not allowlisted`; and, from the importer, a profile that fails the endpoint safeguards.
- Same-ID semantics are per Agent; Hub registry IDs are unrelated.
