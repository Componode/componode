# @componode/importer-github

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

- 770154d: GitHub importer branch, release & metadata inventory (spec
  `072-github-branch-inventory`):

  - Repository components now carry a complete inventory in `details`:
    every branch (name, head SHA, protected flag, default-branch marker,
    optional last-commit activity), the full release inventory plus plain
    tags lacking releases, repository facts (default branch, archived /
    disabled / fork flags, fork provenance, size, license, timestamps), an
    opt-in per-language byte breakdown, and per-repo capability markers —
    all behind new config toggles (`includeBranchInventory`,
    `includeBranchActivity`, `includeBranchInstances`,
    `includeReleaseInventory`, `includeLanguageBreakdown`).
  - Environment-mapped branch _instances_ keep spec-011 semantics —
    `environmentMapping` remains the instance selector only, and
    `includeBranchInstances` (default on) now gates them explicitly;
    unmapped branches like `main`/`feature/*`/`dependabot/*` appear in the
    inventory instead of being silently dropped.
  - Deployment-environment instances carry provider governance facts
    (protection rules, deployment branch policy, admin-bypass) under
    `rawConfig.githubEnvironment` when readable.
  - Capability reporting is explicit end-to-end: environments, packages,
    branches, releases, tags, and languages paginate fully and degrade to
    `OK`/`FORBIDDEN`/`ERROR`/`UNAVAILABLE` markers per repo and aggregated
    worst-status-wins on the organization component — no more silent
    failures or 100-item truncation. Rate-limit responses get bounded
    retries honoring `Retry-After`.
  - The component page renders a bounded GitHub details section (repo
    facts, branches, releases, tags, languages, degraded-data notice),
    and slug-based detail/history/checks/promote lookups resolve
    gone-only components so degraded repos stay reachable.
  - Importer version `1.2.0`; `docs/importers/github.md` documents the new
    toggles, selector semantics, and required token scopes.

- 973dae2: GitHub importer expansion (spec `011-github-importer-expansion`):

  - New `ACCOUNT` component category; the GitHub organization imports as an
    account-level component carrying profile, plan/seats, member policies, a
    teams summary, an aggregated billing snapshot, and per-capability status
    markers.
  - Repositories gain real deployment topology: one instance per
    operator-mapped branch plus one per GitHub deployment environment, with
    deployment-derived status/version/deployedAt. Branch names are classified
    through the configurable environment mapping — nothing is automatically
    production.
  - Repository `externalId` switched from `full_name` to the stable numeric
    repo id — a one-time re-catalog on upgrade (existing repo components retire
    and re-create; re-assign curated ownership/groups).
  - Optional emitters behind config toggles: Actions workflows (`JOB`),
    org-level self-hosted runners (`COMPUTE`), org packages
    (`PACKAGE_REGISTRY`).
  - `baseUrl` config for GitHub Enterprise Server (hostname-only; passes the
    shared URL-safety guard). API version pinned to 2026-03-10.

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
