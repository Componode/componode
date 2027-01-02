---
title: API conventions
description: API conventions, error codes, auth model, and generated endpoint tables.
---

# API Reference

> Prefer a clickable, try-it-style view? The
> [interactive OpenAPI reference](./openapi-reference) renders the same
> specification with request/response schemas per operation.

> Generated regions below are produced from [`docs/openapi.yaml`](./openapi.yaml)
> (OpenAPI 3.0) by `pnpm --filter @componode/backend docs:api` — do not edit
> inside `<!-- GENERATED -->` markers. Route coverage is enforced by a backend
> contract test (ADR-104).

All endpoints are prefixed with `/api/v1` unless noted otherwise. The single
exception is `GET /metrics`, which is served at the root.

## Conventions

- **Authentication**: session cookie (`componode_session`, `HttpOnly`) set by
  `POST /auth/login`, `POST /auth/register`, or the OIDC callback.
- **CSRF**: mutating requests must send `X-CSRF-Token` matching the
  `componode_csrf` cookie (double-submit pattern). The token is returned in the
  login/register response body and in the `csrf` query param of the OIDC
  callback redirect.
- **Roles**: `ADMIN`, `EDITOR`, `VIEWER`. The Access column lists the RBAC
  permission enforced by the `requireRole` plugin (declared as `x-permission`
  in the OpenAPI spec); "Authenticated" means any valid session, "Public" means
  no session required.
