# @componode/importer-web-url

## 1.2.0

### Minor Changes

- f985d7e: TLS certificate tracking in the Web URL and API URL importers (spec
  `096-tls-certificate-tracking`, ADR-137):

  - Each `https://` instance gets one `CERTIFICATE` Component (identity is the
    endpoint, so renewals update it in place) that the endpoint Component
    depends on. Untrusted certificates are still captured, with the trust
    result recorded. New per-instance `trackTlsCertificate` opt-out and
    collection-level `importDeclaredEdges` opt-out; existing configs need no
    edit.
  - Every run compares the leaf fingerprint: unchanged leaves the record
    untouched; a change updates it, writes a classified history entry
    (`RENEWED`, `ISSUER_CHANGED`, `IDENTITY_CHANGED`, `TLS_REMOVED`) and adds a
    **Certificate changed** item to Needs attention until acknowledged
    (`POST /components/{id}/certificate/acknowledge`).
  - New manifest field `declaredEdgesDefault` (ADR-133 gate default-on).

  The importer manifests keep their current `version` — the bump is deferred and
  will be consolidated with other Web/API importer changes.

### Patch Changes

- Updated dependencies [21ba7da]
- Updated dependencies [60b31e6]
- Updated dependencies [af9cdf0]
- Updated dependencies [e617918]
- Updated dependencies [816b892]
- Updated dependencies [971af8d]
- Updated dependencies [b8559e9]
- Updated dependencies [cb86eb5]
- Updated dependencies [f985d7e]
  - @componode/core@1.2.0

## 1.1.0

### Minor Changes

- f3ef2f2: Application credential store for integration secrets (spec `013-credential-store`, ADR-107):

  - New `Credential` entity stores encrypted key/value bundles in PostgreSQL (AES-256-GCM, `v1` envelope) with metadata, key hints, expiry, last-used tracking, and audit — values are write-only and never appear in API responses, logs, or audit payloads.
  - Master key resolved from `COMPONODE_SECRETS_KEY`, `SECRETS_DIR/master.key`, or auto-generated into an existing `SECRETS_DIR`; empty-store degraded mode and dual-key rotation via `COMPONODE_SECRETS_KEY_PREVIOUS`. Back up the database and `master.key` as a single recovery unit.
  - Importer configs accept `credentialIds` alongside legacy `secretRefs`; importer manifests declare required `secrets` keys. Runs stamp used credential IDs and update `lastUsedAt`. Duplicate keys, missing credentials, revoked credentials, and uncovered required keys fail before execution.
  - `POST /credentials/{id}/test` probes credentials through an optional importer `testSecrets` hook (GitHub ships a minimal authenticated rate-limit probe).
  - OIDC client secret can reference a stored credential via `clientSecretCredentialId`; the env `clientSecretRef` remains as a deprecated fallback.
  - **Deprecation notice**: `env`/`file` `secretRefs` on importer configs and the OIDC `clientSecretRef` are deprecated. Use `POST /importer-configs/{id}/convert-secrets` to migrate legacy references into stored credentials.

- 7c96dc4: Security hardening from the 2026-09-10 assessment (spec `010-security-hardening`, ADR-106):

  - OIDC ID tokens are now verified via `openid-client` discovery with JWKS signature, issuer, audience, expiry, nonce, and PKCE checks — forged tokens are rejected.
  - Session tokens are stored SHA-256 hashed at rest (forced re-login on upgrade); session revocation requires ownership or ADMIN and returns 403/404 appropriately.
  - `TRUSTED_PROXY_IP` controls `X-Forwarded-*` trust; unset means headers are ignored (rate limiting can no longer be spoofed).
  - Password minimum is 12 characters on all password-setting paths; login verifies a dummy hash for unknown users to prevent enumeration.
  - Importer `secretRefs` are masked in API responses; `file:` secret references are restricted to `SECRETS_DIR`.
  - `web-url` and `api-url` importers reject loopback/private/link-local/metadata URLs (SSRF guard; DNS-rebinding residual documented in ADR-106).
  - `DATABASE_SSL_MODE` defaults to `require` in production (bundled Compose Postgres sets `disable` explicitly).
  - Startup preflight requires PostgreSQL 14+ and the `pgcrypto` extension before migrations.
  - Runtime floor is Node 24 LTS; `fastify`, `@fastify/static`, and `kysely` upgraded to supported versions.

### Patch Changes

- 539a2b6: Docs automation: importer config schemas carry `.describe()` annotations
  surfaced through `GET /importers/{name}/schema`; importer docs
  (`index.md` table + per-page contract blocks) are generated from
  manifests via `docs:importers` and drift-checked in CI along with a
  sidebar-coverage check.
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [5fc108c]
- Updated dependencies [5fc108c]
- Updated dependencies [f3ef2f2]
- Updated dependencies [dc07ca0]
- Updated dependencies [174ab5e]
- Updated dependencies [973dae2]
- Updated dependencies [b3c6eea]
- Updated dependencies [5fc108c]
- Updated dependencies [87879bf]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [7c96dc4]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [a33d4f0]
  - @componode/core@1.1.0
