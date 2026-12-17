# Quickstart: validating TLS certificate tracking

**Prereqs**: `pnpm install`; Docker for `pnpm e2e` in `playwright/`.

1. Unit: `pnpm --filter @componode/core test` (helper, classifier, schema), `pnpm --filter @componode/backend test` (processAsset, dashboard, acknowledge route, contract test), importer package tests.
2. Manual: start the stack, create a Web URL collection pointing at a local TLS fixture (self-signed is fine — expect `trusted:false`). Run the importer → a certificate Component appears with the endpoint depending on it; no attention entry.
3. Re-run unchanged → Component row and `updatedAt` identical.
4. Swap the fixture certificate, re-run → Needs attention shows "certificate changed"; history shows a classified change.
5. Open the Component → Acknowledge → entry gone. Swap again → it returns.
6. E2E: `pnpm e2e --grep "tls certificate"` in `playwright/`.
7. Docs gates: `pnpm --filter @componode/backend docs:api:check docs:importers:check docs:oracle:check`.
