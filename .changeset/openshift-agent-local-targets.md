---
"@componode/core": minor
"@componode/importer-openshift": minor
"@componode/agent": minor
"@componode/backend": minor
"@componode/frontend": minor
---

Agent-local OpenShift target registry (spec `106-openshift-agent-local-targets`,
ADR-138 Amendment 11, ADR-116 Amendment 10):

- An Agent-run OpenShift importer configuration can select a target ID
  (`scope.targetId`) instead of typing a cluster address. The Agent resolves it
  from its own read-only `${SECRETS_DIR}/openshift-targets.json` allowlist
  (`{ "version": 1, "targets": { "<id>": { "endpoint": "https://…" } } }`); the
  Hub validates only the ID's shape and never sees the address. An unknown ID or
  a missing or malformed registry fails the run or credential test with
  `TARGET_RESOLUTION_FAILED`.
- The mandatory-target workspace policy no longer exempts Agent-run
  configurations: a typed address is refused with `TARGET_REQUIRED`, existing
  Agent-run typed-address configurations keep running and are flagged and counted
  with the Hub-run ones, and a Hub/Agent switch carrying a typed address is a new
  connection.
- The OpenShift importer is version 1.8.0, so an Agent built before this change
  is refused at handshake; upgrade the Agent image. No wire-protocol change, no
  migration, no new endpoint or permission.
