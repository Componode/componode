# @componode/importer-mcp-server

## 1.1.1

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
