# Quickstart: validate hub target generalisation

1. `pnpm --filter @componode/backend test` (unit + `hub-targets*`, `docker-targets`, `openshift-targets*`, migration tests) — alias behavior unchanged.
2. Upgrade check: run migrations to 041, insert a Docker and an OpenShift target + configs, run 042, confirm rows, `pg_indexes`/`pg_constraint` names, config resolution; run `down`, confirm the old names.
3. API: create a target of each kind via `POST /hub-targets`; list via `/hub-targets`, `/docker-targets`, `/openshift-targets`; run enable/disable/test/delete.
4. UI: open `/targets`, create via kind chooser (generated form), open `/docker-targets` and `/openshift-targets/<id>` and confirm redirects.
5. Fixture kind: `pnpm --filter @componode/backend vitest run test/integration/hub-targets-fixture-kind.test.ts` and the frontend fixture test.
6. `pnpm e2e --grep "target"` in `playwright/`.
7. Docs: `docs:api:check`, `docs:schema:check`, `docs:oracle:check`, `docs:sidebar:check`.
