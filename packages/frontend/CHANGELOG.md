# @componode/frontend

## 1.1.0

### Minor Changes

- dc07ca0: Agent-managed credentials (spec `026-agent-managed-credentials`, ADR-117): `AGENT_MANAGED` credential rows hold secret references (`env`/`file`) resolved on the agent host — values never cross the hub-agent channel. Remote `credential.test` dispatch over the agent stream.
- dc07ca0: Agent operations observability (spec `028-agent-operations-observability`, ADR-116 Amendment 3, protocol v2): agent-side GET-only ops listener (`/healthz`, `/readyz`, `/metrics`), heartbeat `ops` snapshots surfaced as `reportedStatus`, and hub dispatch-wait/job-duration/last-contact metrics.
- 5fc108c: Catalog bootstrap (spec `021-catalog-bootstrap`, ADR-114): the meaning layer no longer starts at zero — import an existing application inventory declaratively.

  - `POST /products/bootstrap` accepts a YAML or JSON document declaring products (name, type, description, owner slugs, tags, criticality, `sunsetAt`) plus `dependsOn` component refs resolved by slug → name → `externalId`. Strict whole-document validation first, then best-effort apply: products upsert by derived slug, unresolved refs land in the `{created, updated, edgesAdded, skipped}` report — never fabricated, never fatal. No `COMPOSES`/`CONSUMES_FROM` in the file, no implicit entity creation.
  - `?dryRun=true` returns the identical report with zero writes; re-importing an unchanged file reports all zeros and writes no audit rows.
  - Components list → **Create product** wires a new product to every checked `ACTIVE` component in one transaction; the dependency picker now accepts a checked set via `componentIds[]` (or a single `componentGroupId` — never both).

- 5fc108c: Catalog coverage & hygiene (spec `023-coverage-and-hygiene`): a read-only derived layer showing how complete the catalog is and where the next curation action is.

  - Dashboard **Catalog coverage** card: wired share of the default-visible component set, plus non-retired products missing an owner, a dependency surface, or a description — every figure links to its filtered worklist; zero denominators render `—`, never `0%`.
  - New list facets: `/components?wired=unwired` (the gap worklist; group-reached components count as wired, pending suggestions don't) and `/products?missing=owner,description,…` (OR'd gap facets).
  - **Completeness chip** on product rows and detail headers — three independent facets (owner / description / dependency surface), no score.
  - `consumedByCount` on platform list rows and detail — how many products hold a `CONSUMES_FROM` edge on the platform.
  - Overdue `sunsetAt` on non-retired products and components joins the dashboard attention feed below operational items. All figures computed on read — nothing persisted, nothing can go stale.

- f3ef2f2: Application credential store for integration secrets (spec `013-credential-store`, ADR-107):

  - New `Credential` entity stores encrypted key/value bundles in PostgreSQL (AES-256-GCM, `v1` envelope) with metadata, key hints, expiry, last-used tracking, and audit — values are write-only and never appear in API responses, logs, or audit payloads.
  - Master key resolved from `COMPONODE_SECRETS_KEY`, `SECRETS_DIR/master.key`, or auto-generated into an existing `SECRETS_DIR`; empty-store degraded mode and dual-key rotation via `COMPONODE_SECRETS_KEY_PREVIOUS`. Back up the database and `master.key` as a single recovery unit.
  - Importer configs accept `credentialIds` alongside legacy `secretRefs`; importer manifests declare required `secrets` keys. Runs stamp used credential IDs and update `lastUsedAt`. Duplicate keys, missing credentials, revoked credentials, and uncovered required keys fail before execution.
  - `POST /credentials/{id}/test` probes credentials through an optional importer `testSecrets` hook (GitHub ships a minimal authenticated rate-limit probe).
  - OIDC client secret can reference a stored credential via `clientSecretCredentialId`; the env `clientSecretRef` remains as a deprecated fallback.
  - **Deprecation notice**: `env`/`file` `secretRefs` on importer configs and the OIDC `clientSecretRef` are deprecated. Use `POST /importer-configs/{id}/convert-secrets` to migrate legacy references into stored credentials.

