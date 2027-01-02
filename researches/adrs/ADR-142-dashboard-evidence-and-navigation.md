# ADR-142 — Dashboard evidence, Source freshness, attention worklist, and navigation

> **Status:** Ratified (2027-01-02)
> **Research:** `researches/ux_frontend_evolution_research.md` (grilled 2027-01-02)
> **Amends:** ADR-056, ADR-103, ADR-116, ADR-119

## Context

The dashboard mixes populations: the Products total includes retired products,
and the instance chart includes `GONE` instances while the headline beside it
does not. Nothing defines when imported data is too old to trust. The attention
list is cut at 20 rows without saying so, repeats one importer's failures, and
returns credential labels and Import Agent names to every signed-in user,
although those records are admin-only. Several pages download whole collections
to show a count. The importer picker cannot tell a working importer from a
scaffold.

## Decision

1. **One shared dashboard, triage first.** Every role sees the same layout:
   what is broken and which Digital Products it affects, then catalog gaps,
   then inventory totals. Actions depend on permission. Panels load and fail
   independently; a failed or forbidden read never renders as an empty or
   healthy state.
2. **Numbers match their lists.** Each count uses the default population of the
   list it links to: active products; active Components that are neither
   libraries nor gone-only; instances that are not `GONE`. Libraries and `GONE`
   instances appear only as separately labelled counts. Ratios show numerator
   and denominator, and an empty denominator reads as "no eligible records".
3. **Source freshness is relative to schedule.** An ImporterSource is *stale*
   when two consecutive scheduled run times of its bound config have passed
   since its last `COMPLETED` run. A Source whose config has no active schedule
   (manual or paused) shows its age and is never called stale. A config that
   has never completed a run is *never imported*, and a Source without a config
   keeps its `UNMONITORED` state. A failed run does not refresh a Source.
   Freshness is derived on read and never changes health.
4. **Attention worklist.** Attention has one row per affected item, with its
   failure count, latest time and owner where one exists. The dashboard shows a
   preview with the true total. A paginated worklist read and page (ADR-130
   envelope, filterable by kind) use the same derivation.
5. **Attention is filtered by role on the server.** Items about records a role
   cannot read, and their contribution to totals, are omitted for that role.
   `CREDENTIAL_EXPIRING` and `OFFLINE_AGENT` are therefore ADMIN-only. Importers
   affected by an offline agent still show as failed or stale to everyone.
6. **Navigation groups.** Overview, Catalog, Ownership, Imports, Administration.
   Ownership replaces Organization. Imports replaces Sources and gains Targets
   and Credentials, which stay ADMIN-only. Sessions moves to the user menu.
   URLs, labels of individual pages and permissions do not change.
7. **Importer metadata.** `ImporterManifest` declares one `category`, a
   `maturity` (`LIVE` or `SCAFFOLD`) and capability tags. The picker and the
   generated importer docs read them. A new config for a `SCAFFOLD` importer is
   rejected by the server unless an ADMIN setting allows it; existing configs
   keep working. AWS, Azure, Kubernetes and MCP Server are scaffolds today.
   Importer category is separate from Component category and provider.
8. **Charts.** A shared chart frame carries title, scope, unit, window and an
   equivalent table or text. Counts and ratios use HTML and CSS. One lazy-loaded
   library, chosen in the monitoring spec, draws stored URL Check history. Health
   and coverage have no trend charts, because no history is kept for them.
9. **Structural loading limits.** Tests fail when a page downloads a full
   collection to count or join it, requests data for a tab that is not open,
   sends one request per row, or reads an unbounded graph. Numeric size and time
   budgets are set only after the dashboard spec records a baseline.

## Consequences

- Dashboard totals can drop on upgrade; the changeset must say why.
- The error code, setting key and exact capability-tag values are ratified by
  the spec that introduces them, as amendments to the ADRs owning those lists.
- `docs/ux.md` changes in the spec that ships each part.
- Freshness needs previous-run-time evaluation of a cron expression, which the
  scheduler does not provide today.

## Amendments to earlier ADRs

- **ADR-056** — Amendment 3: manifest `category`, `maturity` and capability tags.
- **ADR-103** — navigation groups, dashboard hierarchy, chart frame, loading limits.
- **ADR-116** — `OFFLINE_AGENT` and `CREDENTIAL_EXPIRING` are visible to ADMIN only.
- **ADR-119** — derived Source freshness alongside the unchanged lifecycle.

## Rationale

People act on the dashboard only if a number and the list behind it agree.
Judging staleness against the schedule keeps a weekly import from looking
broken and an hourly one from looking fine after a day of silence.

