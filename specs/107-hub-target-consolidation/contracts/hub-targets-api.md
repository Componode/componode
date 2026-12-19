# Contract: `/api/v1/hub-targets` (canonical) and aliases

All routes: session required; `importer:target:read|create|update|delete|test` as today (ADMIN); bodies strict Zod; errors `{code,message,details?}`.

| Method + path | Permission | Request | Response |
| --- | --- | --- | --- |
| `GET /hub-targets` | read | existing list query (`kind?`, search, sort, page) | unchanged |
| `GET /hub-targets/kinds` | read | — | `{ kinds: [{ kind, label, importerName, capabilities:{probe}, testRequiresConfig, profileSchema }] }` |
| `POST /hub-targets` | create | `{ kind, targetId, label, description?, profile }` | `201 { target }`; `400 VALIDATION_FAILED` (unknown kind / profile), `409 CONFLICT` (targetId in use) |
| `GET /hub-targets/:id` | read | — | `{ target, usage:{configCount} }`; `404 TARGET_NOT_FOUND` |
| `PATCH /hub-targets/:id` | update | `{ label?, description? }` | `{ target }` |
| `POST /hub-targets/:id/enable\|disable` | update | — | `{ target }` |
| `POST /hub-targets/:id/test` | test | `{ configId? }` | `{ ok, error?, message? }` (config required when the kind's `testRequiresConfig`) |
| `POST /hub-targets/probe` | test | `{ kind, profile, secrets? \| credentialId? }` | as the Docker probe; `400 VALIDATION_FAILED` if the kind lacks the `probe` capability |
| `DELETE /hub-targets/:id` | delete | — | `204`; `409 TARGET_IN_USE` |

`/docker-targets*` and `/openshift-targets*`: unchanged paths, schemas, shapes, permissions (permanent aliases).