- dc07ca0: Detail reads and audit feed names (spec `033-detail-reads-feed-names`, gaps G7/G8/G9/G11): `GET /teams/:id` and `GET /lobs/:id`; team/LOB/component-group detail reads resolve id-or-slug; audit feed, entity history, and run changes carry server-resolved `entityName`/`fromEntityName`/`toEntityName`.
- d4fbcf2: Edge-rule ergonomics (spec `018-edge-rule-ergonomics`, ADR-109):

  - Any `DigitalProduct` type may now be a `COMPOSES` parent — the
    `COMPOSES_PARENT_TYPE` rejection is removed. `COMPOSES` is a general DAG
    guarded only by self-edge rejection (`422 INVALID_EDGE_TYPE`) and cycle
    detection (`409 CYCLE_DETECTED`), both unchanged.
  - Retyping a product to `PLATFORM` is no longer blocked by its `COMPOSES`
    children; retyping a `CONSUMES_FROM` target away from `PLATFORM` is still
    blocked (`409 TYPE_CHANGE_BLOCKED`).
  - The "Composes" edge picker is enabled for every product type — the
    "only Business Capability and Customer-Facing" gate is gone.

- 174ab5e: Staged edge suggestions (spec `022-edge-suggestions`, ADR-113): the server generates `DEPENDS_ON` candidates from stored catalog data and humans decide each one — the meaning layer no longer starts completely manual.

  - `GET /suggestions` lists the review queue (`PENDING`, score-desc, `RETIRED` endpoints excluded) or the permanent `DISMISSED` history; `POST /suggestions/{id}/accept` wires the real edge through the standard edge path (same audit trail) and marks the row `ACCEPTED`; `POST /suggestions/{id}/dismiss` marks it `DISMISSED` irreversibly. Reads need any authenticated role; decisions need `product:edge:add`.
  - Candidates are scored on three signals — name-token containment (`NAME_MATCH`), tag/topic overlap (`TOPIC_TAG_MATCH`), and Kubernetes namespace overlap (`NAMESPACE_MATCH`) — above a 0.5 floor, staged as one row per `(product, component)` pair.
  - Pairs covered by a real or `ComponentGroup` edge become `SUPERSEDED` tombstones; decided pairs never resurface and deleted edges never regenerate. Generation runs after successful import runs, on product/component signal-affecting writes, and on demand via `POST /suggestions/rescan`.
  - New `/suggestions` page (Catalog nav): score-sorted pending queue with reason chips and per-row accept/dismiss for `EDITOR+`, plus a dismissed-history filter showing the decider and time.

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

- 76a10c2: Group dependencies and derived product health (spec `019-group-deps-health`, ADR-110/ADR-112):

  - `DEPENDS_ON` may target a `ComponentGroup` (`POST /products/{id}/depends-on {componentGroupId}`) or a bulk component list (`{componentIds[]}`, applied atomically with one audit row per edge). Group edges expand to current members at read time; dependency rows now carry `sources[]` attribution (`DIRECT` / `GROUP` / `INHERITED`) instead of `via`, and product detail exposes `dependsOnGroups`.
  - `DELETE /products/{id}/depends-on/{targetId}` is kind-discriminated (`?kind=component|group`); group-edge audit entries use `toEntityType: "component_group"`.
  - Product deletion counts group edges (`409 REFERENCED`); component-group deletion is blocked while depended on (`409 REFERENCED` naming the products) — retire instead.
  - Derived read-only product `health` (`{status, perEnv, sourceCount}`) on product detail, `status` on product list rows, and `PRODUCT_ERROR` items in the dashboard attention feed. Worst-of `ERROR > STOPPED > RUNNING`, production-first headline, `GONE`/`RETIRED`-component instances excluded; `null` renders as "—".
  - The dependency edge picker offers component groups alongside components with member counts.