## Alternatives considered

- **Keep totals and relabel them** — rejected: totals and lists still disagree.
- **One fixed staleness threshold** — rejected: wrong for weekly and manual imports.
- **Show anonymous admin items to other roles** — rejected: it reveals that the
  admin-only record exists.
- **Lead with curation or personal ownership** — rejected as the default; gaps
  stay second, and ownership needs a user-to-team link that does not exist.
- **Numeric budgets now** — rejected: none has been measured.

## Amendment 1 — run failure text and agent names on other reads (2027-01-02, spec 118)

**Context**: decision 5 keeps credential labels and Import Agent names out of
the attention list for non-ADMIN roles. Run failure text quotes both, and
agent names were joined into other reads for every role.

**Decision**: the server decides from the caller's role on every read that
carries either. For non-ADMIN callers:

- Run and run-error text is a fixed reason derived only from `errorType`;
  unknown or missing types read "Import failed". Stack text is `null`.
  `errorType` is still returned. This covers the dashboard `FAILED_RUN`
  detail, importer run list, detail, errors and changes, and Source runs.
- Agent records and names are omitted: `agent` on ImporterConfig reads and
  `agentName` on run, monitoring setup and URL Check reads. `agentId` and
  `agentIncompatible` stay. The revoked-agent error on the monitoring setup
  write does not name the agent.
- Entity history of `import_agent` and `credential` records needs the same
  permission as reading the record (403 otherwise), because its entries quote
  names and labels.

Free text is never searched for names. Stored rows, audit records and ADMIN
responses are unchanged.

**Rationale**: a name can be quoted anywhere in free text, so replacing names
cannot be complete. A reason chosen from the error type cannot leak one.

**Rejected**: string replacement inside messages (incomplete); withholding the
run reads from non-ADMIN roles (they need run status and counts).

## Amendment 2 — reads, attention kinds, freshness states and run error types (2027-01-02, spec 119)

**Context**: spec 119 implements decisions 1-5 and 9. Several surfaces those
decisions leave open are enumerated contracts.

**Decision**:

- **One read per dashboard panel.** `GET /dashboard/attention` is the worklist
  (ADR-130 envelope plus a top-level `importerIssues`; `sort=severity|latest|name`,
  `search`, `kind` as CSV). `GET /dashboard/gaps` carries catalog coverage and
  freshness counts. `GET /dashboard/summary` is inventory only: its `attention`,
  `lastRuns`, `coverage` and `importerIssues` members are removed.
- **Attention kinds**, highest rank first: `FAILED_RUN`, `PRODUCT_ERROR`,
  `INSTANCE_ERROR`, `INSTANCE_GONE`, `STALE_SOURCE`, `OFFLINE_AGENT`,
  `CREDENTIAL_EXPIRING`, `CERTIFICATE_CHANGED`, `SUNSET_OVERDUE_PRODUCT`,
  `SUNSET_OVERDUE_COMPONENT`. An item with several problems is one row that
  lists all its `kinds` and is ranked by the worst. `STALE_SOURCE` names an
  importer config whose data is stale and that has no failed-run row.
  `importerIssues` counts the items ranked `FAILED_RUN`, `STALE_SOURCE` or
  `OFFLINE_AGENT`.
- **Freshness states**: `FRESH`, `STALE`, `UNSCHEDULED`, `NEVER_IMPORTED`,
  `UNMONITORED`; a retired Source has none. `GET /importer-configs` and
  `GET /importer-sources` filter on them with a CSV `freshness` parameter.
- **List rows instead of per-row reads.** Importer config list rows carry
  `freshness`, `lastRun`, `runHistory` and `credentials` (`null` for
  non-ADMIN); component refs on `GET /products/{slug}` carry the columns of the
  components list; `GET /agents` accepts a CSV `status`.
- **Run error types are a closed list** (`RUN_ERROR_TYPES` in `core`), because
  an Import Agent supplies `errorType` as free text. This refines Amendment 1:
  non-ADMIN reads return an unlisted value as `RUNTIME_ERROR`, and their
  `errorType` filter and `errorType` / `errorMessage` sorts act on the returned
  values. Stored rows and ADMIN reads are unchanged. The `errorType` label of
  `import_run_errors_total` on the unauthenticated `/metrics` uses the same
  replaced value.

**Rationale**: separate reads let each panel fail on its own. A closed type
list cannot carry a name, and filtering or sorting on a hidden value would
reveal it.

**Rejected**: one summary read with a `sections` parameter (a cache key per
subset for the same effect); validating `errorType` at the agent protocol
(older agents would lose their errors).
