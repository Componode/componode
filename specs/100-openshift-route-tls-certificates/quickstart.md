# Quickstart: validating Route certificate tracking

1. `pnpm --filter @componode/core test` and `pnpm --filter @componode/importer-openshift test` — unit coverage for parsing, classification and wiring.
2. `pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts tls-certificate-import route-certificate` — baseline, unchanged, renewed, issuer/identity change, not-declared, acknowledge.
3. `cd playwright && pnpm e2e --grep "openshift route certificates"` — mock cluster `route-certs` scenario: opt-in off then on, Component details, Needs attention, acknowledge, replaced and removed certificates, malformed certificate, no key text anywhere.
4. Docs: `pnpm --filter @componode/backend docs:importers` then every `docs:*:check`.
