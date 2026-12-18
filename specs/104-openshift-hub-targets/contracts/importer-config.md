# Contract: OpenShift importer configuration and manifest

**Config (`scope`)** — `endpoint?: https URL`, `targetId?: string`; exactly one required. All other keys unchanged. Manifest `version` → `1.7.0`.

**Manifest additions** (`@componode/core` `ImporterManifest`): `targetKind?: "DOCKER"|"OPENSHIFT"` (default `DOCKER` when `targetRefKey` set); `targetRefOptional?: boolean` (default false). OpenShift: `targetRefKey: "targetId"`, `targetKind: "OPENSHIFT"`, `targetRefOptional: true`, `targetProfileSchema` = strict `{endpoint}`. Docker unchanged.

**Runtime**: Hub resolves `scope.targetId` through the registry (kind-checked, enabled-checked) and hands the profile to the importer via `context.resolveTarget(targetId)`; importer builds its client from `config.endpoint ?? profile.endpoint`. Absent optional key → no resolution.

**Save-time errors**: `400 VALIDATION_FAILED` (both/neither, Agent-bound with `targetId`), `404 TARGET_NOT_FOUND`, `409 TARGET_DISABLED`, `400 CREDENTIAL_MISSING_KEY` (`token`), kind mismatch → `404 TARGET_NOT_FOUND`.

**Run-time errors**: disabled → run FAILED `errorType TARGET_DISABLED`; resolution failure → `TARGET_RESOLUTION_FAILED` (existing codes, no new enum values).