- b3c6eea: Import Agent foundation (spec `025-import-agents-foundation`, ADR-116): the hub can now reach private, egress-only networks — a `componode-agent` process inside the network discovers assets locally and connects out over a single authenticated WebSocket.

  - **Lifecycle API**: admins create, list, inspect, update, revoke, rotate, and delete Import Agents under `/api/v1/agents`. Creation/rotation return single-use enrollment material plus a copy-ready `docker run` command — tokens are stored hashed, shown once, and expire unused after 24h.
  - **Enrollment & stream**: `POST /agent/enroll` exchanges the token for a durable bearer credential; `GET /agent/stream` upgrades to WebSocket and enforces a lockstep `hello` handshake — protocol version and the exact importer name/version set must match or the stream rejects with `version_mismatch`/`importer_mismatch`.
  - **Presence & sessions**: agents report `CONNECTED`/`OFFLINE`/`NEVER_CONNECTED`; every stream lands an `agent_sessions` history row. Hub restart reconciles orphans; a second connection supersedes the first; `lastSeenAt` tracks the last accepted frame and a sweep closes stale sessions as `heartbeat_timeout`.
  - **UI**: Agents settings page lists agents with live status, last-seen, and capability counts; the detail page shows session history, revoke/rotate/delete lifecycle actions, and a show-once enrollment dialog with the install command.
  - **Agent runtime**: new `@componode/agent` package — enrolls over HTTP, persists the credential at `0600`, connects WSS with heartbeats and retry backoff, and fails closed (refuses non-loopback `http://`, honours `CA_BUNDLE`/proxy env vars, exits with distinct codes for credential/protocol/superseded terminal reasons). Ships as a non-root Alpine-based Docker image via `Dockerfile.agent`.
  - Job dispatch, remote import execution, and agent-managed credentials are intentionally deferred to specs 026/027.

