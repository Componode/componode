# Feature Specification: Dashboard evidence, Source freshness, attention worklist, bounded loading

**Feature Branch**: `119-dashboard-attention-loading`

**Created**: 2027-01-02

**Status**: Shipped

**Input**: Step 2 of the UX evolution program (`docs/roadmap.md`): ADR-142
decisions 1-5 and 9 with Amendment 1, plus follow-ups F1-F5 from section 15 of
`researches/ux_frontend_evolution_research.md`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See what is broken first (Priority: P1)

Any signed-in user opens the dashboard and reads, in order: what is broken and
which Digital Products it affects, then catalog gaps, then inventory totals.
Each attention row names one affected item with its failure count, latest time
and owner. The preview states the true total and links to the full worklist.

**Why this priority**: people act on the dashboard only if it leads with
failures and hides none.

**Independent Test**: seed more failing items than the preview holds; confirm
one row per item, the true total, and that "View all" reaches every item.

**Acceptance Scenarios**:

1. **Given** an importer whose last three runs failed, **When** the dashboard
   loads, **Then** one row shows that importer with failure count 3 and the
   latest failure time.
2. **Given** 35 affected items, **When** the dashboard loads, **Then** the
   preview shows the first 10 and the total 35.
3. **Given** the worklist page, **When** the user filters by kind and pages
   through, **Then** rows and totals match the dashboard's derivation.
4. **Given** a VIEWER or EDITOR, **When** they read the preview or worklist,
   **Then** no expiring-credential or offline-agent row or count appears, and a
   failed-run row shows only the general failure reason.
5. **Given** a failing component that Digital Products depend on, **When** its
   row is shown, **Then** the affected products are named.
6. **Given** the attention read fails or is forbidden, **When** the dashboard
   renders, **Then** that panel shows an error or no-access state, the other
   panels still render, and nothing reads as healthy.

### User Story 2 - Trust the numbers (Priority: P2)

Every dashboard number equals the total of the list it links to under that
list's default filters. Libraries and `GONE` instances appear only as
separately labelled counts. Ratios show numerator and denominator.

**Why this priority**: a number that disagrees with its list is not acted on.

**Independent Test**: seed retired products, libraries, gone-only components
and `GONE` instances; compare each number with its linked list.

**Acceptance Scenarios**:

1. **Given** a retired product, **When** the dashboard loads, **Then** the
   product total excludes it and equals the products list total.
2. **Given** libraries and gone-only components, **Then** the component total
   excludes both, and libraries show as their own labelled count.
3. **Given** `GONE` instances, **Then** the instance total and distribution
   exclude them and a labelled "gone" count shows them.
4. **Given** no eligible records for a ratio, **Then** it reads "no eligible
   records", never 0% or 100%.

### User Story 3 - Know how old imported data is (Priority: P2)

A user sees, for each Source, whether its data is current relative to its
schedule, and which importer configs have never imported.

**Why this priority**: without it, silently stopped imports look healthy.

**Independent Test**: create scheduled, manual, paused, never-completed and
unbound Sources with controlled run times and read their state.

**Acceptance Scenarios**:

1. **Given** an hourly config whose last completed run predates two scheduled
   times, **Then** its Source reads stale.
2. **Given** a manual or paused config, **Then** its Source shows its age and
   is never called stale.
3. **Given** a config with no completed run, **Then** it reads never imported.
4. **Given** a Source without a config, **Then** it keeps `UNMONITORED`.
5. **Given** a failed run after a completed one, **Then** freshness is still
   measured from the completed run.
6. **Given** any freshness state, **Then** product and instance health are
   unchanged.

### User Story 4 - Pages load only what they show (Priority: P3)

Dashboard, sidebar badges, importer list and product detail read bounded data,
and each route's code is fetched when the route is opened.

**Why this priority**: cost must not grow with catalog size.

**Independent Test**: record the requests each surface sends; fail on a
full-collection sweep, a read for an unopened tab, or a per-row read.

**Acceptance Scenarios**:

1. **Given** the dashboard, **Then** no request pages through a whole
   collection to count or join it.
2. **Given** product detail on the Overview tab, **Then** no request for
   suggestions, history, packages or supporting infrastructure is sent.
3. **Given** the importer list, **Then** the request count does not grow with
   the number of rows and no dashboard or credential-list read is sent.
4. **Given** the first load of any route, **Then** other pages' code is not
   downloaded.

### Edge Cases

- One item with several problems (failing instances and an overdue sunset):
  one row, ranked by its worst problem; a kind filter matches any of them.
- A newer completed run resolves earlier failures; the row disappears.
- A page number past the end of the worklist is clamped to the last page.
- An empty worklist reads "nothing needs attention"; a failed read never does.
- A failed background refresh keeps the last result and offers retry.
- A cron expression that cannot be evaluated makes the Source unscheduled.
- A retired Source is not evaluated for freshness.
- Items on retired components or products raise no operational row.

## Requirements *(mandatory)*

### Dashboard

