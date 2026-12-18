# Quickstart: validating spec 103

1. `pnpm --filter @componode/core test` — resolver credential scenarios (listed host, unlisted host, http/userinfo realm, redirect, wrong port, Basic challenge, no-credential parity).
2. `pnpm --filter @componode/importer-openshift test && typecheck && build` — config, wiring, markers, redaction canaries, test-secrets.
3. `pnpm --filter @componode/importer-docker test`, `importer-kubernetes test` — unchanged.
4. Docs: `pnpm --filter @componode/backend docs:importers` then the `docs:*:check` scripts and `docs:oracle:check`.
5. E2E (`playwright/`): `pnpm e2e --grep "openshift registry credential"` — mock registry requires Basic credentials; with credential + host the workload gets a bill of materials, without it a `FORBIDDEN` marker.