- dc07ca0: Per-day importer run aggregates (spec `031-importer-run-aggregates`, gap G1): `GET /importer-configs/:id/run-aggregates?days=N` returns zero-filled daily buckets powering the importer-card sparkline.
- 5fc108c: Guided Platform Product workflow (spec `020-platform-product-workflow`, ADR-017): shared components stop being invisible — Componode detects them and turns them into governed platform products.

  - `GET /components/platform-candidates` lists active components with direct `DEPENDS_ON` edges from two or more active products, naming the dependent products (group-reach doesn't count — direct edges only).
  - `POST /components/{id}/promote-to-platform` creates the `PLATFORM` product, wires its own `DEPENDS_ON` edge, and rewrites chosen consumers to `CONSUMES_FROM` — one atomic transaction, all-or-nothing. Consumers can be individually opted out and keep their direct edge.
  - The dashboard gains a **Platform candidates** worklist, and every active component's detail page offers **Promote to platform** — promotion works even with zero consumers.

- 87879bf: Practical catalog metadata (spec `017-product-metadata`, ADR-111):

  - Digital products and components gain optional curated `links` (titled http/https references, ≤20, order-preserving), `tags` (normalized lowercase, ≤20, `[a-z0-9][a-z0-9._:-]{0,31}`), and `sunsetAt` (display-only date); products additionally gain `criticality` (`CRITICAL`/`HIGH`/`MEDIUM`/`LOW`).
  - `GET /products` supports `?tag=` and `?criticality=` filters; `GET /components` supports `?tag=` — all exact-match on normalized values.
  - `PATCH /components/:id` generalizes to a curated update (metadata plus group/owner assignment); component detail pages get an edit surface.
  - Detail pages render links cards (safeUrl-validated), tag chips, criticality badges, and a three-state sunset badge (`Sunset in {n}d` amber ≤30d, `Sunset overdue` red, suppressed when RETIRED); list pages gain tag/criticality filters and badges.
  - Metadata changes write `entity_changes` audit rows; importer reconciliation never touches curated fields (FR-015).

- dc07ca0: Remote import execution (spec `027-remote-import-execution`, ADR-116 Amendment 2): importer configs bound to an agent run on that agent — `job.assign`/streamed asset batches/cancel frames, hub-owned capacity and dispatch timeouts (`AGENT_UNAVAILABLE`, `AGENT_INCOMPATIBLE`, `AGENT_LOST`).
- 8af31a3: Schema-driven importer forms (spec `037-schema-driven-importer-forms`, gap G13): the importer create/edit form now renders typed scope controls — text/URL inputs, dropdowns, switches, list editors — generated from each importer's serialized `configSchema`, with required markers, schema defaults materialized, per-field JSON fallback for complex fields, an "Unrecognized fields" block for stored keys outside the schema, and a lossless "Edit as JSON" mode.
- dc07ca0: Self-service profile update (spec `030-self-service-profile`, gap G14): `PATCH /users/me` bound to the session user behind a strict `updateSelfSchema` (`displayName` + `email` only).
- dc07ca0: Session visibility metadata (spec `032-session-visibility`, gap G2): sessions persist `userAgent` + `ip` at creation; lists return a parsed `device` label, `ip`, `userId`, and a caller-relative `current` marker.
- dc07ca0: Team ↔ LOB association (spec `034-team-lob-association`, gap G12): optional `teams.lobId` (migration 021, ADR-077 Amendment 1, `ON DELETE SET NULL`); team reads embed a resolved `lob` summary and the product form groups its team picker by the selected LOB.
- dc07ca0: Emerald brand palette, faceted filters, and mobile nav drawer (spec `015-ui-refresh`).
- dc07ca0: v1.1.0 UX baseline (spec `029-ux-rewrite`): the v0 design system ported under `/ux` and wired to the live API — dashboard, product authoring/promote/bootstrap/history, components, groups, suggestions, activity, import operations, org, and settings. Missing backend capabilities render flagged fallbacks tracked in `researches/ux-rewrite-gaps.md`.

### Patch Changes

- dc07ca0: Pinned shell chrome and width-aware sidebar (spec `014-bugfix-app-shell`).
- dc07ca0: Omit `Content-Type` on body-less API requests (spec `012-bugfix-empty-body-content-type`).
- dc07ca0: Fix first-login bounce caused by a stale session cache (spec `016-bugfix-login-redirect`).
- 75acf27: User-creation dialog surfaces server validation detail (bugfix 035): VALIDATION_FAILED `invalid-params`/`details` render inline per field instead of a bare "Invalid input" toast; the username `pattern` is escaped for the `v` flag so client-side validation runs again; password `minLength` matches `PASSWORD_MIN_LENGTH` (12).
- 162d2f5: Bugfix batch 036 (UX findings): login redirect on expired session instead of blank page; Radix checked-state colors on radio/switch/checkbox; password 12-char policy surfaced (ADR-099); add-forms no longer leak previous values; strict-schema payload fixes (product lifecycle, credential kind, route id leaks, reset token); scope-validation errors now carry field detail; importer scope shows required keys + template; component edit dialog added.
- 667ba4c: Fix horizontal page overflow at narrow viewports (#298): the detail-page tab bar (`TabsList`) is now capped at its container width and scrolls internally when the tab row is too wide — previously it extended past the viewport at exactly 768px (iPad portrait), causing an 18px horizontal page scroll.
- 5f05d6d: Product topology now shows direct Component `DEPENDS_ON` targets in a "Depends on components" lane (spec 061, ADR-127 Amendment 2) — a product whose only relations are component dependencies no longer renders a false "No relationships yet" empty map. Component nodes carry operational status, inspection, `+N` expansion, and Open-component navigation; group-mediated and `COMPOSES`-inherited components stay out of the lane.
- a33d4f0: fix(ux): 1.1.0-vs-v0 conformance batch (spec 038) — slug-keyed attention links, wired dead controls, GONE/RETIRED opt-ins, neutral enum fallbacks, product-map relations + ADR-118, gap registry G21-G32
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
