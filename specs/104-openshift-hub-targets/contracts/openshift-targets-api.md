# Contract: `/api/v1/openshift-targets`

All routes authenticated (`verifySession`) and role-gated by existing permissions. Errors `{code, message, details?}`; unknown fields rejected. Mirrors `/docker-targets` (ADR-122) with `kind` fixed to `OPENSHIFT`; a target of another kind returns `404 TARGET_NOT_FOUND`.

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/openshift-targets` | `importer:target:read` | Paginated list (ADR-130): `page`, `pageSize`, `search`, `sort` ∈ `name\|targetId\|enabled\|createdAt`, `order`. Side-effect free. |
| POST | `/openshift-targets` | `importer:target:create` | Body `{targetId, label, description?, profile:{endpoint}}` → `201 {target}`. `400 VALIDATION_FAILED`, `409 CONFLICT` (duplicate `targetId`, any kind). |
| GET | `/openshift-targets/:id` | `importer:target:read` | `{target}`; includes `usage: {configCount}` (spec FR-020). |
| PATCH | `/openshift-targets/:id` | `importer:target:update` | Only `label`, `description`. |
| POST | `/openshift-targets/:id/enable` | `importer:target:update` | Idempotent. |
| POST | `/openshift-targets/:id/disable` | `importer:target:update` | Cancels active Hub runs/tests (`TARGET_DISABLED`). |
| POST | `/openshift-targets/:id/test` | `importer:target:test` | Body `{configId}` (required — supplies STORED `token`/`caCert`); `GET /version` only → `{ok, error?}` sanitized; audited `tested`. |
| DELETE | `/openshift-targets/:id` | `importer:target:delete` | `204`; `409 TARGET_IN_USE`. |

`target` shape: `{id, kind:"OPENSHIFT", targetId, label, description, profile:{endpoint}, enabled, createdBy, updatedBy, createdAt, updatedAt}`. The Docker target payload gains `kind:"DOCKER"` (additive field only). `docs/openapi.yaml` is updated in the same change (ADR-104); the contract test enforces coverage.
