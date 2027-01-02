---
title: Roadmap
description: Shipped features and what is next.
---

# Componode Roadmap

Development proceeds as sequential spec-kit features under `specs/`. This
file tracks shipped and upcoming work — update it when a spec completes.

## Shipped

- `001-foundation` — core contracts, 24-table schema, auth, RBAC,
  observability.
- `002-importer-framework` — run service, scheduler, registry,
  reconciliation.
- `003-component-catalog` — component/instance services + UI, the 7 v1
  importers.
- `004-ux-shell` — sidebar shell, dark mode, dashboard, Ctrl+K search.
- `005-product-hierarchy` — product tree, typed edges, LOB/Team ownership.
- `006-audit-settings` — audit tables, activity feed, admin settings.
- `007-deployment-cicd-docs` — Docker Compose packaging, CI/CD, docs.
- `008-rfc-7807-errors` — RFC 7807 Problem Details across the API.
- `009-bugfix-spa-csrf` — SPA fallback + CSRF double-submit protection.
- `010-security-hardening` — remediation of the 2026-09 security assessment
  (OIDC verification, hashed sessions, SSRF guard, TLS defaults).
- `011-github-importer-expansion` — org accounts, billing snapshots,
  environment instances, GHES support.
- `012-bugfix-empty-body-content-type` — `Content-Type` handling on body-less
  requests.
- `013-credential-store` — encrypted in-app credential store (ADR-107).
- `014-bugfix-app-shell` — pinned shell chrome, width-aware sidebar.
- `015-ui-refresh` — emerald brand palette, faceted filters, mobile nav
  drawer.
- `016-bugfix-login-redirect` — first-login bounce caused by a stale session
  cache.
- `017-product-metadata` — practical catalog metadata: curated links, tags,
  product criticality, and display-only `sunsetAt` on products and
  components (ADR-111). Importer reconciliation never clobbers curated
  fields.
- `018-edge-rule-ergonomics` — any product type may be a `COMPOSES` parent
  (ADR-109); `CONSUMES_FROM` → `PLATFORM` unchanged. Platforms can finally
  compose their parts.
- `019-group-deps-health` — `DEPENDS_ON` may target a `ComponentGroup`
  (ADR-110: persisted group edges, read-time expansion with `sources[]`
  attribution, kind-discriminated removal, `componentIds[]` bulk wiring,
  delete guards both directions) and every product gets a derived read-only
  health rollup (ADR-112: production-first worst-of, `GONE`/`RETIRED`
  excluded) on detail, list, and the dashboard attention feed.
- `020-platform-product-workflow` — the full guided Platform Product
  workflow (ADR-017): a dashboard worklist detects components depended on
  by ≥2 products, and one atomic promotion creates the `PLATFORM` product,
  wires its `DEPENDS_ON` edge, rewrites chosen consumers to
  `CONSUMES_FROM`, and prompts for LOB/Team ownership. Promotion is also
  reachable from every component's detail page.
- `021-catalog-bootstrap` — practical-DPAM cold start (ADR-114): a
  declarative YAML/JSON bootstrap endpoint upserts products by derived slug
  and wires `DEPENDS_ON` edges by component slug/name/externalId, with
  strict whole-document validation, per-item atomicity, dry-run previews,
  and an idempotent `{created, updated, edgesAdded, skipped}` report; the
  Components list can create a product from checked components in one
  transaction, and the dependency picker wires multiple components per
  action.
- `022-edge-suggestions` — staged, human-reviewed `DEPENDS_ON` candidates
  (ADR-113): server-generated from name/topic-tag/namespace signals on
  import completion, product writes, and rescan; accept wires through the
  normal edge path with audit, dismiss is permanent, and `SUPERSEDED`
  tombstones keep covered or deliberately unwired pairs from regenerating.
- `023-coverage-and-hygiene` — read-only coverage layer: dashboard
  catalog-coverage figures wired to filtered worklists (`wired`/`unwired`
  component facet, `missing` product facet), a per-facet completeness chip
  on product rows and detail headers, platform consumer counts, and
  overdue-`sunsetAt` items in the attention feed — all derived per read,
  no persisted state.
- `024-alibaba-cloud-importer` — the eighth in-tree importer
  (`@componode/importer-alibaba-cloud`, ADR-115): Resource Center
  `SearchResources` backbone discovers an account's resources across all
  regions, `sts:GetCallerIdentity` powers the credential test and the
  ACCOUNT component, `GetResourceCounts` feeds a coverage summary that
  surfaces unmapped `ACS::*::*` skips, and opt-in
  `enrichResources`/`includeCosts` (`GetResourceConfiguration`,
  `DescribeInstanceBill`) degrade to capability markers. Adds the
  `ALIBABA_CLOUD` provider constant, metadata, and CHECK-constraint
  migration.
- `025-import-agents-foundation` — Import Agents (ADR-116): an agent process
  inside private/egress-only networks enrolls with a single-use token,
  receives a durable bearer credential, and streams to the hub over an
  outbound WebSocket with a lockstep `hello` handshake (protocol version +
  exact importer manifest). Hub tracks presence (`CONNECTED`/`OFFLINE`/
  `NEVER_CONNECTED`), session history, and six audited lifecycle actions;
  the UI adds agent management with a show-once enrollment dialog and
  copy-ready install command. Job dispatch is deferred to 027.