- **Errors**: all errors are returned as
  [RFC 7807 Problem Details](https://tools.ietf.org/html/rfc7807) documents
  with `Content-Type: application/problem+json`. The standard fields `type`,
  `title`, `status`, and `detail` are always present, and the legacy
  Componode fields `code`, `message`, and `details` are preserved for
  backward compatibility. Validation failures also include an `invalid-params`
  array. Codes are a controlled enum (`ERROR_CODES` in `packages/core`).
- **Identifiers**: entity IDs are UUID v7; human-readable refs use `slug`.
- **Listing rules**: list queries exclude `RETIRED` records and `GONE`
  instances unless explicitly requested (`includeRetired`, `includeGone`).
- **GET/HEAD** routes are side-effect-free on domain state (ADR-094).
- **Rate limits**: `POST /auth/login` — 5 req/min; `POST /auth/register` —
  3 req/min. A global rate limit also applies.

## Error codes

<!-- GENERATED:error-codes -->
| Code | Meaning |
|---|---|
| `AUTH_INVALID_CREDENTIALS` | Bad username/password |
| `AUTH_RATE_LIMITED` | Too many auth attempts |
| `AUTH_NO_SESSION` | Missing/expired session (401) |
| `AUTH_FORBIDDEN` | Insufficient role (403) |
| `AUTH_USERNAME_TAKEN` | Username conflict (409) |
| `AUTH_RESET_TOKEN_INVALID` | Invalid password reset token |
| `AUTH_RESET_TOKEN_EXPIRED` | Expired password reset token |
| `AUTH_RESET_TOKEN_USED` | Password reset token already used |
| `OIDC_NOT_CONFIGURED` | OIDC is not configured (503) |
| `OIDC_INVALID_STATE` | OIDC state mismatch |
| `OIDC_INVALID_CODE` | Missing or invalid OIDC code |
| `OIDC_TOKEN_VERIFICATION_FAILED` | OIDC token verification failed |
| `OIDC_DISCOVERY_FAILED` | OIDC issuer discovery failed |
| `CSRF_TOKEN_MISMATCH` | Missing/mismatched CSRF token on a state-changing request (403) |
| `VALIDATION_FAILED` | Zod input validation failed (400) |
| `NOT_FOUND` | Resource not found (404) |
| `CONFLICT` | Generic conflict (409) |
| `CYCLE_DETECTED` | COMPOSES edge would create a cycle (409) |
| `INVALID_EDGE_TYPE` | Edge type/target constraint violated |
| `PAYLOAD_TOO_LARGE` | Request body exceeds the size limit |
| `REFERENCED` | Delete blocked by existing references |
| `TYPE_CHANGE_BLOCKED` | Product type change not allowed |
| `SLUG_TAKEN` | Slug uniqueness conflict |
| `SLUG_CONFLICT` | Component-group slug already in use (409) |
| `CONFIG_NOT_FOUND` | Importer config missing at run time (surfaced via run error fields) |
| `RUN_IN_PROGRESS` | An import run is already in progress for this config (409) |
| `RUN_NOT_ACTIVE` | Run is not PENDING/RUNNING and cannot be cancelled (409) |
| `SOURCE_NOT_FOUND` | Importer source not found (404) |
| `SOURCE_STATE_CONFLICT` | Invalid source lifecycle transition (409) |
| `INTERNAL_ERROR` | Unhandled server error |
| `CREDENTIAL_NOT_FOUND` | Credential not found (404) |
| `CREDENTIAL_IN_USE` | Credential delete/update blocked by existing references (409) |
| `CREDENTIAL_REVOKED` | Revoked credential cannot be resolved (409) |
| `CREDENTIAL_MISSING_KEY` | Required secret key not covered by referenced credentials (400) |
| `CREDENTIAL_KEY_COLLISION` | Same secret key provided by more than one source (400) |
| `CREDENTIAL_KEY_UNAVAILABLE` | Credential store master key unavailable (503) |
| `MANIFEST_NO_TEST` | Importer does not support credential testing (400) |
| `CONVERSION_NOTHING_TO_CONVERT` | Config has no legacy env/file secret refs to convert (400) |
| `LEGACY_SECRET_UNRESOLVABLE` | Legacy env/file secret reference could not be resolved (502) |
| `AGENT_NOT_FOUND` | Import agent not found (404) |
| `AGENT_NAME_TAKEN` | Agent name already in use (409) |
| `AGENT_IN_USE` | Agent delete blocked by bound importer configs (409) |
| `AGENT_ENROLLMENT_INVALID` | Unknown, used, or expired agent enrollment token (401) |
| `AGENT_CREDENTIAL_INVALID` | Invalid or revoked agent credential (401) |
| `AGENT_VERSION_MISMATCH` | Agent protocol/importer version mismatch (403) |
| `AGENT_OFFLINE` | Bound import agent is not connected (503) |
| `AGENT_TEST_TIMEOUT` | Agent did not answer the credential test in time (504) |
| `AGENT_UNAVAILABLE` | Remote run could not be dispatched within the dispatch/ack window (503) |
| `AGENT_INCOMPATIBLE` | Bound agent cannot execute this importer (revoked or outside allowedImporters) |
| `AGENT_LOST` | Agent session lost mid-run, or hub restarted while a remote run was live (503) |
| `ASSET_TOO_LARGE` | Discovered asset exceeded the per-frame size limit (413) |
| `CREDENTIAL_NO_BOUND_AGENT` | No agent-bound config references this credential (400) |
| `CREDENTIAL_KIND_MISMATCH` | Credential kind does not match the execution mode (400) |
| `TARGET_NOT_FOUND` | Docker target not found (404) |
| `TARGET_DISABLED` | Docker target is disabled — blocked for new configs, runs, and tests (409) |
| `TARGET_IN_USE` | Docker target delete blocked by referencing importer configs (409) |
| `TARGET_RESOLUTION_FAILED` | Target profile could not be resolved or is malformed (400) |
| `TARGET_REQUIRED` | Workspace policy requires a registered OpenShift target (Hub-managed, or an Agent registry ID for Agent-run configurations); a typed endpoint was refused (400) |
| `URL_CHECK_NOT_FOUND` | URL check not found (404) |
| `MONITORING_SETUP_NOT_FOUND` | Component monitoring setup not found (404) |
| `URL_CHECK_WRITE_DEPRECATED` | Direct URL check writes are deprecated — manage checks through the ImporterConfig (410) |
| `GROUP_AUTO_MANAGED` | Component group is managed by an importer source — lifecycle writes and delete rejected (409) |
<!-- /GENERATED:error-codes -->

---

## Auth

<!-- GENERATED:table:Auth -->
| Method | Path | Description | Access |
|---|---|---|---|
| POST | `/api/v1/auth/login` | Local username/password login | Public |
| POST | `/api/v1/auth/logout` | Revoke the current session | Public |
| POST | `/api/v1/auth/register` | Self-registration | Public |
| GET | `/api/v1/auth/session` | Get the current authenticated user | Authenticated |
| POST | `/api/v1/auth/password/change` | Change own password | Authenticated |
| POST | `/api/v1/auth/password/reset` | Generate a password reset token for a user | `password:reset:generate` |
| POST | `/api/v1/auth/password/reset/confirm` | Confirm a password reset with a token | Public |
| GET | `/api/v1/auth/oidc/status` | Check whether OIDC login is enabled | Public |
| POST | `/api/v1/auth/oidc/login` | Initiate OIDC login (redirects to the IdP, PKCE) | Public |
| GET | `/api/v1/auth/oidc/callback` | OIDC callback — exchanges code, creates session (JIT provisioning), redirects | Public |
<!-- /GENERATED:table:Auth -->

### Request bodies

- `POST /auth/login`: `{ username, password }` → `200 { user, csrfToken }`
- `POST /auth/register`: `{ username, password, displayName? }` → `201 { user, csrfToken }`
- `POST /auth/password/change`: `{ currentPassword, newPassword }` → `204`
- `POST /auth/password/reset`: `{ userId }` → `200 { token }`
- `POST /auth/password/reset/confirm`: `{ token, newPassword }` → `204`

Notes:

- `POST /auth/register` only works when `allow_self_registration` is enabled
  (returns 404 otherwise); it creates a `VIEWER` user and auto-logs in.
- `GET /auth/oidc/callback` exchanges `code`+`state`, JIT-provisions the user,
  sets cookies, and 302-redirects with `?csrf=<token>`.
- Username rules: 3–50 chars, `^[a-z0-9_-]+$`. Password: 8–128 chars.

## Users

<!-- GENERATED:table:Users -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/users` | List users (paginated, spec 068) | `user:list` |
| POST | `/api/v1/users` | Create a user | `user:create` |
| GET | `/api/v1/users/me` | Get the current user's profile | Authenticated |
| PATCH | `/api/v1/users/me` | Update the current user's profile (display name, email) | Authenticated |
| GET | `/api/v1/users/:id` | Get a user by ID | `user:list` |
| PATCH | `/api/v1/users/:id` | Update a user (role, display name, email, team, active flag) | `user:update` |
<!-- /GENERATED:table:Users -->

`Person` fields: `id, username, oidcSubject?, role, displayName?, email?,
teamId?, slug, isActive, createdAt, updatedAt` (`passwordHash` is never
returned).

## Sessions

<!-- GENERATED:table:Sessions -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/users/:id/sessions` | List sessions for a user | `user:listSessions` |
| GET | `/api/v1/sessions` | List the current user's sessions (paginated, spec 068) | Authenticated |
| POST | `/api/v1/sessions/:id/revoke` | Revoke a session by ID | Authenticated |
<!-- /GENERATED:table:Sessions -->

`Session` fields: `id` (**non-secret public identifier** — the bearer token is
never returned by the API), `tokenLast4` (last 4 chars of the token, display
only), `userId, createdAt, lastSeenAt, expiresAt, revokedAt?`.
`POST /sessions/:id/revoke` takes the public `id`.

## Settings

<!-- GENERATED:table:Settings -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/settings` | Read application settings | `settings:update` |
| PATCH | `/api/v1/settings` | Update application settings | `settings:update` |
| GET | `/api/v1/settings/importer-policy` | Read the importer policy (spec 105) | `settings:update` |
| GET | `/api/v1/settings/oidc` | Read OIDC configuration | `oidc:configure` |
| PUT | `/api/v1/settings/oidc` | Update OIDC configuration (tests issuer discovery) | `oidc:configure` |
<!-- /GENERATED:table:Settings -->

Timeout values must be ≥ 60000 ms. `roleMapping` maps IdP claim values to
`ADMIN`/`EDITOR`/`VIEWER`. `PUT /settings/oidc` tests issuer discovery.

## Health & metrics

<!-- GENERATED:table:Health -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/health` | Health + database connectivity check | Public |
| GET | `/metrics` | Prometheus metrics | Public |
<!-- /GENERATED:table:Health -->

`GET /metrics` has **no `/api/v1` prefix** and is network-restricted in
production (Docker Compose internal network).

## Products

<!-- GENERATED:table:Products -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/products` | List products (paginated, spec 068) | Authenticated |
| POST | `/api/v1/products` | Create a product | `product:create` |
| POST | `/api/v1/products/bootstrap` | Bootstrap the catalog from a YAML/JSON document (ADR-114) | `product:create` |
| GET | `/api/v1/products/:slug` | Get product detail by slug | Authenticated |
| GET | `/api/v1/products/:slug/supporting-infrastructure/summary` | Product supporting-infrastructure summary (spec 094) | Authenticated |
| GET | `/api/v1/products/:slug/packages` | Product package roll-up — one row per version-free purl (spec 080) | Authenticated |
| GET | `/api/v1/products/:slug/packages/consumers` | Product components consuming one package (spec 080) | Authenticated |
| PATCH | `/api/v1/products/:id` | Update a product | `product:update` |
| DELETE | `/api/v1/products/:id` | Delete a product | `product:delete` |
| POST | `/api/v1/products/:id/composes` | Add a COMPOSES edge (this product composes a child product) | `product:edge:add` |
| DELETE | `/api/v1/products/:id/composes/:childId` | Remove a COMPOSES edge | `product:edge:remove` |
| POST | `/api/v1/products/:id/consumes-from` | Add a CONSUMES_FROM edge (this product consumes a platform product) | `product:edge:add` |
| DELETE | `/api/v1/products/:id/consumes-from/:platformId` | Remove a CONSUMES_FROM edge | `product:edge:remove` |
| POST | `/api/v1/products/:id/depends-on` | Add a DEPENDS_ON edge (component, component group, or bulk components) | `product:edge:add` |
| DELETE | `/api/v1/products/:id/depends-on/:targetId` | Remove a DEPENDS_ON edge | `product:edge:remove` |
<!-- /GENERATED:table:Products -->

Notes:

- Product types: `BUSINESS_CAPABILITY`, `PLATFORM`, `CUSTOMER_FACING`.
  Lifecycle: `ACTIVE`, `RETIRED`.
- Create body: `{ name, type, slug?, description?, lobOwnerId?, teamOwnerId? }`
  (slug auto-derives from name). Update accepts the same fields plus
  `lifecycle`.
- `COMPOSES` forms a DAG — adding an edge that creates a cycle returns
  `409 CYCLE_DETECTED`. Any product type may be a parent (ADR-109).
- `CONSUMES_FROM` targets must be `PLATFORM` products (`INVALID_EDGE_TYPE`
  on violation).
- All edge mutations return `204` on success.
- Query params for `GET /products` also include `missing` — CSV or repeated
  values of `owner`, `dependencies`, `description` (spec 023 completeness
  worklists; OR semantics, invalid values return `400 VALIDATION_FAILED`).
- List rows carry `completeness` (`{owner, description, dependencies}` —
  the same three facets `missing` filters on) and `consumedByCount`
  (number of consumers; equals detail `consumedBy.length`).

## Components

<!-- GENERATED:table:Components -->
| Method | Path | Description | Access |
|---|---|---|---|
| POST | `/api/v1/component-edge-suppressions` | Hide an importer-added component edge (spec 076) | `component:edge:remove` |
| GET | `/api/v1/components` | List components (paginated, filterable) | Authenticated |
| POST | `/api/v1/components` | Create a component manually (spec 042, gap G29) | `component:create` |
| GET | `/api/v1/components/:id` | Get a component by ID | Authenticated |
| PATCH | `/api/v1/components/:id` | Update component assignment and curated metadata | `component:update` |
| POST | `/api/v1/components/:id/instances` | Add the first instance to a zero-instance component | `component:update` |
| POST | `/api/v1/components/:id/certificate/acknowledge` | Acknowledge a certificate change | `component:update` |
| PATCH | `/api/v1/component-instances/:id` | Set or clear a component instance's environment override | `component:update` |
| GET | `/api/v1/components/platform-candidates` | List platform candidates (ADR-017 detection) | Authenticated |
| GET | `/api/v1/components/:id/dependents` | List products that directly depend on a component | Authenticated |
| GET | `/api/v1/components/:id/relationships` | Read a component's one-hop typed relationships (spec 060) | Authenticated |
| GET | `/api/v1/components/:id/observed-topology` | Read a component's observed topology (spec 091) | Authenticated |
| GET | `/api/v1/components/:id/bom` | List a component's bill of materials (spec 073) | Authenticated |
| GET | `/api/v1/components/:id/bom/summary` | Bill-of-materials summary strip (spec 073) | Authenticated |
| GET | `/api/v1/components/:id/bom/export` | Download the BOM as a file (spec 073) | Authenticated |
| GET | `/api/v1/component-instances/:id/bom` | List one instance's bill of materials (spec 073) | Authenticated |
| POST | `/api/v1/components/:id/promote-to-platform` | Promote a component into a PLATFORM product (ADR-017) | `product:create` |
<!-- /GENERATED:table:Components -->

Query params for `GET /components`: `page`, `pageSize` (max 100), `category`,
`provider`, `lifecycle`, `status`, `componentGroup`, `group`, `tag`, `search`,
`sort` (`name`/`category`/`resourceType`/`owner`/`health`/`instances`/
`lastSeenAt`), `order`, `includeRetired`, `includeGone`, `wired`
(`wired`/`unwired`, CSV or repeated — coverage classification from spec 023;
invalid values return `400 VALIDATION_FAILED`).

Components are created manually via `POST /components` (importers upsert
their own through runs, not this API). `PATCH /components/{id}` updates
human-managed fields — `componentGroupIds[]` replaces the component's
HUMAN group memberships (auto-managed group ids are rejected with
`409 GROUP_AUTO_MANAGED`), alongside `teamOwnerId`, `links`, `tags`, and
`sunsetAt` (all nullable/optional).

## Packages

<!-- GENERATED:table:Packages -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/packages` | Workspace package rollup — one row per version-free purl (spec 074) | Authenticated |
| GET | `/api/v1/packages/consumers` | Components consuming one package (spec 074) | Authenticated |
| GET | `/api/v1/packages/versions` | Every reported version for one package identity (spec 075) | Authenticated |
| GET | `/api/v1/packages/add-to-catalog/preview` | Derived preview for the Add-to-catalog / Link dialog (spec 075) | Authenticated |
| POST | `/api/v1/packages/add-to-catalog` | Create a Library component from a package identity (spec 075) | `component:edge:add` |
| POST | `/api/v1/packages/link` | Resolve a package identity onto an existing component (spec 075) | `component:edge:add` |
<!-- /GENERATED:table:Packages -->

The packages explorer where-used read (spec 074): `GET /packages` returns
one row per normalized, version-free purl grouped across ACTIVE components;
`GET /packages/consumers?purl=` pages the components reporting it (one row
per component+version+scope). `catalog` is accepted for Phase-2
compatibility and ignored in Phase 1b.

## Component groups

<!-- GENERATED:table:ComponentGroups -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/component-groups` | List component groups (paginated, spec 068) | Authenticated |
| POST | `/api/v1/component-groups` | Create a component group | `componentGroup:create` |
| GET | `/api/v1/component-groups/:id` | Get a component group by ID or slug | Authenticated |
| PATCH | `/api/v1/component-groups/:id` | Update a component group | `componentGroup:update` |
| DELETE | `/api/v1/component-groups/:id` | Delete a component group | `componentGroup:delete` |
<!-- /GENERATED:table:ComponentGroups -->

Create body: `{ name, slug, description?, teamOwnerId? }`; update accepts the
same fields plus `lifecycle`.

## Importers

<!-- GENERATED:table:Importers -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/importers` | List available importer manifests | Authenticated |
| GET | `/api/v1/importers/:name/schema` | Get an importer's config schema | Authenticated |
| GET | `/api/v1/importer-configs` | List importer configurations (paginated, spec 068) | Authenticated |
| POST | `/api/v1/importer-configs` | Create an importer configuration | `importer:config:create` |
| GET | `/api/v1/importer-configs/:id` | Get an importer configuration | Authenticated |
| PATCH | `/api/v1/importer-configs/:id` | Update an importer configuration | `importer:config:update` |
| DELETE | `/api/v1/importer-configs/:id` | Delete an importer configuration | `importer:config:delete` |
| POST | `/api/v1/importer-configs/:id/convert-secrets` | Convert legacy secret refs to a stored credential | `importer:config:update` |
| POST | `/api/v1/importer-configs/:id/trigger` | Trigger an import run | `importer:run:trigger` |
| GET | `/api/v1/importer-configs/:id/run-aggregates` | Per-day run aggregates for an importer configuration | Authenticated |
| GET | `/api/v1/importer-configs/:id/runs` | List runs for an importer configuration (paginated, spec 068) | Authenticated |
| GET | `/api/v1/importer-configs/:configId/runs/:runId` | Get an import run | Authenticated |
| GET | `/api/v1/importer-configs/:configId/runs/:runId/errors` | List errors for an import run (paginated, spec 068) | Authenticated |
| POST | `/api/v1/importer-configs/:configId/runs/:runId/cancel` | Cancel a running or pending import run | `importer:run:cancel` |
| GET | `/api/v1/importer-sources` | List importer sources (paginated, spec 068) | Authenticated |
| GET | `/api/v1/importer-sources/:id` | Get an importer source | Authenticated |
| GET | `/api/v1/importer-sources/:id/runs` | List runs attributed to an importer source | Authenticated |
| GET | `/api/v1/importer-sources/:id/memberships` | List a source's component and instance memberships with per-source details | Authenticated |
| GET | `/api/v1/importer-sources/:id/collection-scope` | Rehydrate a collection scope draft from a source's memberships (spec 058) | Authenticated |
| POST | `/api/v1/importer-sources/:id/retire` | Explicitly retire an importer source | `importer:source:retire` |
| POST | `/api/v1/importer-sources/:id/reactivate` | Reverse source retirement | `importer:source:reactivate` |
| GET | `/api/v1/hub-targets` | List Hub-managed targets of every kind (paginated) | `importer:target:read` |
| POST | `/api/v1/hub-targets` | Create a Hub-managed target of any registered kind | `importer:target:create` |
| GET | `/api/v1/hub-targets/kinds` | List registered Hub target kinds with their capabilities and profile schema | `importer:target:read` |
| POST | `/api/v1/hub-targets/probe` | Probe a prospective target profile without persisting anything | `importer:target:test` |
| GET | `/api/v1/hub-targets/:id` | Get a target of any kind and how many importer configs use it | `importer:target:read` |
| PATCH | `/api/v1/hub-targets/:id` | Edit a target's label or description (route fields are immutable) | `importer:target:update` |
| DELETE | `/api/v1/hub-targets/:id` | Delete a target that no importer config references | `importer:target:delete` |
| POST | `/api/v1/hub-targets/:id/enable` | Enable a target | `importer:target:update` |
| POST | `/api/v1/hub-targets/:id/disable` | Disable a target (cancels active Hub runs that use it) | `importer:target:update` |
| POST | `/api/v1/hub-targets/:id/test` | Test a target's connectivity | `importer:target:test` |
| GET | `/api/v1/openshift-targets` | List Hub-managed OpenShift targets (paginated; permanent alias of `/hub-targets` for OPENSHIFT) | `importer:target:read` |
| POST | `/api/v1/openshift-targets` | Create an OpenShift target | `importer:target:create` |
| GET | `/api/v1/openshift-targets/:id` | Get an OpenShift target and how many importer configs use it | `importer:target:read` |
| PATCH | `/api/v1/openshift-targets/:id` | Update an OpenShift target's display metadata | `importer:target:update` |
| DELETE | `/api/v1/openshift-targets/:id` | Delete an OpenShift target (blocked while referenced) | `importer:target:delete` |
| POST | `/api/v1/openshift-targets/:id/enable` | Re-enable an OpenShift target | `importer:target:update` |
| POST | `/api/v1/openshift-targets/:id/disable` | Disable an OpenShift target and request cancellation of active Hub work | `importer:target:update` |
| POST | `/api/v1/openshift-targets/:id/test` | Test an OpenShift target (one authenticated GET /version, no inventory) | `importer:target:test` |
| GET | `/api/v1/docker-targets` | List Hub-managed Docker targets (paginated, spec 068) (permanent alias of `/hub-targets` for DOCKER) | `importer:target:read` |
| POST | `/api/v1/docker-targets` | Create a Docker target | `importer:target:create` |
| GET | `/api/v1/docker-targets/:id` | Get a Docker target | `importer:target:read` |
| PATCH | `/api/v1/docker-targets/:id` | Update a Docker target's display metadata | `importer:target:update` |
| DELETE | `/api/v1/docker-targets/:id` | Delete a Docker target (blocked while referenced) | `importer:target:delete` |
| POST | `/api/v1/docker-targets/:id/enable` | Re-enable a Docker target | `importer:target:update` |
| POST | `/api/v1/docker-targets/:id/disable` | Disable a Docker target and request cancellation of active Hub work | `importer:target:update` |
| POST | `/api/v1/docker-targets/:id/test` | Test a Docker target's connectivity (Docker /version only) | `importer:target:test` |
| POST | `/api/v1/docker-targets/probe` | Probe a prospective Docker target profile without persisting anything | `importer:target:test` |
| GET | `/api/v1/importer-configs/:configId/runs/:runId/changes` | Import-run consequential changes (paginated, spec 068) | Authenticated |
<!-- /GENERATED:table:Importers -->

Notes:

- `secretRefs` items: `{ key, env?, file? }` — either `env` or `file` is
  required. Secrets are resolved from environment/files at run time and are
  never stored or logged.
- `POST /importer-configs/:id/trigger` returns `202 { runId }`.
- Run statuses: `PENDING`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`,
  `INTERRUPTED`. Cancelling a non-active run returns `409 RUN_NOT_ACTIVE`;
  triggering while a run is in progress returns `409 RUN_IN_PROGRESS`.

## Credentials

<!-- GENERATED:table:Credentials -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/credentials` | List credentials (paginated, spec 068) | `credential:read` |
| POST | `/api/v1/credentials` | Create a credential | `credential:create` |
| GET | `/api/v1/credentials/:id` | Get credential detail | `credential:read` |
| PATCH | `/api/v1/credentials/:id` | Update, rotate, or revoke a credential | `credential:update` |
| DELETE | `/api/v1/credentials/:id` | Delete a credential | `credential:delete` |
| POST | `/api/v1/credentials/:id/test` | Test a credential | `credential:update` |
<!-- /GENERATED:table:Credentials -->

Notes:

- Credential secret values are **write-only**: they are encrypted at rest
  (AES-256-GCM) and never returned by any endpoint. `keyHints` shows the
  last 4 characters of each stored key for identification; for
  `AGENT_MANAGED` credentials it instead carries the reference source
  type (`env`/`file`) per key.
- `POST /credentials` accepts `{ label, kind?, expiresAt?, secrets? | secretRefMap? }`:
  `kind: "STORED"` (default) requires `secrets: { key: value }`;
  `kind: "AGENT_MANAGED"` requires `secretRefMap: { key: {env|file} }` —
  references resolved on an Import Agent, never secret values.
- Reference names (`secretRefMap`) appear only on detail and mutation
  responses; the list endpoint exposes `keyHints` source types instead.

## Organization

<!-- GENERATED:table:Organization -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/lobs` | List lines of business (paginated, spec 068) | Authenticated |
| POST | `/api/v1/lobs` | Create a line of business | `lob:create` |
| GET | `/api/v1/lobs/:id` | Get a line of business by ID or slug | Authenticated |
| PATCH | `/api/v1/lobs/:id` | Update a line of business | `lob:update` |
| DELETE | `/api/v1/lobs/:id` | Delete a line of business | `lob:delete` |
| GET | `/api/v1/teams` | List teams (paginated, spec 068) | Authenticated |
| POST | `/api/v1/teams` | Create a team | `team:create` |
| GET | `/api/v1/teams/:id` | Get a team by ID or slug | Authenticated |
| PATCH | `/api/v1/teams/:id` | Update a team | `team:update` |
| DELETE | `/api/v1/teams/:id` | Delete a team | `team:delete` |
| GET | `/api/v1/teams/:id/members` | List members of a team | Authenticated |
<!-- /GENERATED:table:Organization -->

`/lobs` and `/teams` share a near-identical CRUD shape. Body:
`{ name, slug?, description? }` (strict — unknown fields rejected); team
writes additionally accept `lobId` (uuid or `null`, must reference an
existing LOB — `null` clears the association). Team reads embed
`lobId` and a resolved `lob {id,name,slug}` summary. Slug
pattern: `^[a-z0-9]+(?:-[a-z0-9]+)*$`.

## Dashboard

<!-- GENERATED:table:Dashboard -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/dashboard/summary` | Dashboard inventory totals | Authenticated |
| GET | `/api/v1/dashboard/gaps` | Catalog gaps (coverage and freshness counts) | Authenticated |
| GET | `/api/v1/dashboard/attention` | Attention worklist, one row per affected item (spec 119) | Authenticated |
<!-- /GENERATED:table:Dashboard -->

## Search

<!-- GENERATED:table:Search -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/search` | Global search (Ctrl+K palette) | Authenticated |
<!-- /GENERATED:table:Search -->

Query params: `q` (required, ≤100 chars), `limit` (1–20, default 8).

## Audit

<!-- GENERATED:table:Audit -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/audit/activity` | Global activity feed (paginated, spec 068) | `audit:feed` |
| GET | `/api/v1/audit/entities/:entityType/:entityId` | Per-entity history (paginated, spec 068) | Authenticated |
| POST | `/api/v1/audit/corrections` | Append a correction entry | `audit:correct` |
<!-- /GENERATED:table:Audit -->

## Suggestions

Staged `DEPENDS_ON` edge suggestions (ADR-113): the server-generated
candidate queue. Reads are open to any authenticated role; accept, dismiss,
and rescan require the edge-write permission. `PENDING` is the only
actionable state — `ACCEPTED`, `DISMISSED`, and `SUPERSEDED` are terminal
and decided pairs never resurface.

<!-- GENERATED:table:Suggestions -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/suggestions` | List staged suggestions (paginated — edge or dependency queue) | Authenticated |
| POST | `/api/v1/suggestions/:id/accept` | Accept a suggestion — wires the real DEPENDS_ON edge | `product:edge:add` |
| POST | `/api/v1/suggestions/:id/dismiss` | Dismiss a suggestion permanently | `product:edge:add` |
| POST | `/api/v1/suggestions/rescan` | Run a whole-catalog generation pass | `product:edge:add` |
| GET | `/api/v1/suggestions/dependencies/groups` | Pending dependency suggestions grouped per library (spec 075) | Authenticated |
| POST | `/api/v1/suggestions/dependencies/:id/accept` | Accept a dependency suggestion — wires the real edge | `component:edge:add` |
| POST | `/api/v1/suggestions/dependencies/:id/dismiss` | Dismiss a dependency suggestion permanently | `component:edge:add` |
| POST | `/api/v1/suggestions/dependencies/bulk` | Decide every pending suggestion for one library (spec 075) | `component:edge:add` |
<!-- /GENERATED:table:Suggestions -->

## Agents

Import Agent management (ADR-116, spec 025): remote agents that enroll via a
single-use token and hold an outbound WebSocket session. Admin-only.
Enrollment tokens and credential material are shown once at issuance and
never retrievable from any endpoint.

<!-- GENERATED:table:Agents -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/agents` | List import agents (paginated, spec 068) | `agent:read` |
| POST | `/api/v1/agents` | Create an import agent | `agent:create` |
| GET | `/api/v1/agents/:id` | Get an import agent | `agent:read` |
| PATCH | `/api/v1/agents/:id` | Update an import agent | `agent:update` |
| DELETE | `/api/v1/agents/:id` | Delete an import agent | `agent:delete` |
| GET | `/api/v1/agents/:id/configs` | Importer configs bound to an agent | `agent:read` |
| GET | `/api/v1/agents/:id/runs` | Runs executed by an agent | `agent:read` |
| GET | `/api/v1/agents/:id/sessions` | Agent connection history | `agent:read` |
| POST | `/api/v1/agents/:id/enroll` | Issue a fresh enrollment token (credential rotation) | `agent:update` |
| POST | `/api/v1/agents/:id/revoke` | Revoke the agent credential | `agent:update` |
| POST | `/api/v1/agent/enroll` | Exchange an enrollment token for a durable agent credential | Public |
| GET | `/api/v1/agent/stream` | Agent control stream (WebSocket upgrade) | Agent credential |
<!-- /GENERATED:table:Agents -->

## URL checks

URL Check monitoring (ADR-123, spec 051): per-ComponentInstance HTTP(S)
probes on a shared schedule and vantage (Hub by default, or a selected
Import Agent). Reads are open to any authenticated role; writes require
the URL check permissions. Observation history is retained for 30 days.
`authConfig` carries credential key names only — never secret values.

<!-- GENERATED:table:URLChecks -->
| Method | Path | Description | Access |
|---|---|---|---|
| GET | `/api/v1/components/:componentId/monitoring-setup` | Get the component's URL check monitoring setup | Authenticated |
| PUT | `/api/v1/components/:componentId/monitoring-setup` | Upsert monitoring defaults (cadence, vantage, agent) | `monitoringSetup:update` |
| GET | `/api/v1/components/:componentId/url-checks` | List URL checks for a component (with latest, 24h summary, and recent observations) | Authenticated |
| POST | `/api/v1/components/:componentId/url-checks` | Create a URL check on a component instance | Authenticated |
| GET | `/api/v1/url-checks/:id` | Get a URL check | Authenticated |
| PATCH | `/api/v1/url-checks/:id` | Update a URL check (incl. enable/disable) | Authenticated |
| DELETE | `/api/v1/url-checks/:id` | Delete a URL check and its observations | Authenticated |
| GET | `/api/v1/url-checks/:id/metrics` | Per-check availability, error rate, and latency percentiles | Authenticated |
| GET | `/api/v1/url-checks/:id/observations` | Observation history (desc by scheduledAt, cursor-paginated) | Authenticated |
<!-- /GENERATED:table:URLChecks -->
