---
"@componode/core": minor
"@componode/backend": minor
"@componode/frontend": minor
---

Optional workspace policy that makes Hub-managed OpenShift targets mandatory
(spec `105-openshift-mandatory-target`, ADR-138 Amendment 10):

- New setting `requireOpenshiftTarget` (default off, administrators only) under
  Settings → Workspace → Importers.
- With it on, creating or changing a Hub-run OpenShift importer configuration to
  use a typed cluster address is refused with `TARGET_REQUIRED`; selecting a
  registered target is the only way to connect. Agent-run configurations are
  exempt.
- Existing address-carrying configurations keep running and accept unrelated
  edits; they are flagged in the importer list and counted next to the setting
  so they can be converted (the Source and history are preserved).
- `GET /settings/importer-policy` returns the setting and the non-compliant
  count; setting changes are audited with the previous value and the count.