- `026-agent-managed-credentials` — a second credential kind beside
  `STORED` (ADR-117): `AGENT_MANAGED` rows hold only secret _references_
  (`env` names or files under the agent's `SECRETS_DIR`); values resolve
  on the agent host at test time and never cross the hub-agent channel.
  Kind is immutable and executor-checked (`AGENT_MANAGED` requires
  agent-bound configs; `STORED` can't bind to them; OIDC stays `STORED`).
  Remote `credential.test` dispatches over the agent stream with
  coverage checks (`CREDENTIAL_MISSING_KEY`), dispatch-time audit +
  `lastUsedAt`, timeout/disconnect handling, and sanitized,
  path-and-value-free errors both directions. Job dispatch and run-time
  secret delivery remain 027.
- `027-remote-import-execution` — bound configs run on the agent (ADR-116
  Amendment 2): `job.assign`/`job.ack`/`asset.batch`/`phase`/`run.error`/
  `run.complete`/`cancel` frames are live; the hub dispatcher owns capacity
  (per-agent `maxConcurrentJobs`), dispatch/ack timeouts
  (`AGENT_UNAVAILABLE`), NACK→errorType mapping (`AGENT_INCOMPATIBLE` /
  `SECRET_RESOLUTION_FAILED`), session-lifeline failures (`AGENT_LOST`,
  never resumed), and agent-stream cancellation. Configs gain an
  Execution selector with save-time and dispatch-time policy gates;
  runs, agents, configs, and the dashboard all name the executor
  (`OFFLINE_AGENT` attention item).
- `028-agent-operations-observability` — operational visibility for Import
  Agents (ADR-116 Amendment 3, protocol v2): the agent runs an
  unauthenticated, GET-only ops listener (`/healthz`, `/readyz`,
  `/metrics` — `AGENT_OPS_*` envs, non-fatal bind, Docker HEALTHCHECK)
  with a nine-series local metric catalog; every heartbeat carries an
  `ops` snapshot (uptime, active jobs, cumulative job/asset/credential-
  test/secret-resolution/reconnect counters) persisted to
  `import_agents."reportedStatus"` and surfaced labeled agent-reported on
  `GET /agents/{id}` and `GET /agents` alongside `lastHeartbeatAt` and
  `lastDisconnectReason`; the hub gains dispatch-wait, remote-job-
  duration, session-duration, and last-contact series, and the UI shows
  an Agent-reported block with a stale-heartbeat signal plus a
  last-disconnect column. Remote Import Agents program complete.
- `029-ux-rewrite` — the v1.1 UX baseline: the v0 prototype ported under
  `/ux` (design tokens, primitives, and patterns scoped to `.ux-root`)
  and wired to the live API — dashboard, products (authoring, promote,
  bootstrap import, history), components, component groups, suggestions,
  activity, import operations (importers, runs, agents), org, and
  settings. Backend capabilities the API lacks render flagged fallbacks
  tracked in `researches/ux-rewrite-gaps.md`.
- `030-self-service-profile` — first ux-rewrite gap resolution (G14):
  `PATCH /users/me` bound to the session user behind a strict
  `updateSelfSchema` (`displayName` + `email` only — privileged keys
  rejected, not stripped), reusing `updateUser` for identical audit
  attribution; the profile page uses the self path for all roles and the
  `profileSelfEdit` fallback is retired.
- `031-importer-run-aggregates` — ux-rewrite gap G1: `GET
/importer-configs/:id/run-aggregates?days=N` returns zero-filled
  per-day run buckets (runs, failed count, asset created/updated sums)
  computed server-side; the importer-card sparkline renders live data and
  `historyAggregates` is on.
- `032-session-visibility` — ux-rewrite gap G2: sessions persist
  `userAgent` + `ip` at creation (migration 020); session lists return
  `device` (parsed label), `ip` location, `userId`, and a caller-relative
  `current` marker — all four session flags on.
- `033-detail-reads-feed-names` — ux-rewrite gaps G7/G8/G9/G11:
  `GET /teams/:id` and `GET /lobs/:id` ship; all three detail reads
  (teams, LOBs, component groups) resolve id-or-slug so `/ux/*/:slug`
  pages drop list-and-match; audit feed, entity history, and run changes
  carry server-resolved `entityName`/`fromEntityName`/`toEntityName`
  (read-time lookup — history and renames covered, null fallback on
  unresolvable rows).
- `034-team-lob-association` — ux-rewrite gap G12: `teams.lobId` links a
  team to at most one LOB (migration 021, ADR-077 Amendment 1 — advisory,
  `ON DELETE SET NULL`, not counted in the LOB delete guard); team writes
  accept and validate it, team reads embed a resolved `lob` summary. The
  product form groups its team picker by the selected LOB (that LOB's
  teams first, all others reachable below — nothing hidden), the team
  dialog assigns the association, team detail shows its LOB, and LOB
  detail/grid list their teams.
- `035-bugfix-user-form-validation` — user creation surfaces server
  validation detail: `VALIDATION_FAILED` `invalid-params`/`details` render
  inline per field (not a bare "Invalid input" toast), the username
  `pattern` is escaped for the `v` flag, and password `minLength` matches
  `PASSWORD_MIN_LENGTH`.
- `036-bugfix-ux-findings` — UX findings batch F001–F012: session-expiry redirect, checked-state controls, password policy surfacing, stale form state, strict-schema payload fixes, scope-validation detail, importer scope hints, credential rotate, component edit dialog.
- `037-schema-driven-importer-forms` — last ux-rewrite backend gap (G13):
  the importer create/edit form renders typed scope controls generated
  from each manifest's serialized `configSchema` — text/URL inputs,
  dropdowns, switches, list editors, required markers, materialized
  defaults, a per-field JSON fallback for complex fields, an
  "Unrecognized fields" block for stored keys outside the schema, and a
  lossless Edit-as-JSON mode. Frontend-only.

- `038-ux-11-conformance` — v1.1.0-vs-v0 conformance corrections: defect fixes (slug-keyed attention links, wired password-reset, `replaced` disconnect META, LOB delete guard, GONE/RETIRED opt-ins, breadcrumbs, ForbiddenState coverage, importer lastRun + convert-secrets, promote slug field error, feed sentences, ErrorState boundary), restorations (auth checklist/shell/footer, credentials alert, radius scale, command-menu adornments, org table columns, session device/location), product-map relations canvas ratified by ADR-118, and gap registry G21–G32 with flag gates — no dead controls or unbacked renders ship.

- `039-list-enrichment` — backend rollups behind the spec-038 flag gates: `worstStatus` + `lastSeenAt` on `GET /components`, `memberCount` + `componentCount` on `GET /teams`; `componentListHealth`, `componentListLastSeen`, `teamMemberCounts` flipped ON; G21 + G22 resolved.

- `040-dashboard-intelligence` — backend fields behind the spec-038 flag gates: `deltas` (trailing-7-day created counts) on `GET /dashboard/summary`, `AttentionItem.detail` + the `CREDENTIAL_EXPIRING` kind (30-day window, ranked above sunsets — ADR-116 Amendment 4), `createdBy` + `enrollmentExpiresAt` on the agent read; `statDeltas`, `attentionDetail`, `credentialExpiring`, `agentEnrolledBy` flipped ON; G23–G25 resolved.

- `041-display-prefs` — client-side only: `useUxPrefs` seam consumes `ux.prefs` app-wide — compact table density and reduce-motion via `data-*` root attributes + stylesheet rules, `RelativeTime` renders absolute when the pref is off; `displayPrefs` flag removed; G20 resolved.

- `042-catalog-authoring` — the three remaining ux-rewrite feature gaps: `POST /components` (`component:create` → EDITOR, ADR-054 Amendment 1) + "Add manually"/"New group" dialogs (G29); product-detail Relations card wiring `useAddEdge`/`useRemoveEdge` with kind-aware targets and surfaced `409 CYCLE` (G31); suggestions Pending/History tabs via a new `DECIDED` status filter spanning all terminal states (G32, ADR-113 amendment). `manualEntityCreate` + `suggestionsHistory` flags removed.

- `045-importer-source-migration` — Wave B of the Docker importer program:
  all 8 in-tree importers adopt `reportsSourceIdentity` with per-importer
  identity keys (ADR-120) — github `{canonicalBase}#org:{id}`/`#login:`
  fallback, alibaba-cloud STS accountId, azure subscriptionId, aws/k8s/mcp
  `sourceKey`-or-endpoint, api-url/web-url canonical URL. `{identity}::{id}`
  externalId qualification where IDs are source-local, adopt-on-report
  matching, `sourceDetails` → membership `details`, and migration 023 —
  derivable-only Source+membership backfill with `LEGACY_UNATTRIBUTED`
  preserved and no batch rekey.
- `044-importer-source-core` — the generic ImporterSource core (ADR-119):
  durable `importer_sources` with `ACTIVE`/`UNMONITORED`/`RETIRED`
  lifecycle and one-config binding, `reportSourceIdentity` +
  `resolveTarget` on the importer context, `targetRefKey` +
  `reportsSourceIdentity` manifest fields, durable Source→Component/
  Instance memberships, source-scoped reconciliation (legacy
  `sourceId NULL` path untouched), `import_runs.sourceId` durable with
  `configId` nullable `ON DELETE SET NULL`, Source list/detail/runs/
  retire/reactivate API, agent-local target registry with
  fail-before-network preflight + `source.identity` frame (protocol v3).
- `043-importer-source-adrs` — decision-record wave for the Docker
  importer program: ADR-119 (ImporterSource identity/lifecycle,
  source-scoped reconciliation, run-history retention, Agent target
  resolution) plus amendments to ADR-035/036/037/047/056/065/077/116;
  contract-first admission of `@componode/importer-docker` to the
  lockstep set. Docs-only — no runtime code.

- `046-docker-workload-inventory` — Wave C of the Docker importer
  program: `@componode/importer-docker` in lockstep (core/backend/agent);
  agent-only execution (`requiresAgent` manifest flag, ADR-121);
  `docker-targets.json` profiles — socket/npipe, verified mTLS TCP,
  pinned-host-key SSH, allowlisted named Context; `targetRefKey` +
  `resolveTarget` + credential-test preflight; `docker-engine:{/info.ID}`
  source identity; `CONTAINER` workload components + per-container
  instances; opt-in `PACKAGE_REGISTRY` image inventory; minimization
  allowlist (no env vars/raw paths/health output);
  `docs/importers/docker.md`.
- `047-docker-source-health` — Wave D of the Docker importer program:
  `rawConfig.dockerObservation` allowlisted snapshot (engine state +
  latest health facts, never health output/test commands/stats/events);
  health-aware `InstanceStatus` mapping (unhealthy/OOM → `ERROR`,
  rendered on instance detail; ADR-121 Amendment 1, ADR-112 rollup
  verified); generic ImporterSource UI at `/sources` +
  `/sources/:id` (identity, bound config, runs, memberships,
  ADMIN-gated retire/reactivate, rebind-on-report reattach); and
  user-confirmed `compose:`/`service:` tag suggestions in the
  component edit dialog.

- `048-docker-swarm-inventory` — Wave E of the Docker importer program:
  Swarm auto-discovery on manager endpoints (`ControlAvailable` gate on
  the already-fetched `/info`, zero extra calls otherwise; API v1.41
  floor for `ServiceStatus`), `CONTAINER_ORCHESTRATION` services with
  aggregate instances + replica-derived status (`swarmObservation`),
  `COMPUTE` nodes (`swarmNodeObservation`), metadata-only `SECRET`
  secrets + bounded secret/config references; ADR-121 Amendment 2.

- `049-docker-hub-execution` — Docker importer runs on the Hub or an
  Import Agent: database-backed `docker_targets` registry (immutable
  `targetId`, strict transport profiles, no secrets), ADMIN target
  CRUD/enable/disable/test APIs + management screens, Hub target picker
  in the importer form, `importer:target:*` permissions, `TARGET_*`
  errors, `cancelReason` on runs, `docker_target` audit events, and
  deployment docs for opt-in socket/context access — the default Compose
  stack still mounts no Docker socket; ADR-122.
- `050-bugfix-codeql-sanitize` — CodeQL `js/incomplete-sanitization`
  findings on the importer-docs generator: shared `mdCell()` escape
  (backslash-first ordering) plus a unit regression test.
- `051-url-check-monitoring` — unified HTTP(S) URL Check monitoring
  (ADR-123, ADR-124): per-ComponentInstance checks with independent probe
  history on a shared per-Component monitoring setup (default 5-minute
  cadence, Hub or Import Agent vantage — agent probes ride new
  `url_check.probe`/`url_check.probe.result` stream frames correlated by
  `probeId`, protocol v4), GET/HEAD with no redirects and no body
  retention, per-check success policy (2xx default) plus optional
  availability target, availability/error-rate/coverage-gap and
  p50·p95·p99 TTFB over rolling 24h/7d/30d with 30-day observation
  retention, `MISSED` rows for scheduled-but-unexecuted slots
  (conservative SLI, shown as a distinct coverage gap), API-category auth
  (Basic/Bearer/custom headers via reusable Credentials —
  `Authorization` reserved, agent vantage requires `AGENT_MANAGED`),
  `component_monitoring_setups`/`url_checks`/`url_check_observations`
  schema (migration 024), `urlCheck:*`/`monitoringSetup:update` EDITOR
  permissions, and monitoring state kept fully separate from
  importer-reported instance status and product health.
- `052-url-check-probe-bounds` — operational bounds for Agent-vantage
  URL Check probes (gap-analysis G1; ADR-124 Amendment 1, ADR-116
  Amendment 8): per-agent admission control on the hub
  (`URL_CHECK_AGENT_CONCURRENCY`/`_RATE_LIMIT`/`_QUEUE_MAX` — bounded
  deferral, overflow → `MISSED/SATURATED`), an agent-side in-flight cap
  (`URL_CHECK_MAX_PROBES`) with explicit `SATURATED` refusal, the
  `url_check.probe.cancel` frame (protocol v5) aborting in-flight
  fetches on dispatch deadline and session close, one-observation-per-
  slot integrity under timeout/disconnect/restart, and bounded-label
  telemetry on both ends.
- `053-component-check-summary` — at-a-glance monitoring summary on the
  Component checks table (gap-analysis G2; ADR-124 Amendment 2): each
  row carries a compact 24-hour availability figure and p95 latency
  labeled with window and "reachable from" vantage, coverage gaps stay
  distinguishable via the missed-slots annotation, no-observation checks
  show an explicit no-data state, and the whole table — summaries plus
  the recent-outcome strip — loads through a single bounded list request
  (`summary`/`recent` embedded in `GET
/components/:componentId/url-checks`; the per-row observations fan-out
  is gone).
- `054-url-check-onboarding` — onboarding completion (gap-analysis G3;
  ADR-125): composite new-Component creation accepts the regular URL
  Check editor's API-authentication and availability-target fields; a
  focused `POST /components/:id/instances` recovery path adds the first
  manual `ComponentInstance` to an ACTIVE zero-instance Component; and
  Credential/Import Agent selector boundaries are enforced server-side —
  ordinary checks and Hub setup remain EDITOR while `credential:read` and
  `agent:read` stay ADMIN.
- `055-playwright-workload` — Playwright workload suite hardening:
  test branches raise GitHub issues rather than patch app source,
  hub-probe re-arm ordering and product-detail navigation fixes.
- `056-url-check-failure-policy` — repeated-failure policy for URL
  checks (gap-analysis Phase 4; ADR-124 Amendment 3): a check probes at
  cadence with one observation per slot and **auto-disables** after a
  configurable consecutive non-success streak (`FAILURE` + `MISSED`
  count, `SUCCESS` resets) — global `URL_CHECK_AUTO_DISABLE_AFTER`
  default (12) with a per-check override and `0` = never. The disable is
  audited under the system actor, shows an Auto-disabled state distinct
  from manual disable, and resumes only via manual re-enable; alerting
  stays out of scope. Also normalizes every shipped spec's `Status` to
  `Shipped` and records the `Draft`→`Shipped` convention in AGENTS.md.
- `057-bugfix-alibaba-sdk-clients` — Alibaba Cloud importer SDK client
  fixes (GitHub issues #231/#232): SDK client constructors resolve
  through a `.default`-unwrapping interop fallback (CJS `__esModule` namespace
  binding broke `new Client()` under bundled runtimes); new `region`,
  `stsEndpoint`, `bssEndpoint` config fields pin/redirect all three
  clients — STS/BSS fall back to their documented global endpoints, and
  endpoint URLs normalize to host[:port] + protocol at the SDK boundary.
- `058-web-api-importer-journey` — Web/API importer collections and
  importer-managed URL Checks (ADR-126): one ImporterConfig declares
  named Component profiles with per-environment ComponentInstances and
  one managed check per instance; stable generated keys (`sourceKey`,
  `componentKey`, `instanceKey`, `checkKey`) drive identity, the Source
  identity is `collection:<sourceKey>` with reattachment of unmonitored
  Sources. Check definitions sync through `source_url_check_memberships`
  (shared `checkKey`s stay scheduled while an effective enabled owner
  remains; config disable/delete pauses, explicit re-enable resumes with
  a reset streak). Managed check outcomes now drive monitored instance
  status (`SUCCESS`→`RUNNING`, `FAILURE`→`ERROR`; `MISSED`/disabled/no-data
  preserve; `GONE` stays reconciliation-owned); direct check writes are
  deprecated (`410 URL_CHECK_WRITE_DEPRECATED`) and legacy manual checks
  are disabled and retained read-only.

- `059-product-map-topology` — Product Map topology moved into the
  Dependencies tab (ADR-127, amends ADR-118/ADR-103): the standalone Map
  tab is removed and `?tab=map` resolves to `dependencies`; all five
  relation families (composedBy, composes, consumesFrom, consumedBy,
  dependsOnGroups) render as directed read-only lanes with four-node caps
  and `+N` expansion, ComponentGroups as typed nodes. The detail read
  enriches related Products in one bounded batch (criticality, ADR-112
  health, component count) and degrades failed families into
  `unavailableRelationGroups`. Nodes are keyboard-operable with accessible
  direction labels, focus announcements, Escape clearing, and a read-only
  inspection panel; usable at 768px with no horizontal overflow and
  reduced-motion compliant.

- `060-component-relationships` — Component detail gains a read-only
  Relationships tab (ADR-128, amends ADR-103): one-hop typed lanes for
  `DEPENDS_ON`/`SOURCES_FROM`/`EXPOSES` in both directions, Product
  dependents with direct and `via [ComponentGroup]` provenance on a single
  node, and nested ComponentInstances (GONE excluded by default, explicit
  "Show gone" toggle). `GET /components/{id}/relationships` is a bounded,
  authenticated, side-effect-free read that degrades failed relation
  groups into `unavailableKinds`. Reuses the Product Map's keyboard,
  `+N`, inspection, and reduced-motion patterns; no edge authoring.

- `061-topology-component-deps` — Product topology gains a "Depends on
  components" lane (ADR-127 Amendment 2): direct `DEPENDS_ON` Component
  targets render as typed nodes with operational status (worst non-GONE
  instance status, no-data when absent), selection/inspection, `+N`
  expansion, and Open-component navigation. Group-mediated and
  `COMPOSES`-inherited components stay out of the lane — provenance remains
  attributed to the group node. The empty state only appears when a product
  has no relations of any kind, and card copy distinguishes composition,
  platform consumption, component, and group dependencies. No API change —
  frontend-only, reusing the existing detail read.
- `062-prototype-ux-parity` — Prototype visual identity is applied
  end-to-end: bundled Geist Sans/Mono, document-level `.ux-root` tokens and
  canvas (including portals and auth routes), a dedicated read-only Product
  Map tab, real Help/docs and Notifications destinations, and live
  pending-suggestion/attention-agent nav pills. No API change.
- `063-docker-importer-onboarding` — Guided Docker importer setup:
  a dedicated wizard (`/importers/new/docker`) walks Hub admins through
  transport → route → secrets → identity → probe → create, with inline
  masked secret capture under canonical credential keys, coverage-gated
  reuse of existing STORED credentials, and a stateless
  `POST /docker-targets/probe` endpoint that verifies a prospective
  route before anything persists. The generic importer form gains an
  Advanced disclosure for Docker's power-user scope keys, and
  `docs/importers/docker.md` opens with a five-minute quickstart.
  Agent-side setup simplification remains deferred.
- `064-docker-importer-enrichment` — Docker imports now keep bounded
  operational truth the Engine API already returns: container instances
  carry `imageId`, host-config limits/posture, and health-check timings;
  Swarm services carry published ports, network names, and job modes;
  every run emits one `docker-engine` component with version/platform/
  Swarm-manager facts; and opt-in image inventory merges allowlisted OCI
  provenance per unique image. Component detail renders all of it in
  named allowlist sections — env vars, host paths, health output, and
  unbounded engine fields remain excluded (ADR-121 Amendment 3).
- `065-docker-infra-inventory` — Docker imports now inventory
  infrastructure alongside workloads under the same bounded,
  fail-closed rules: every run emits one NETWORK Component per Docker
  network (driver, scope, posture flags, attachment names) and one
  STORAGE Component per volume (driver, scope, `df` usage facts), with
  scope/name-qualified identities, `instances: []`, and the standing
  exclusions — IPAM/addressing, options, mountpoints, status, and
  unbounded labels never leave the boundary (ADR-121 Amendment 4).
- `066-bugfix-component-group-detail` — Component group detail page
  fixes: members now render (the list filter contract is slug-based, not
  id), the Edit group Owning team dropdown lists teams, and owning
  team/description can be cleared via explicit nulls.
- `067-auto-component-groups` — source-scoped auto ComponentGroups
  (ADR-129): importers declaring `autoGroups: "source"` (Docker first)
  get one system-provisioned group per effective-active source,
  membership derived from sole-reporter exclusivity on every
  successful Hub/Agent run and on source retire/reactivate; humans keep
  name/description/owner edits but lifecycle writes and deletion are
  rejected with `409 GROUP_AUTO_MANAGED` (ADR-129).
- `068-list-page-standards` — standardized list pages (ADR-130): every
  primary catalog/ops list moves to server-side `page`/`pageSize`
  pagination (25/50/100), whitelisted sorting, URL-backed
  page/size/sort/order/search/filter state, debounced search, and
  hover-card title summaries rendered from already-loaded row fields.
- `069-list-standards-followups` — spec-068 review follow-ups: stale
  Playwright journey specs re-pointed at the shipped UI (dedicated Map
  tab, populated-only relationship lanes), plus list-standards cleanup —
  one canonical route 400 helper, shared facet/debounce param helpers,
  per-service whitelisted sort maps, view-type hygiene, a single
  entity-label registry, and removal of the pre-068 pagination compat
  signatures.
- `070-app-auto-groups` — app-level auto ComponentGroups + multi-group
  membership (ADR-129 amendment): `component_group_members` replaces the
  single-valued `componentGroupId`, so a component belongs to any number
  of human, source-auto, and app-auto groups at once; Docker maintains
  one auto group per Compose project and per Swarm stack per source
  (`autoSourceId`/`autoGroupKey` provenance on `component_groups`), with
  the same derived lifecycle, `GROUP_AUTO_MANAGED` guards, and
  `autoGroup` opt-out as source groups.
- `071-instance-environment-override` — human environment override for
  ComponentInstances (ADR-034 amendment): `PATCH
  /component-instances/{id}` sets or clears a per-instance override that
  wins over the importer-reported environment at serialization, while
  import runs keep refreshing the reported value underneath; provenance
  (`environmentOverride`/`environmentOverriddenBy`/`…At`) is exposed on
  the API and editable from the component detail Instances table.
- `072-github-branch-inventory` — GitHub importer repository inventory:
  every branch (SHA, protection, default flag, optional last activity),
  the full release/tag inventory, repository facts, fork provenance, and
  per-language breakdown land in component `details` behind new toggles,
  while `environmentMapping` keeps selecting only environment-mapped
  branch *instances* (spec-011 semantics preserved); environment
  protection governance surfaces on instance `rawConfig`, per-repo and
  org-aggregated capability markers report degraded families, and the
  component page renders a bounded GitHub details section.
- `073-bom-inventory` — bill-of-materials inventory (Phase 1): a new
  factual `bom_entries` table records importer-reported packages per
  component or instance (ADR-131), reconciled source-scoped with
  freshness/staleness semantics; the GitHub dependency graph, Docker
  image SBOM attestations, Kubernetes pod-image SBOMs, and the new
  SBOM File importer (CycloneDX/SPDX JSON over HTTPS onto a targeted
  component) populate it behind opt-in toggles; read APIs, a component
  Packages tab with flat/tree views, source attribution, a components-
  list BOM filter, a dashboard coverage line, run-package counters, and
  Componode JSON / CycloneDX 1.5 / SPDX 2.3 exports ship behind the
  `componentBom` flag — catalog promotion stays deferred to Phase 2
  (ADR-057 Amendment 1 keeps `bomEntries` out of the `relationships[]`
  prohibition).
- `074-packages-explorer` — packages explorer (Phase 1b): the
  workspace-level where-used read at `/packages`, grouping `bom_entries`
  by a new stored `purlIdentity` column (normalized version-free purl,
  migration 034) — one row per package with ecosystem, top-five version
  chips, component count, and catalog state; expandable per
  (component, version, scope) consumers; server-side search and
  Ecosystem/Scope/In-catalog filters; `GET /packages` +
  `GET /packages/consumers`; a BOM-row "See where it's used" action and
  a Ctrl+K Packages group; ships behind the `packagesExplorer` flag —
  catalog promotion stays deferred to Phase 2.
- `075-bom-catalog-promotion` — BOM catalog promotion (Phase 2, ADR-132):
  a run-completion matching pass resolves exact package identities to
  catalog components and stages `bom_component_suggestions` (migration
  035 — the ADR-113 lifecycle cloned for component→library `DEPENDS_ON`
  candidates, never auto-wired); Editor-only curation endpoints
  (`GET /packages/add-to-catalog/preview`, `POST /packages/add-to-catalog`,
  `POST /packages/link`, `component:edge:add`) create one Library
  component per normalized version-free purl — `externalId` identity,
  `pkg-{type}-{name}` slugs, 13 package-registry providers (ADR-013
  Amendment 2, migration 036) — or link to an existing component,
  atomically wiring all consumer edges or staging suggestions;
  `/suggestions` gains a `kind=dependency` segment with per-library
  grouping, exact-only bulk accept and any-reason bulk dismiss; the
  catalog stays legible — `LIBRARY` hidden behind `libraries=1` +
  `librariesHidden`, excluded from coverage denominators and the
  relationship lanes (`libraryCounts`), a grouped provider filter, and a
  Library detail with Used-by and Versions in use; and the inert
  Phase-1/1b contract fields (`resolvedComponent`, `pendingSuggestionId`,
  `catalogComponent`, `pendingSuggestionCount`, `catalog` filters) go
  live — `bomCuration` flag ON (gap G38 resolved).
- `076-bom-importer-native` — importer-native declared edges (Phase 3,
  ADR-133): the v2 `relationships[]` contract lets an opted-in importer
  config yield `DEPENDS_ON`/`SOURCES_FROM`/`EXPOSES` declarations that a
  failure-isolated pass materializes after BOM matching on completed
  runs — same-run resolution, `IMPORTER` provenance + Source/run ids on
  the three component junctions (migration 038), `ON CONFLICT` preserve,
  source-scoped diff retirement, and suppression vetoes;
  `component_edge_suppressions` + Editor-only `POST
  /component-edge-suppressions` (`component:edge:remove`) back the
  **Hide edge** action; provenance rides the bounded relationships read
  and the Used-by consumers read; `importer-github` is the first carrier
  (`importDeclaredEdges`, requires `includeDependencyGraph`, SPDX-derived
  repo→package and package→package edges, importer-native `LIBRARY`
  assets); wired for both hub and remote-agent runs —
  `bomImporterEdges` flag ON (gap G39 resolved).
- `077-sbom-declared-edges` — `importer-sbom-file` as the second
  declared-edge carrier: a configured `componentSlug` target plus an
  `sbomUrl` document (CycloneDX or SPDX) declares subject→package and
  package→package edges via the same `relationships[]` contract;
  `importDeclaredEdges` opt-in, `IMPORTER` provenance, suppression, and
  source-scoped retirement inherited unchanged.
- `078-docker-declared-edges` — `importer-docker` as the third
  declared-edge carrier: image-SBOM dependency graphs (OCI referrers +
  Syft fallback, CycloneDX and SPDX) declare subject→package edges on
  every SBOM-bearing asset — workloads and, with `includeImages`, the
  `docker-image:{digest}` component — plus package→package edges on
  importer-native `LIBRARY` assets; `importDeclaredEdges` requires
  `includeSbom`; zero backend/frontend changes.
- `079-kubernetes-declared-edges` — `importer-kubernetes` as the fourth
  declared-edge carrier: pod-image SBOM dependency graphs (OCI
  referrers, CycloneDX and SPDX) declare subject→package edges on each
  SBOM-bearing workload component plus package→package edges on
  importer-native `LIBRARY` assets; `importDeclaredEdges` requires
  `includePodImageSbom`; package→subject edges resolve to
  `docker-image:{digestRef}` and drop unresolved since the importer
  emits no image component; zero backend/frontend changes.
- `080-product-package-rollup` — the deferred Q7 answered: a Packages tab
  on product detail aggregates `bom_entries` across the product's
  reachable component set (direct `DEPENDS_ON`, group-expanded edges,
  `COMPOSES`-inherited dependencies) into one row per version-free purl —
  version chips + skew filter, ecosystem filter, the declared-dependency
  signal attributed to its reachability (direct / group / inherited),
  a coverage line (Library components excluded from the denominator),
  per-row freshness, and expand-to-consumers with DepSource attribution
  and BOM-tab deep links — `GET /products/:slug/packages` +
  `/packages/consumers`, `productPackageRollup` flag ON (gap G41
  resolved).
- `081-security-code-fixes` — CodeQL remediations: a canonical `slugify()`
  in `packages/core` (collapse-regex + index-based edge trim, no
  `+`-quantified trim regex) replaces ~10 duplicated slug chains across
  backend services, six importers, and the frontend; OIDC issuer
  validation hardens `PUT /settings/oidc` — `https:` required except
  loopback `http:`, credentials/query/fragment rejected, discovery
  response bounded to 64 KiB — closing the admin-gated SSRF shape.
- `082-supply-chain-hardening` — OpenSSF Scorecard remediations with no
  application-code surface: every GitHub Actions `uses:` pinned to a full
  commit SHA with `# vX.Y.Z` comments across `ci`, `release`, `scorecard`,
  and `docs` workflows (at the Dependabot-proposed newer versions),
  top-level `permissions: contents: read` added where missing, all
  Dockerfile `FROM` and compose `image:` references digest-pinned to
  multi-arch index SHAs, and the repo-root `LICENSE` (Apache-2.0, ADR-002)
  and `SECURITY.md` added — closing the Pinned-Dependencies,
  Token-Permissions, License, and Security-Policy checks.
- `083-dependabot-consolidation` — the Dependabot queue landed as one
  reviewed change: the prod-patch group (Fastify plugins, Kysely,
  react-router-dom, tailwind-merge, Alibaba SDK core), the dev-dependencies
  group (vitest 5.1, ESLint 10.15, typescript-eslint 8.73, Prettier 3.10,
  turbo, Tailwind 4.3.5, testcontainers, jose, vitepress-openapi,
  @types/node), the coupled Vite 8 toolchain majors (vite, plugin-react 6,
  jsdom 31, jest-dom 8), lucide-react 1.64, and digest-pinned
  `node:26.13.1-alpine` container images — one regenerated
  `pnpm-lock.yaml`, no code fallout required.
- `084-branch-release-strategy` — the two-branch release model: `develop`
  as the default integration branch with full CI, end-to-end, and scan
  parity (new in-repo advanced CodeQL, required Playwright e2e gate),
  `main` as the release-only line where every merge is a release,
  changesets-derived versioning at promotion time with automated version
  and promotion PRs, auto-tagging with loud invariant enforcement,
  idempotent publishing, dual-track docs (`/` from main, `/dev/` from
  develop), and the hotfix flow with automatic back-merge.
- `085-trunk-based-releases` — replacement of the two-branch release model
  with trunk-based delivery: `main` as the only integration branch,
  exceptional `release/X.Y` patch lines, squash-only/no-auto-merge rulesets,
  manual same-branch version PR preparation, approval-gated immutable `v*`
  tags + GHCR images + provenance attestations + GitHub Releases, split
  least-privilege release GitHub Apps, production docs from the latest stable
  tag with development docs under `/dev/`, and an owner cutover runbook.
- `086-ci-speed-fanout` — first ADR-135 CI-speed slice: the monolithic
  correctness job fans out behind the stable aggregate `check` gate, backend
  integration tests run in a centralized six-shard Vitest matrix separate
  from unit tests, CI timing lands in job summaries and machine-readable
  artifacts, and only superseded pull-request runs cancel — never push
  evidence on `main`/`release/**`.
- `087-docker-build-cache` — second ADR-135 CI-speed slice: root and agent
  Dockerfiles install dependencies manifest-first before copying source, the
  hosted e2e job builds all ten workload images through Buildx Bake with
  image-specific GitHub Actions layer-cache scopes, the orchestrator consumes
  verified runner-local images without a duplicate Compose build, and
  report-only `e2e-image-build` timing evidence lands in summaries and JSON
  artifacts while the full unsharded `e2e` gate remains unchanged.
- `088-narrow-viewport-consolidation` — third ADR-135 CI-speed slice: the
  broad `chromium-narrow` Playwright project is removed, ordinary browser
  journeys execute once in `chromium-desktop`, deliberate responsive coverage
  uses explicit viewport resizing (768px overflow and sub-`md` navigation
  drawer coverage), narrow-project fixture workarounds are consolidated, and
  the stable unsharded `e2e` gate plus Firefox/WebKit smoke coverage remain
  unchanged.
- `089-playwright-shard-fanout` — final ADR-135 CI-speed slice: the stable
  aggregate `e2e` gate now fans out into a centralized three-shard
  `chromium-desktop` matrix plus a separate Firefox/WebKit smoke lane. Every
  browser lane uses its own isolated Compose workload identity and port lane,
  execution inside each stack remains serial, built-in Playwright sharding
  preserves complete desktop coverage exactly once, fail-closed aggregation
  prevents missing lanes from false-greening the gate, and lane/aggregate
  timing evidence remains report-only.
- `090-bugfix-docs-version-footer` — documentation build identity in the
  GitHub Pages footer: production documentation displays the released
  application version and immutable tag, development documentation displays
  the declared version plus exact `main@<sha12>` provenance, and local builds
  are explicitly labeled. The dual-track workflow validates tag/version and
  revision metadata fail-closed, generated landing and nested-page output is
  checked before publication, and ADR-134 Amendment 1 records the narrow
  hydration-safe compatibility patch for legacy production tags that predate
  the footer implementation.
- `091-observed-topology-core` — Observed Component Topology core (ADR-136):
  optional presence-sensitive instance-level importer contract, typed
  `RUNS_ON`/`ATTACHED_TO`/`MOUNTS` claim persistence with Source/run
  provenance, completed-run-only per-instance reconciliation, reversible
  current-config visibility, and a bounded authenticated forward/reverse
  read API. Docker emission, Docker configuration UX, Component inspection
  UI, and Product Supporting-infrastructure UI remain follow-on specs.
- `092-docker-topology-carrier` — Docker becomes the first observed-topology
  carrier behind per-config `importObservedTopology` (default off): concrete
  containers report exact same-run engine placement, network attachments, and
  destination-qualified named-volume mounts; Swarm service aggregate instances
  report only explicit service-network attachments. Unsupported, ambiguous,
  cross-run, sensitive, or inferred evidence fails closed with no core
  persistence, read API, or topology-UI changes.
- `093-component-topology-inspection` — Component detail gains a read-only
  Topology tab for current one-hop observed facts: forward instance placement,
  attachment, and destination-qualified mount rows plus reverse observed
  workloads, explicit owning-Component references, provenance expansion,
  hidden-count disclosure, explicit gone inclusion, server pagination, and
  shareable `?tab=topology` deep links. The read contract is additively
  enriched with `subjectComponent`; topology remains provider-reported
  evidence rather than dependency, impact, Product-health, recursive graph,
  or Product Supporting-infrastructure aggregation.

- `094-product-supporting-infrastructure-ui` — Product detail's existing
  Components tab gains read-only progressive Supporting infrastructure
  disclosure backed by an authenticated Product summary read: exact
  direct/group/inherited reachable-scope attribution and deduplication,
  distinct visible target-Component affordance counts, count-only hidden
  evidence, explicit include-gone semantics, lazy forward-only observed
  topology expansion, provenance/freshness, server pagination, and honest
  empty/error states. Platform internals reached only through
  `CONSUMES_FROM` remain outside the Product support scope, and observed
  facts stay distinct from curated dependencies, composition, impact, and
  Product health.
- `095-bugfix-nav-drawer-close` — the sub-`md` navigation drawer honors
  the ADR-108 close-on-navigation contract (issue #336): activating any
  in-drawer link closes the drawer — including same-route links and
  portaled user-menu destinations — and closing through any path restores
  focus to the hamburger trigger instead of dropping it to `body`. ADR-108
  Amendment 1 records the trigger-outside-root correction.
- `096-tls-certificate-tracking` — the Web URL and API URL importers read
  each `https://` endpoint's TLS certificate (untrusted ones included, with
  the trust result recorded) into one `CERTIFICATE` Component per instance
  that the endpoint depends on. Every run compares the leaf fingerprint:
  unchanged leaves the record untouched; a change updates it, writes a
  classified history entry (`RENEWED`, `ISSUER_CHANGED`, `IDENTITY_CHANGED`,
  `TLS_REMOVED`) and adds a **Certificate changed** Needs-attention item
  until a user acknowledges it. Per-instance `trackTlsCertificate` opt-out;
  ADR-137 (amends ADR-126, ADR-133, ADR-112). Expiry warnings and
  notification delivery remain future work.
- `097-openshift-importer` — a new `openshift` importer inventories a Red Hat
  OpenShift cluster over its read-only REST API with a ServiceAccount token
  (`OPENSHIFT` provider, fail-closed TLS, Secrets/ConfigMaps never requested):
  the Cluster and its Projects, Deployments, DeploymentConfigs (flagged
  deprecated), StatefulSets, DaemonSets, CronJobs, Routes and volume-claim
  metadata, with one aggregate Instance per workload, `environmentLabel` /
  `environmentMap` mapping, Project include/exclude globs (platform Projects
  skipped by default), and one source group per cluster plus an app group per
  Project. Identity is the ClusterVersion `clusterID`, so an endpoint change
  keeps the Source; a forbidden inventory kind fails the run instead of
  retiring components. ADR-138 (amends ADR-013, ADR-026, ADR-065, ADR-116,
  ADR-119, ADR-120).
- `098-openshift-sbom-declared-edges` — `importer-openshift` as the fifth
  declared-edge carrier and the third pod-image SBOM importer: opt-in
  `includePodImageSbom` reads running pods (mapped to workloads through
  owner references) for image digests and attaches each image's CycloneDX/
  SPDX attestation to the workload's bill of materials; opt-in
  `importDeclaredEdges` (requires it) declares workload→package and
  package→package `DEPENDS_ON` edges onto `LIBRARY` components. Enrichment
  never fails a run or retires data (pod or registry failures degrade to
  capability markers), registries are reached anonymously with no
  credential read from the cluster, and the shared OCI-referrers resolver
  gains timeout, size-cap, no-redirect and https-realm hardening for every
  caller. Adds read-only `pods`, `replicationcontrollers`, `replicasets`
  and `jobs` to the documented ClusterRole (still nothing on secrets);
  zero backend/frontend changes. ADR-138 Amendment 3 (refines ADR-057,
  ADR-131, ADR-133).

- `099-openshift-observed-topology` — `importer-openshift` as the second
  observed-topology carrier (ADR-136 Amendment 3, ADR-138 Amendment 4): opt-in
  `importObservedTopology` reports, per workload instance, the Routes that
  currently reach it as `ATTACHED_TO` facts, resolved exactly as the cluster
  defines it — Route backends (primary and alternate, weight `0` ignored) →
  Service label selector → running pods → owning workload through owner
  references. Evidence is live pod labels, so a workload scaled to zero reports
  an empty set; nothing is inferred from names, hosts, annotations, ports or
  traffic. Services are read, never imported; the only new permission is
  read-only `list` on `services`, and the pod/controller read is shared with
  pod-image SBOMs (once per Project). A Services, pod or controller read that
  cannot complete never fails the run or retires data — the Project's workloads
  omit the field (prior facts kept) with `observedTopology` capability markers.
  Existing Component Topology and Product Supporting-infrastructure surfaces
  render the facts unchanged; zero backend or frontend source changes.

- `100-openshift-route-tls-certificates` — `importer-openshift` Route TLS
  certificate tracking (ADR-137 Amendment 1, ADR-138 Amendment 5): opt-in
  `trackRouteCertificates` records the public certificate each Route declares as
  a Certificate Component (subject, issuer, SANs, validity, key, fingerprint),
  with the Web/API change detection, quiet baseline, **Needs attention** item
  and acknowledge flow. Evidence is the Route resource only — no private key,
  no Secret, no connection to the Route host, no new permission; Routes on the
  router default certificate or passthrough have none to track and trust is
  "not assessed". A Route that stops declaring a certificate is classified
  `CERTIFICATE_NOT_DECLARED`. An unreadable certificate never fails a run or
  alters a prior record. Core gains an offline summarizer, nullable trust, and
  report-only `CERTIFICATE` assets.

- `107-hub-target-consolidation` — the Hub-managed target registry is
  kind-generic (ADR-139, amends ADR-122 A2, ADR-104, ADR-077, ADR-138 A9). A
  core kind registry (`registerHubTargetKind`) drives the stored-kind check, the
  API, the admin UI and the importer form, so a new kind (Proxmox, VMware, …) is
  a registry entry, an importer manifest and a CHECK-widening migration, with an
  "Adding a target kind" guide in `docs/importer-development.md`. The canonical
  `/api/v1/hub-targets` API (create with `kind`, read, edit, enable, disable,
  test, delete, probe for kinds with the capability, and `GET /hub-targets/kinds`)
  serves every kind; `/docker-targets*` and `/openshift-targets*` remain
  permanent, behavior-identical aliases. Migration 042 renames `docker_targets`
  to `hub_targets` (reversible; existing audit entity types are unchanged).
  The admin UI is one set of Targets pages with a kind chooser and a form
  generated from the manifest's profile schema (Docker keeps a transport
  override); the old per-kind page paths redirect. One generic save-time check
  replaces the two per-kind assertions, the per-kind service facades are gone,
  and the OpenShift manifest declares `targetAlternativeKey: "endpoint"` so the
  importer form has no per-importer branches. A test-only fixture kind proves
  the whole lifecycle with no other code. No new permission or wire-protocol
  change.

- `106-openshift-agent-local-targets` — Agent-run OpenShift configurations can
  select a registered target too (ADR-138 Amendment 11, ADR-116 Amendment 10).
  An Import Agent resolves `scope.targetId` from its own read-only
  `${SECRETS_DIR}/openshift-targets.json` allowlist (`{ endpoint }` profiles,
  like `docker-targets.json`); the Hub validates only the ID's shape and never
  sees the address. An unknown ID or a missing/malformed registry fails the run
  or credential test with `TARGET_RESOLUTION_FAILED`, with no path or address
  in the message. The mandatory-target policy of spec 105 no longer exempts
  Agent-run configurations: a typed address is refused `TARGET_REQUIRED`,
  existing Agent-run typed configurations keep running and are flagged and
  counted with the Hub-run ones, and a Hub↔Agent switch is a new connection.
  The importer form takes a free-text Agent target ID. No wire-protocol change
  (the OpenShift manifest moves to 1.8.0, so an older Agent is refused at
  handshake); no migration, endpoint or permission change.

- `105-openshift-mandatory-target` — an administrator can require
  Hub-managed targets for OpenShift (ADR-138 Amendment 10): the workspace
  setting `requireOpenshiftTarget` (default off) makes saving a Hub-run
  OpenShift configuration with a typed address fail with `TARGET_REQUIRED`
  while selecting a registered target works. Existing address-carrying
  configurations keep running and accept unrelated edits; they are flagged and
  counted (`GET /settings/importer-policy`) so they can be converted without
  losing the Source. Agent-run configurations were exempt until spec 106. Setting changes are
  audited with the previous value and the non-compliant count.

- `104-openshift-hub-targets` — the Hub-managed target registry now holds
  OpenShift targets alongside Docker ones (ADR-122 Amendment 2, ADR-138
  Amendment 9). Administrators register a cluster's HTTPS API address under
  Administration → OpenShift targets (`/api/v1/openshift-targets`: create,
  edit label/description, enable, disable, test with `GET /version`, delete;
  `docker_targets.kind`, migration 041; audit `openshift_target`), and an
  OpenShift importer configuration can select one with `scope.targetId`
  instead of typing an `endpoint` (exactly one; a target is optional, existing
  configurations need no migration). Targets hold no secrets — the token and CA
  certificate stay stored credentials. Disabling cancels active Hub runs with
  the neutral `TARGET_DISABLED` reason; delete is refused while referenced.
  Source identity is the cluster ID, so moving a configuration onto a target
  keeps its history. Agent-run configurations keep their own endpoint. Docker
  targets and their API are unchanged (additive `kind` field). A read-only
  combined list, `GET /hub-targets?kind=`, and an Administration → Targets
  page show both kinds together.

- `103-openshift-registry-credential` — `importer-openshift` can read SBOM
  attestations from private registries, including the OpenShift internal
  registry, with one explicit registry credential (`registryUsername` /
  `registryPassword` secrets plus `registryCredentialHosts`; ADR-138 Amendment
  8). The credential is presented only to the exactly listed registry hosts (and
  the https token service they name), never read from the cluster, never sent
  with the importer's own token and never forwarded across redirects; an
  incomplete configuration or a rejected credential degrades with a marker. The
  shared core resolver gains an additive `credential` option; Docker and
  Kubernetes importers are unchanged.

- `102-openshift-operators-imagestreams-builds` — `importer-openshift` imports
  OpenShift Operators, ImageStreams and BuildConfigs behind the opt-in
  `importPlatformObjects` (ADR-138 Amendment 7): one Operator Component per OLM
  Subscription (installed version and phase from its ClusterServiceVersion), one
  ImageStream per tracked image set (tags, sources, digests) and one BuildConfig
  per build definition (strategy, trigger types, input/output ImageStream, Git
  source with credentials removed). Workloads record their managing Operator
  (from ClusterServiceVersion owner references) and the same-Project ImageStream
  whose recorded digest a live pod runs; with `importDeclaredEdges` these become
  `DEPENDS_ON` edges. Needs three extra read-only ClusterRole groups; Secrets,
  build logs and individual Builds are never read. No backend or frontend
  change.

- `101-openshift-storage-placement-topology` — `importer-openshift` reports the
  remaining two observed-topology relations under the existing
  `importObservedTopology` opt-in (ADR-136 Amendment 4, ADR-138 Amendment 6):
  `MOUNTS` from each workload instance to the PersistentVolumeClaim components
  its live pods mount (destination = container mount path; ephemeral, ConfigMap,
  Secret, projected and host-path volumes never reported) and `RUNS_ON` the
  Cluster component. Targets resolve only to claims and the Cluster yielded in
  the same run; a mounted claim the run did not import omits only that
  workload's set (prior facts kept) with an `observedTopology` marker, and a
  failed pod, controller or Service read still degrades the whole Project
  without failing the run. No new permission and no backend or frontend change.

- `110-release-safety` — implements ADR-140's publication guarantees:
  Release Publish waits for successful latest `check`, `e2e`, and both CodeQL
  lanes on the exact authorized version-bump SHA before production approval;
  later non-version commits are not publishable merely because a tag is
  absent; product-version edits are guarded to the release-preparation app's
  `chore/version-v*` shape; release changesets version only the root
  `componode` product package; and the agent reports that product version.
  Publication builds native amd64/arm64 candidate images, composes the final
  multi-platform image from exact digests, smoke-tests that exact image, and
  only then creates the protected tag, provenance attestation, GitHub Release,
  and amd64-labeled tarball. `docs/release.md` now covers manual repair,
  immutable-tag rollback, bad-release marking, and forward-fix remediation.

- `111-quick-wins-green-main` — implements the measured CI quick-win batch:
  recurring `main` failure categories now have evidence-backed dispositions,
  backend integration lanes pre-pull the PostgreSQL Testcontainers image, and
  every CI job is bounded at 15 minutes without retry increases. Pull-request
  e2e lanes read but do not write the shared Docker layer cache; only desktop
  shard 1 on `main` writes it, the eight mock services share one
  `componode-pw/mocks:local` image, Docker build contexts exclude non-runtime
  documentation/automation paths, and disposable workload teardown uses a zero
  stop timeout. Desktop shards use deterministic line-weighted spec-file
  assignment instead of Playwright's contiguous built-in sharding. Dependency
  audit is change-triggered for ordinary PRs with fail-closed unknown diffs,
  while a daily trunk audit preserves advisory detection; Dependabot groups
  production minor/patch and GitHub Actions minor/patch updates with automatic
  rebasing disabled. Docs builds are path-scoped and skip impossible
  pre-release output work, and Scorecard no longer runs unsupported
  `release/**` pushes. Measured and unmeasured effects are recorded in the
  spec evidence artifact rather than claimed broadly.

- `109-node-base-image-security` — remediation of the critical Node.js
  runtime CVE-2026-143945 (memory corruption in `JSON.parse()`, pre-auth
  remotely-triggered crash with demonstrated RCE potential) plus the
  December 2026 security batches: production images move to digest-pinned
  `node:26.15.1-alpine` and the playwright mocks image to
  `node:24.24.0-alpine`. The reporting gaps the incident exposed close
  inside Dependabot's existing feature set — no new scanning parties:
  docker entries now cover `/playwright` as well as `/`, run daily instead
  of weekly, and carry a distinguishing `base-image` label (created in the
  repo along with the previously-referenced-but-missing `ci` label), with
  `mcr.microsoft.com/playwright` ignored because it moves in lockstep with
  `@playwright/test`. AGENTS.md gains the triage rule this incident proved
  necessary: since the GitHub Advisory Database does not index container
  image contents, base-image update PRs are the only detection signal this
  class gets and are security-relevant by default. Dependabot PR #378
  (which carried the correct production bump undetected as a chore) is
  absorbed and closed as superseded.
- `108-vulnerability-remediation` — closes Dependabot alert #69
  (CVE-2026-140097, critical: vite network-exposed dev-server RCE) and
  code-scanning alert #69 (the same vite CVE plus CVE-2026-137201, medium:
  node-semver ReDoS in range parsing) with two `pnpm.overrides` floor bumps
  and one lockfile regeneration: `vitepress>vite` `^7.3.6` → `^7.3.8` (the
  vulnerable 7.3.7 copy only existed because this override pulls vitepress
  off its vite-5 default) and a new advisory-scoped `semver@>=7.0.0 <7.8.6`
  → `^7.8.6`. Both vulnerable copies were dev-tooling-only transitive
  resolutions (the vitepress docs chain and the changesets/typescript-eslint
  chains); the direct vite 8.4.0 was never inside a vulnerable range. The
  lockfile diff is limited to the two version bumps and their integrity
  hashes; zero application-source changes, no endpoint or permission change.

- `112-template-database` — implements the deferred backend template-database
  redesign (ADR-135 implementation note): each configured backend Vitest
  invocation starts one explicit `postgres:16.11-alpine` server, migrates a
  dedicated scratch database once, copies the result into protected
  `componode_migrated_template`, and has every unchanged zero-argument
  `startTestDb()` call receive a uniquely named disposable clone. Migration
  rewind tests mutate only their clone; migration 030/034 historical-state
  suites keep direct containers; the legacy fallback remains outside configured
  Vitest lanes. Local repeated helper setup medians fell from 4,733 ms to 81 ms
  (98.3%) with one-time initialization reported separately; CI latency and
  pass-rate effects remain unmeasured until observed. Full inventory, six
  shards, retry counts, and required-check contracts are unchanged.
- `113-change-based-skipping` — implements the report-only phase of ADR-141:
  pull-request paths are conservatively classified as inert, docs, or full by
  the base branch's classifier when available, with constant
  full/`base-unavailable` bootstrap evidence on the introducing branch and
  fail-closed full evidence for unavailable, empty, malformed, or non-PR input.
  Aggregate `check`/`e2e` jobs emit schema-versioned evidence artifacts after
  normal fail-closed evaluation so future reviewers can distinguish safe,
  unsafe, and indeterminate predictions. No validation is skipped, no lane
  matrix or required check changes, CodeQL remains ungated, enforcement and
  broader classes remain deferred, and runner-minute/wall-clock savings are
  intentionally unrealized and unmeasured in this phase.
- `114-bugfix-import-run-drain` — eliminates the `deadlock detected` /
  destroyed-driver flake of issue #410 at its root: import workers run their
  post-completion passes (suggestion/BOM/edge/topology) inside the queue task
  after the terminal status write, so truncation or database teardown could
  fire while a worker was still writing. The fix is a passive
  `drainImportRunQueue()` quiesce seam wired into the two shared test
  funnels — `truncateImportTables` and both `startTestDb` cleanup paths — so
  the race becomes impossible for queued local workers rather than rare,
  with zero production behavior change and zero per-test-file edits (the
  cron/module-reset residuals are documented in the spec, and the remaining
  writer-seam gaps are tracked in #414). Regression coverage pins the contract with a
  gate-parked importer whose park is directly observed instead of a timing
  race.

- `115-bugfix-import-phase-crash` � makes hub-side importer phase telemetry
  best-effort when it races terminal run bookkeeping: the local executor now
  contains the expected ADR-100 rejection with the same warn-and-discard
  semantics already used for remote runs, preserving terminal immutability and
  preventing a fire-and-forget `reportPhase` promise from crashing the backend
  process. Regression coverage forces the database-write ordering
  deterministically and proves both active phase visibility and terminal-row
  integrity.
- `117-bugfix-ux-role-gating` — first step of the UX evolution program
  (ADR-142, ADR-144): VIEWER and EDITOR can browse Importers; the dashboard
  sends the audit read only for ADMIN and shows a failed read as an error;
  credential and Import Agent attention items are ADMIN-only; a product page
  lists all of its own suggestions (`GET /suggestions?productId=`); product
  health groups instances by effective environment.

- `116-agent-host-profiles` - adds per-host profiles (Devin, Claude Code,
  Codex) and subagent definitions to `speckit-auto`, so each tool delegates
  implementation, review and ship stages to its own worker or reviewer on its
  own model while the neutral pipeline stays the single source of truth.

- `118-bugfix-role-gaps` — VIEWER and EDITOR get a general reason instead
  of run failure text and no Import Agent names (ADR-142 Amendment 1); importer
  screens send credential reads only for ADMIN and offer only permitted
  actions.
- `119-dashboard-attention-loading` — second step of the UX evolution program
  (ADR-142): the dashboard leads with an attention worklist (`/attention`) and
  loads each panel on its own, its counts match the lists they link to, Sources
  and importer configs show freshness against their schedule, and pages load
  only what they show. Fixes follow-ups F1-F5.

## Next — post-v1.1

The shipped list above is the canonical inventory. The next initiative comes
from `researches/` and the deferred queues below.

Next steps, in order (full gap entries in
`researches/ux-rewrite-gaps.md`):

1. **UX evolution program** — nine specs, in order. Decisions:
   [ADR-142](https://github.com/Componode/componode/blob/main/researches/adrs/ADR-142-dashboard-evidence-and-navigation.md),
   [ADR-143](https://github.com/Componode/componode/blob/main/researches/adrs/ADR-143-shared-map-and-potential-exposure.md),
   [ADR-144](https://github.com/Componode/componode/blob/main/researches/adrs/ADR-144-health-explanation-and-fleet-monitoring.md),
   [ADR-145](https://github.com/Componode/componode/blob/main/researches/adrs/ADR-145-imported-tags-for-product-suggestions.md).
   Open follow-ups from the bugfixes, with the spec that takes each:
   [section 15 of the assessment](https://github.com/Componode/componode/blob/main/researches/ux_frontend_evolution_research.md).
   1. Role-gating bugfix — shipped (see the list above).
   2. Dashboard populations, Source freshness, attention worklist, and bounded
      loading — shipped (see the list above).
   3. **Next**: navigation groups and importer metadata.
   4. Shared map with the Dependencies lens.
   5. Health explanation and stored status writer.
   6. Monitoring page, Web/API profile status tab, and check history chart.
   7. Imported tags and suggestion matching.
   8. Potential exposure lens.
   9. Infrastructure lens.
2. **Security/auth batch** — G16 TOTP (settings/security toggle, no
   backend; needs ADR), G17 session-concurrency + IP-binding controls,
   G27 auth hardening (allowed email domains, password policy,
   register work-email), G30 "keep me signed in" per-session TTL on
   login. Cohesive grouped spec; needs an ADR for 2FA.
3. **G26** — `includeGone` opt-in on component detail. Small
   standalone, quick win.

Further deferred entries — kept here as the standing reference so
future planning/discussion can surface them directly:

- **Org/settings batch** — G15 notification delivery + prefs matrix
  (needs SMTP + per-user prefs endpoint), G18 workspace profile fields
  (AppSettings lacks org-level config), G19 retention/export/destructive
  ops, G28 LOB owner field

Other deferred platform work:

- Import preview, endpoint probe, and partial run outcomes — need their own
  research, because they affect reconciliation
- Runtime-loaded importer plugins
- Invite-based registration
- Per-environment blast-radius traversal
- Kubernetes/Helm packaging
- Remaining providers
- Range filters — the range-type subset; multi-value enum filters already
  shipped in spec 015

Deferred UI work includes interactive graph authoring (the read-only
canvas shipped in 038 under ADR-118) and custom importer-form widgets
(`docs/ux.md` §9).

### CI and release initiative

Four specs were planned in this initiative. Release safety, the quick-wins
batch, template databases, and report-only change-based skipping have shipped.
No further CI/release spec is currently specified; the next decision is whether
post-merge evidence justifies a separate enforcement spec. Decisions:
[ADR-140](https://github.com/Componode/componode/blob/main/researches/adrs/ADR-140-release-publication-gates.md) (release gates),
[ADR-141](https://github.com/Componode/componode/blob/main/researches/adrs/ADR-141-change-aware-validation.md) (change-aware CI);
measurements:
[CI research](https://github.com/Componode/componode/blob/main/researches/ci-path-aware-and-speed_research.md).
Its priority against the product queue above is not decided.

1. **Change-based skipping enforcement review** — not yet a spec; review
   report-only evidence after 30 relevant PRs before deciding whether to
   specify enforcement.

#### Guidance for agents specifying and implementing future CI/release specs

For future initiative specs:

- Read ADR-134, ADR-135, ADR-140, ADR-141 and the research before specifying.
  The ADRs win over the research where they differ.
- When goals conflict: never publish unverified code, then faster PR feedback,
  then fewer runner minutes.
- Stay within the GitHub Free plan, GitHub-hosted runners and one human
  maintainer. Required check names and rulesets stay as they are.
- Put workflow logic in `scripts/ci/` and write its failing test first. Update
  `validate-ci-speed-config.mjs` and `validate-trunk-release-config.sh` in the
  same change when they assert what you altered. Pin actions by commit SHA.
- Record before and after timings in the PR. Estimates in the research are
  unmeasured; confirm the cause before optimizing.
- Release, publish and tag workflows are not exercised by PR CI. Test their
  logic through scripts, state in the PR what remains unverified, and leave
  real runs to the maintainer.

**1. Future change-based skipping enforcement** (ADR-141)

- Report-only inert/docs classification shipped in spec 113. Enforcement remains
  a separate change, after 30 PRs in which nothing it would skip failed because
  of the PR.
- Run the classifier from the base branch, diff with `--no-renames`, and fetch
  enough history for the merge base. Unmatched paths run everything, as do
  pushes and schedules.
- The docs class still builds dependencies and runs the tests that read
  `docs/`.
- Gate CodeQL at step level, and let the aggregates accept `skipped` only when
  change detection succeeded and did not require that lane.