- **FR-001**: All roles MUST get the same dashboard layout: attention first,
  catalog gaps second, inventory totals last. Actions depend on permission.
  Recent activity is outside this common layout: it stays an ADMIN-only panel
  (spec 117).
- **FR-002**: Attention, catalog gaps, inventory and recent activity MUST load
  and fail independently, each with loading, error, no-access and empty states.
- **FR-003**: Product counts MUST use non-retired products; component counts
  active components that are neither libraries nor gone-only; instance counts
  instances that are not `GONE` on active non-library components. Trailing
  7-day deltas use the same populations.
- **FR-004**: Libraries and `GONE` instances MUST appear only as separately
  labelled counts. A count links to a list only when a list of the same records
  exists; there is no instance list, so instance figures are not links.
- **FR-005**: Every count link MUST open a list whose default (or linked
  filter) total equals the count.
- **FR-006**: Every ratio MUST show numerator and denominator; an empty
  denominator reads "no eligible records".

### Source freshness

- **FR-007**: Freshness MUST be derived on read from the Source lifecycle, its
  bound config's schedule and enabled flag, and its last `COMPLETED` run. It is
  never stored and never changes health.
- **FR-008**: States: `stale` (two consecutive scheduled times passed since the
  last completed run), `fresh`, `unscheduled` (manual or paused; shows age),
  `never_imported`, `unmonitored`. Retired Sources have no freshness.
- **FR-009**: Importer config rows, Source list and Source detail MUST show
  freshness. Both lists MUST be filterable by it, and the dashboard freshness
  counts MUST link to those filtered lists.

### Attention

- **FR-010**: Attention MUST have one row per affected item with kinds, failure
  count (where the kind counts failures), latest time, owner where one exists,
  and affected Digital Products for component items.
- **FR-011**: The dashboard preview and a paginated worklist read and page
  (ADR-130 envelope, filterable by kind) MUST use one derivation; totals are
  over all matches.
- **FR-012**: A Source that is `stale` MUST raise an attention row for its
  importer config unless that config already has a failed-run row.
- **FR-013**: The server MUST omit, per role, items about records the role
  cannot read and their share of totals. Expiring-credential and offline-agent
  items are ADMIN only. Non-ADMIN failed-run detail is the general failure
  reason (ADR-142 Amendment 1).
- **FR-014**: The importer-issue figure MUST come from the same derivation.

### Bounded loading

- **FR-015**: Dashboard, sidebar badges, importer list and product detail MUST
  NOT, in the browser, download a full collection to count or join it, request data for a tab
  that is not open, send one request per row, or read an unbounded graph.
  Pickers opened by the user are exempt (ADR-130 decision 6).
- **FR-016**: Page code MUST be split by route. Auth pages and the settings
  frame stay in the initial bundle (research D5).
- **FR-017**: Automated tests MUST fail on a violation of FR-015 or FR-016.
- **FR-018**: The spec artifacts and PR MUST record a dashboard transfer-size
  and request-count baseline. No numeric budget gate is added.

### Follow-ups

- **FR-019** (F1): Non-ADMIN callers MUST NOT receive free-text run error types
  from any read; only recognised error types pass.
- **FR-020** (F2): Non-ADMIN sorting of run errors MUST NOT order by the hidden
  message.
- **FR-021** (F3): A forbidden write or read MUST show the permission message.
- **FR-022** (F4, F5): The two reported flaky tests MUST be confirmed and fixed,
  or the reason for leaving them recorded.
- **FR-023**: Each of F1-F5 MUST be marked in place in the research document.

### Out of scope

Navigation groups and importer metadata (spec 3), the map, health
explanation, Monitoring page, chart library, tags, exposure and infrastructure
lenses.

### Key Entities

- **Attention item**: derived, never stored. Affected item (importer config,
  Digital Product, Component, credential, Import Agent), kinds, failure count,
  latest time, owner, affected products.
- **Source freshness**: derived, never stored. State, last completed run time.

## Success Criteria *(mandatory)*

- **SC-001**: Every dashboard number equals its linked list total for seeded
  retired, library and `GONE` data.
- **SC-002**: Every affected item is reachable from the dashboard in at most
  two actions, and the stated total equals the rows in the worklist.
- **SC-003**: Request counts on the four bounded surfaces are the same for 5
  and for 500 records.
- **SC-004**: No role below ADMIN receives an agent name, credential label or
  free-text failure string from any read touched here.
- **SC-005**: A stopped scheduled import is shown as stale after its second
  missed run.

## Assumptions

- The preview holds 10 rows.
- "Owner" is the owning Team, else the Line of Business; credentials, agents
  and importer configs have none.
- A scheduled time has passed once it is earlier than now, evaluated in the
  server time zone the scheduler already uses.
- `INSTANCE_GONE` stays an attention kind; ADR-142 d2 constrains counts.
- The dashboard summary read may change shape; the frontend ships with it and
  the changeset says so.
- Totals can drop on upgrade; the changeset explains why.
