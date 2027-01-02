# UX and frontend evolution assessment

> **Research tracking**
> - **Status:** `awaiting-spec`
> - **Grilling:** `complete`
> - **Decisions:** [ADR-142](./adrs/ADR-142-dashboard-evidence-and-navigation.md), [ADR-143](./adrs/ADR-143-shared-map-and-potential-exposure.md), [ADR-144](./adrs/ADR-144-health-explanation-and-fleet-monitoring.md)
> - **Implementation:** none
> - **Refreshed by:** [UX refresh](./ux_importer_refresh_research.md)
> - **Superseded by:** none
> - **Next action:** `create-spec`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** Grilled 2027-01-02; outcome in section 14 and ADR-142 to 144. Import preview, endpoint probe, partial run outcomes and graph editing are deferred.

**Purpose:** Compare the current Componode UX with the latest available Componode v0 prototype, and prepare detailed design guidance for a subsequent grilling, ADR, and specification process.

**Scope:** Dashboard usefulness, professional data visualization, navigation, importer classification and journeys, frontend/data efficiency, and API reuse. Documentation only. Recommendations below are proposals, not ratified decisions or executable implementation tasks.

**Initial assessment:** 2027-01-01. **Latest-main refresh:** 2027-01-02 at `5c6610d40eb31b50c4fa2ffadc8150b32ac6d207`.

**Current handoff:** read the [latest-main and importer refresh](./ux_importer_refresh_research.md) alongside this plan. It integrates the merged Proxmox/n8n/shared-tag research, confirms that the assessed runtime surfaces have not changed since the initial baseline, and elevates the shared visual map into the delivery sequence. New importer capabilities remain proposals, not shipped functionality.

## 1. Read this before using the recommendations

The strongest direction is to make Componode explain **what needs attention, why, and which Digital Products may be affected**, while keeping catalog coverage and operational evidence distinct. Keep the existing visual identity, list conventions, and domain model. Adopt the prototype's explanation and monitoring patterns after reconciling them with current contracts.

This is a source-level assessment of two pinned revisions:

| Repository | Reviewed revision | Evidence boundary |
| --- | --- | --- |
| Componode | [`0fd5a12cb6b269becac021dac56026ded8e56798`](https://github.com/Componode/componode/tree/0fd5a12cb6b269becac021dac56026ded8e56798) | Local checkout matched remote HEAD when checked. Read frontend, backend services, OpenAPI, guides, specs, constitution, and ADRs. |
| v0 prototype | [`3c0e634a38b7bfadcc7a734b6485f4063590a549`](https://github.com/Componode/v0-componode-dpam/tree/3c0e634a38b7bfadcc7a734b6485f4063590a549) | Read current source and proposal documents from a temporary shallow clone. UI data is substantially fixture-backed. |

Neither application was run for this assessment. Statements about rendering, interaction quality, request volume, or performance are source-derived findings or proposed acceptance criteria, not measured browser results. No usability sessions, bundle measurements, production query plans, or accessibility certification were performed. Validate these in the later specification workload.

Supporting evidence is split by purpose:

- [Current implementation assessment](./current_ux_assessment_notes_research.md): current data paths, metrics, pagination, and API opportunities.
- [Prototype comparison](./prototype_ux_comparison_research.md): adopt/adapt/reject findings and stale proposal assumptions.
- [Current UX reference](../docs/ux.md), [vocabulary](../CONTEXT.md), [constitution](../.specify/memory/constitution.md), and [ADR index](./architecture-decisions.md): authoritative boundaries; this research does not supersede them.

### Handoff procedure

1. Recheck both revisions and resolve any intervening changes against the evidence documents.
2. Grill the decisions in section 12. Record accepted options and rejected alternatives; leave unresolved items explicitly open.
3. Ratify decisions that change the existing closed contracts using new ADRs or amendments with back-pointers. Allocate current gap/spec/ADR numbers; do not reuse numbers from the prototype.
4. Invoke `speckit-auto` only after the design is settled. Generate specs, plans, and tasks; implementation proceeds from `tasks.md`.
5. Use the verification scenarios in section 11 as inputs to test-first tasks, including Playwright. Completion means data correctness, bounded loading, and actionable drill-downs, not visual similarity alone.

## 2. Comparison and priorities

| Area | Current Componode | Latest prototype idea | Assessment and priority |
| --- | --- | --- | --- |
| Visual foundation | Geist, tokens, shared states, dedicated Product Map, list standards already shipped | Same general visual language | Preserve. A second visual rewrite offers less value than clearer evidence. |
| Dashboard | Counts, attention, activity, instance distribution, completeness | Adds monitoring rollup with drill-down | Adopt direction; first reconcile populations and remove dashboard fetch-all dependencies. P0. |
| Health explanation | Product health is derived under ADR-112; badge alone does not fully explain contributors | Health trace sheet and status provenance | Highest-value new workflow. Explain existing health without silently changing its formula. P1. |
| Product impact | Declared relationships and read-only maps | Impact lens, downstream products and criticality | Useful as **potential exposure**, not proof of an outage. Requires graph semantics and bounded traversal decisions. P2. |
| Monitoring | Component-scoped URL Check reads and detail | Fleet worklist and dashboard monitoring card | Adopt as server-paginated operational workspace; reuse metrics semantics. P1. |
| Importers | Eleven registered types, paginated configurations, specialized builders | Web/API profile status and preview workflows | Add category/capability discovery, then live profile outcomes. Keep current list standards. P1. |
| Charts | Status bar and completeness bars | Chart package available, but no substantive Recharts consumers found outside wrapper | Neither repository establishes a professional analytical chart system yet. Specify one, rather than copying a dependency. P1. |
| Data loading | Primary lists paginate, but several secondary consumers still fetch full collections | Mock arrays and local filtering | Preserve current pagination and close secondary-loading gaps. Prototype is not a performance reference. P0. |
| Contracts | Current typed junctions, Kysely, standardized lists, BOM and topology capabilities | Proposal based on spec 062, nine API workstreams | Reconcile each operation before designing new ones. Several proposal paths, gaps, and schema references are stale. P0. |

Evidence: [current assessment](./current_ux_assessment_notes_research.md), [prototype assessment](./prototype_ux_comparison_research.md), [spec 062](../specs/062-prototype-ux-parity/spec.md), and [ADR-130](./adrs/ADR-130-standardized-list-contract.md).

An additional P0 correctness risk: the importer list unconditionally requests admin-only credentials and can block on that error; the dashboard requests admin-only activity and can render rejection as an empty feed. Reproduce both with VIEWER/EDITOR during the next bugfix/spec workload. Gate optional reads by permission and keep the authorized page usable. These are source-derived risks, not runtime-reproduced defects; evidence is in the current assessment.

## 3. User jobs and success paths

**User priority clarification:** visual mapping is a central product workflow for discovering dependencies, assessing potential impact, and troubleshooting. The dedicated mapping proposals below supersede this assessment's earlier emphasis on impact tables as the primary experience. Lists remain synchronized accessible alternatives and evidence views, not replacements for the map.

### Visual mapping: latest proposal and adoption direction

The initial comparison concentrated on `ux-proposal-v2.md` and its impact panel; it did not sufficiently assess the newer dedicated [dependency-map UX review](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/docs/dependency-map-ux-review.md) and [implementation proposal](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/docs/dependency-map-implementation-plan.md). Those propose a substantially richer shared visual mapping experience, not merely a ranked impact list. Their [interactive HTML reference](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/docs/assets/dependency-map-proposal.html) is a subsequent rendered-validation target; it has not been browser-tested in this session.

Adopt this as the proposed visual destination, subject to the specific contract decisions below:

| Capability | Recommended experience |
| --- | --- |
| Shared Product and Component map | One deterministic layered canvas and interaction model, centered on either entity. Preserve typed product, group, component, and instance identities. |
| Dependencies lens | Show declared relations with direction and readable relationship names. Include curated and importer-declared edges where supported, with provenance filters. |
| Impact lens | Visually trace potential dependents over approved relation types. Highlight the selected path and show distinct product counts/criticality alongside it. This is potential exposure, not automatic propagation of the health badge. |
| Infrastructure lens | Show observed instance-to-host/network/storage relationships as a distinct bipartite view, with Source and observation age. Aggregate shared targets server-side; retain the evidence table. |
| Explore from here | Recenter without leaving the map; keep an exploration trail and browser Back behavior. Offer Open detail separately. |
| Depth and direction | Start at one hop, allow bounded two/three-hop exploration. Prefer labels “What it depends on” and “What depends on it” over ambiguous upstream/downstream language. |
| Groups | Show the real Product → Group → Component path. Expand members in place on demand. Show status distribution/counts with a defined population, rather than inventing a group health verdict. |
| Inspector | Dock beside the graph on wide screens; use a focus-managed sheet at narrower widths. Summary, Path, Evidence, and authorized Actions stay close to the selection. |
| Shareable investigation | URL records focus, selected entity, lens, depth, direction, and filters. Copy link reconstructs the investigation; unavailable entities receive an honest state. |
| Overflow | Show hidden-node and known-error counts, expand/collapse, and disclose incomplete traversal. Failures must not disappear behind an unexplained `+N`. |
| Accessible twin | Graph/List toggle shares scope and selection; an indented relationship outline remains usable without SVG edges. Keyboard navigation and visible status symbols supplement color. |

Troubleshooting acceptance journey: open a product with ERROR → inspect its contributing instance/check → show the declared group/component path → switch to potential Impact and inspect dependent products → switch to Infrastructure to identify shared reported support → inspect Source/run/freshness → copy the investigation link. Switching lens must not imply that observed infrastructure proves the cause of the error.

### Mapping decisions that need correction or explicit ratification

- The newer plan is more current than the older v2 prose, but still uses a v1.2.0 baseline. Reproduce its reported coloring, overflow, and inspector defects against the pinned current checkout before treating them as confirmed bugs.
- Its original review mentions a “single-point-of-failure” marker for shared infrastructure. Adopt “Shared infrastructure” with factual supported-component counts instead: sharing alone does not prove lack of redundancy or causal failure.
- Relation kind and provenance cannot both compete for the same dash encoding. Use directional geometry/labels for relation and a separate provenance marker/inspector field; validate the final legend with users.
- Do not dim text to a fixed 25% opacity if that makes it unreadable. De-emphasize context while preserving contrast and keyboard focus.
- Fixed 24-hour staleness and shared-target thresholds are prototype defaults, not ratified facts. Use explicit freshness policy and factual counts first.
- A bounded server graph read is preferable to browser fan-out. Return nodes, typed edges, scope, observation timestamps, counts, and truncation/completeness metadata; load expansion and evidence separately. Reuse current relation services before adding routes.
- Infrastructure graph presentation changes ADR-136's table-only surface. Shared-tab consolidation changes ADR-103/127/128 and legacy tab behavior. Depth, recenter, fit-to-view, and any viewport controls need explicit scope decisions against ADR-118; do not assume the existing read-only allowance approves them all.
- Graph-assisted relation authoring, suggestion ghost previews, cycle preflight, and Undo are a separate later work package. Reuse existing mutation/suggestion APIs, keep server validation authoritative, and do not infer cycle safety from a partially loaded graph.
- Treat proposed 60/150-node limits and layout/render budgets as measurement candidates. Bounded expansion, deterministic layout, lazy map loading, and a complete retrievable list matter more than copying those numbers.

**Revised sequencing:** elevate the shared map, inspector, group expansion, URL state, and bounded exploration into a first-class workstream alongside health explanation. Add the Impact and Infrastructure lenses as explicit slices of that workstream. The earlier R6 is not intended as a table-only substitute for this experience. Grilling must address these dedicated mapping proposals before creating implementation specs.

Design around three jobs, available within the existing role model rather than new personas-as-permissions:

| Job | Entry | Decision | Successful next action |
| --- | --- | --- | --- |
| Operate the catalog | Dashboard / Monitoring | Is this current operational failure, stale evidence, or an import problem? | Open the responsible Component Instance, URL Check, Importer configuration, or Source. |
| Own a Digital Product | Dashboard / Product detail | Which declared dependencies explain its health, and what business context matters? | Inspect evidence, find the responsible team/runbook, and assess potential dependent products. |
| Curate coverage | Dashboard / Catalog | What is unowned, unmapped, unmonitored, or outside collected scope? | Open a matching filtered worklist, assign ownership, review suggestions, or configure an importer. |

Preserve VIEWER read paths where APIs permit them. Editors receive curation controls. Administrators receive credentials, targets, and Import Agent operations. A read-only user should still understand a failure without encountering a dead administrative link.

## 4. Dashboard design proposal

### 4.1 Information hierarchy

At wide desktop widths, use a compact header and four summary cards, then a two-column body with a wider triage area. At approximately 768px, place the panels in reading order and retain table overflow where necessary. Avoid shrinking charts into illegible miniatures.

```text
Dashboard                    Scope/filter summary    Updated [time]   Refresh
Product health | Instance status | Catalog coverage | Import freshness

Needs attention / affected products         Coverage by facet
[reason, evidence age, owner, action]        [counts, denominator, action]

Operational evidence                        Importer / Source attention
[monitoring status; bounded history]        [fresh, stale, failed, unknown]

Recent activity (secondary, role-aware; loaded when requested or visible)
```

This is a layout proposal, not a pixel-accurate mockup. Keep headings descriptive and concise. Use “Dashboard” rather than an unsupported “since your last visit” claim. Show time-window labels only for data actually calculated over that window.

The first useful screen should answer:

- Which active products have an error under the existing health rule?
- Which instances have current error/stopped state, and how fresh is the evidence?
- Which coverage gaps have an actionable worklist?
- Which import failures or stale Sources reduce confidence in the catalog?

Inventory totals remain useful context, but should not dominate these decisions.

### 4.2 Metric dictionary and denominator rules

Every displayed metric needs a server-owned definition, population, numerator, denominator where applicable, timestamp/window, filter scope, and drill-down. All ratio cards display `n of d` alongside the percentage; zero denominator means “No eligible records”, not 0% or 100%.

| Metric | Proposed display and definition | Availability / required decision |
| --- | --- | --- |
| Products with an error | Count distinct active products whose existing ADR-112 headline is `ERROR`; also show stopped, running, and no-data counts | Reuse the health computation; a complete distribution is an aggregate enhancement. “No data” is distinct from healthy. |
| Instance status | Counts of non-GONE instances on active Components, with environment filter and evidence freshness context | Current dashboard groups all instances and includes GONE in its chart. Align chart and headline populations before relabeling. |
| Components mapped to products | Existing eligible component population wired to active products, directly or through Component Groups | Reuse `coveragePopulationPredicate` and `wiredComponentIdsQuery`. Excludes libraries and gone-only Components; zero-instance Components remain eligible. |
| Product completeness | Separate owner, description, and dependency-surface ratios for active products | Preserve existing shared derivations. “Dependencies mapped” does not imply health data exists; an empty group can express dependency intent. |
| BOM coverage | Components with BOM evidence out of the currently defined eligible population | Preserve current denominator and explain it. A later “BOM among supported types” metric needs explicit eligibility metadata. |
| Monitoring coverage | Eligible instances with an enabled applicable URL Check / eligible instances | New eligibility decision. A database or repository is not automatically expected to have an HTTP check. Multiple checks on one instance count once in this ratio. |
| Source freshness | Active monitored Sources grouped by fresh, stale, never successfully imported, and unknown; UNMONITORED separately | Define lateness relative to schedule/grace and last successful run. A recent failed run is not freshness success. Manual and file-based imports need explicit policy. |
| External discovery coverage | Imported vs discoverable objects within a provider-declared scope, only when a trustworthy denominator exists | Do not claim organization-wide discovery completeness from configured importers alone. Otherwise show configured scope, known skips, and unknown external coverage. |
| Potential product exposure | Distinct active dependent products reachable through an approved declared-relation traversal | New semantics and API, presented through the shared visual map and accompanying worklist. Never merge with ADR-112 health. Count each product once across shared/group/diamond paths. |

Current semantics: [coverage service](../packages/backend/src/services/catalog-coverage-service.ts), [dashboard service](../packages/backend/src/services/dashboard-service.ts), [ADR-112](./adrs/ADR-112-product-health-rollup.md), and [vocabulary](../CONTEXT.md).

**Important distinction:** catalog mapping, discovery scope, monitoring coverage, and data freshness are four different questions. Keep four named concepts rather than a combined “coverage score”.

### 4.3 Health, freshness, and evidence

Preserve ADR-112: direct Component dependencies plus group members; worst non-GONE instance status, production preferred; null when no eligible health evidence exists. Certificate Components remain health-neutral under the current amendment. Do not propagate platform health into consumers merely because the prototype's impact lens can reach them.

Show freshness independently from status: for example, “Error · observed 12 min ago” or “Running · evidence stale”. A successful import run proves import execution, not Component health. A stopped instance is not automatically an incident. A disabled check is not an up check. Historical availability and current instance status use separate labels.

Where the last status writer cannot be proven, display “Origin unavailable”. Do not backfill precise URL Check/importer provenance by guessing from `lastSeenAt`. Persist provenance at the authoritative write in a future capability; legacy unknowns are acceptable.

### 4.4 Attention queue

Use grouped reasons with visible evidence and a clear next action. Proposed columns: item, reason, product context, owner, evidence age, and action. Group correlated product/instance/check symptoms visually where a reliable relation exists; keep their evidence available rather than suppressing it silently.

Proposed priority is current product error with criticality context, then loss of monitoring/import visibility, then curation gaps. Criticality is a prioritization hint, not a synthetic severity or inferred outage. Allow separate “Operational” and “Catalog” views if a mixed queue becomes confusing.

Counts must cover the full authorized matching set, not a limited preview array. Show “20 of N” with View all; define total accuracy when traversal or data collection is incomplete. Recovered issues disappear according to server-owned supersession rules. Reuse existing `OFFLINE_AGENT` and certificate-change concepts rather than inventing duplicate kinds. Final ordering, grouping keys, and resolution rules require grilling.

On failed refresh, retain the last successful result with its timestamp and an explicit retry state. An empty valid queue says “No matching items”; a failed request never says “All healthy”. Render independently loaded panels independently.

## 5. Professional chart guidelines

### 5.1 Chart selection

| Question | Preferred visualization | Why / interaction |
| --- | --- | --- |
| How many instances are running/stopped/error? | Horizontal stacked status bar with labelled counts | Compact overview; each category links to the matching worklist. Keep GONE separate by default. |
| Which product teams have the largest known gaps? | Sorted horizontal bars with numerator/denominator and an adjacent table | Compare values on a shared axis; support a bounded Top N plus Other disclosure. Label the ranking metric explicitly. |
| How complete is the catalog? | Separate bullet/progress bars for each facet | No weighted composite score; each bar opens its exact gap filter. |
| How has a check behaved? | Availability line and latency line in separate aligned panels | Explicit units, window, sample count, missing buckets, and target if configured; avoid dual axes. |
| How fresh are imported observations? | Ordered freshness buckets with counts | Make never imported, stale, and unmonitored visible; do not disguise them as zero age. |
| Which products could be exposed? | Bounded deterministic visual map with selected paths, side inspector, and synchronized ranked worklist | The map is the primary relationship investigation surface. Fetch depth/expansions on demand; the table supplies an accessible equivalent and detailed comparison. |

Avoid decorative gauges, 3-D, excessive doughnuts, smoothed lines that imply unobserved intermediate values, and animation on each poll. A chart should earn its space by enabling comparison or a decision that a number cannot.

### 5.2 Shared visualization contract

Proposed `ChartFrame` pattern: title; one-sentence scope; value/unit/window; plotting area with reserved height; accessible summary; view-data action; last-updated/partial-data state; and optional drill-down. All charts use shared tokens, numeric formatting, time formatting, tooltip anatomy, and loading/error/empty states.

- Bars start at zero; percentages use a clearly labelled 0–100% scale unless a justified zoom is explicit. Use consistent domains across comparable small multiples.
- Semantic status colors mean the same thing everywhere. Ordinary category colors use chart tokens, not error/warning tones. Labels, symbols, and line patterns supplement color.
- Tooltips work on focus as well as pointer interaction. Key results and navigation remain available without a tooltip.
- Provide an adjacent data table or equivalent structured text. Include units and denominators in accessible names. A generic “chart” label is insufficient.
- Respect reduced motion and visible focus. Verify light/dark themes, keyboard use, 200% zoom, and narrow supported widths.
- Reserve chart height during loading; small empty datasets retain a readable textual result. A single data point is a point, not a fabricated trend.
- Missing intervals stay gaps. A time-series response identifies bucket width, UTC timestamps, display timezone, and sample count; aggregations are computed server-side.
- Availability must reuse the current URL Check metric definition. Do not turn MISSED/no-data into successful observations. A fleet percentile is not the average of per-check percentiles; avoid that aggregate until its sampling definition is settled.
- Current availability DTOs use a 0–1 ratio; the prototype's proposal uses 0–100 in places. Normalize once in the mapper/formatter and test 0, 0.992, 1, and null explicitly. Reuse the current lowercase query-window contract rather than copying prototype examples.
- Historical product-health and coverage trends need actual retained snapshots or reproducible historical state. Current counts and creation deltas cannot reconstruct those trends.

Accessibility basis: W3C recommends descriptions that communicate the essential information in complex graphics and alternatives beyond color ([complex images](https://www.w3.org/WAI/tutorials/images/complex/), [use of color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)). These sources support the accessibility guidance; the visualization choices above are design recommendations.

### 5.3 Library decision

The prototype installs Recharts and includes a wrapper, but source search found no substantive rendered-chart consumers outside that wrapper. Current Componode has no chart library in its frontend manifest. This is not evidence of a validated chart implementation or a measured bundle cost. See [prototype evidence](./prototype_ux_comparison_research.md) and [frontend manifest](../packages/frontend/package.json).

Recommended evaluation: use existing HTML/CSS for simple distribution and coverage bars; evaluate one shared, lazy-loaded chart library for interactive time series. Recharts is a candidate for React/shadcn familiarity, not a pre-approved dependency. Compare an accessible line chart implementation against a second candidate only if the first fails the real requirements. Measure gzip transfer, rendering, keyboard/screen-reader behavior, and maintenance cost with the actual chart workload. Do not migrate Vite to Next.js to adopt prototype visuals.

The prototype chart wrapper also uses `dangerouslySetInnerHTML` for styling, conflicting with ADR-085. Adapt theme binding to approved CSS variables/classes rather than copying that wrapper verbatim; see the prototype evidence document.

## 6. Navigation proposal

Retain a shallow sidebar and one shared navigation definition for sidebar, command palette, and breadcrumbs. Prefer explicit group names over adding another hierarchy of menus.

| Group | Proposed destinations | Rationale |
| --- | --- | --- |
| Overview | Dashboard; Monitoring when supported | Separate overview/triage from the detailed check worklist. |
| Catalog | Digital Products; Components; Component groups; Packages; Suggestions | Keep the product model central and preserve current capabilities absent from the older prototype. “Digital Products” label is a proposal; paths remain `/products`. |
| Ownership | Lines of business; Teams | More task-specific than “Organization”; does not imply a tenant layer. |
| Imports | Importers; Importer sources; Import agents; Targets | Group discovery, provenance, and execution routes. Keep admin-only destinations role-hidden. |
| Administration | Users; Credentials; Activity; deployment settings | Administrative controls retain their current permissions. |
| User menu / footer | My sessions; Profile; Appearance; Security; Help | Personal sessions should not appear to require administrative authority. Keep existing URLs and deep links. |

Evidence: [current nav](../packages/frontend/src/ux/lib/nav.ts), [current UX reference](../docs/ux.md), and the [prototype comparison](./prototype_ux_comparison_research.md). This grouping changes the ratified shell convention and needs an ADR-103/UX-reference update after approval.

Use page descriptions to distinguish nearby concepts: **Importers** configure what to collect; **Importer sources** explain where collected evidence came from; **Import agents** execute collection in a network; **Targets** identify access routes. Preserve these terms rather than renaming everything “Connections”.

Keep one obvious primary action per page. Keep the selected section visible in the collapsed sidebar and provide accessible labels. Use breadcrumbs for context, not a second primary navigation. Page/filter/tab state belongs in the URL; back/forward returns to the same page and selection. Existing URLs continue to work after menu relocation.

Monitoring badges need a real aggregate endpoint and omit unknown/error/zero states according to existing nav rules. Do not load every agent or every check to draw a pill. Prototype “Proposal tour”, design-system demos, fixture counts, role preview, and organization switchers are not product navigation.

## 7. Importer classification and setup

### 7.1 Proposed taxonomy

The current manifest has descriptive and execution fields, but no explicit UX category or maturity contract. Additive metadata should live in the manifest/core contract and drive the picker, filters, and generated importer docs from one source. This **Importer category** is distinct from `Component.category` and `provider`; it must not modify component taxonomy. Evidence: [registry](../packages/core/src/importer-registry.ts).

Use one primary category for navigation, with capability tags for overlapping coverage. Classifying by coverage goal makes GitHub's package capabilities and OpenShift's runtime/storage capabilities discoverable without duplicating their cards.

| Proposed category | Importers | Coverage goal | Current maturity caveat |
| --- | --- | --- | --- |
| Source code and delivery | GitHub | Repositories, environments, workflows, runners, package evidence | Live discovery; optional capability/permission limits remain visible. |
| Cloud infrastructure | Alibaba Cloud, AWS, Azure | Account/subscription inventory and cloud building blocks | Alibaba Cloud live; AWS and Azure documented scaffolds. |
| Containers and orchestration | Docker, Kubernetes, OpenShift | Runtime workloads and infrastructure context | Docker/OpenShift live; Kubernetes documented scaffold. Provider-observed topology is factual context, not causal impact. |
| Web and API endpoints | Web URL, API URL | Endpoint Components/instances and managed URL Checks | Live. Explain collection/profile authoring and check execution separately. |
| AI tools and protocols | MCP Server | Intended MCP server/tool discovery | Scaffold: no real MCP connection today. |
| Software composition | SBOM File | Package inventory attached to an existing Component | Real document ingestion; not vulnerability scanning. Optional declared-edge behavior needs explicit explanation. |
| Virtualization and private infrastructure | Proxmox VE (proposed) | Hosts, VMs/LXC, power-state snapshots and observed placement | Research only; identity/completeness decisions remain open. No guest application-health or backup-recoverability claim. |
| Automation and integration | n8n (proposed) | Workflow/publication inventory and resolvable declared calls | Research only; publication is not execution success, and external system dependencies are incomplete. |

Maturity sources: [importer index](../docs/importers/index.md), [AWS](../docs/importers/aws.md), [Azure](../docs/importers/azure.md), [Kubernetes](../docs/importers/kubernetes.md), [MCP](../docs/importers/mcp-server.md), [SBOM File](../docs/importers/sbom-file.md), and each linked importer guide. A category does not imply all advertised coverage is implemented.

Proposed additions: [Proxmox research](./proxmox-importer_research.md), [n8n research](./n8n-importer_research.md), and the [refresh review](./ux_importer_refresh_research.md). The registry still contains eleven importers; these two proposed rows do not change availability or operational coverage totals.

Proposed metadata for later contract design: `category`, explicit implementation status, supported coverage capabilities, and setup-guide reference. Derive execution constraints from existing manifest fields rather than duplicating them. Distinguish capability **supported by importer**, **enabled in configuration**, and **successfully observed in latest evidence**. A “BOM” badge must not mean all three.

Place scaffolds in a clearly labelled experimental/development section, excluded from operational coverage claims. Decide during grilling whether operators can create them by default. Existing configurations remain accessible; never silently reinterpret placeholder data as live inventory.

### 7.2 Two distinct importer surfaces

**Add importer:** a small category-grouped picker. Eleven manifests are a bounded catalog; loading all eleven lightweight manifests is reasonable. Cards show purpose, actual maturity, coverage tags, execution prerequisites, and setup-guide link. Search matches provider, goal, and category. After selection, fetch only that importer's detailed schema and compatible execution choices if the contract allows it.

**Configured importers:** retain a server-paginated operational table. Columns: label/type, category, Source, execution location, schedule/enabled, latest run result, last successful import, and warning count where reliably available. Filters: category, type, enabled, last result, execution location. Avoid one large card per configuration at scale. Run history and configuration editing remain one click away.

### 7.3 Setup and daily operation

Recommended setup sequence: choose importer → review external prerequisites → choose authorized execution route/credential → configure scope → review behavior → save → run → inspect results. Fetch credential/agent/target choices on demand, with server search and pagination; initialize only authorized selectors.

Preserve specialized Docker and Web/API builders. Provide schema-driven fields for simple scope and accessible repeaters for profile/instance/check collections. Advanced JSON remains an explicitly explained fallback; avoid inventing widgets for unknown schema shapes.

Before save, show deterministic configuration effects such as enabled optional capabilities and reconciliation scope. Do not promise exact provider discovery counts. A network probe and a structural preview are different operations, with different permissions, execution location, cost, and failure modes.

For Web/API configurations, adopt the prototype's Profiles tab: a paginated profile list with status summary, materialization state, check state, evidence age, and Component link. Expand a profile to fetch its instances/checks; fetch history only when a check is inspected. Label worst availability/highest p95 as extremes if shown; neither is a fleet average. “Saved, awaiting first run” is not an error.

For all importers, separate run execution result from capability completeness and operational health. A completed run can have unavailable optional inventory; preserve existing capability notes. If adding structured per-profile outcomes, distinguish them from a new terminal run status and agree reconciliation semantics first. Link failures to the precise scope field, profile, Source, or prerequisite that needs attention.

## 8. Frontend efficiency and loading policy

Source inspection shows eager route imports and several complete-collection hooks in dashboard, shell, importer, and detail flows. Primary-list pagination is already standardized; the remaining work is to bound secondary reads and defer expensive views. See [current assessment](./current_ux_assessment_notes_research.md) and [routes](../packages/frontend/src/routes.tsx).

| Surface | Proposed initial load | Deferred load |
| --- | --- | --- |
| Shell | Session + bounded badge counts, with shared cache | Command search when opened/typed; no full-agent inventory for a badge. |
| Dashboard | Small overview/coverage summary and bounded attention preview | Historical series and activity only when visible/requested; no all-config fetch for enabled count. |
| Catalog lists | One server page, total, current filters/sort | Next page on action; no mount-time all-page loop; hover summary uses existing row data. |
| Product detail | Header/overview plus active tab data | Map, health trace, packages, suggestions, and supporting evidence only when selected. |
| Component detail | Header + overview | Relationships/topology/BOM/check history only on active tab or expanded row. |
| Importer setup | Manifest list and selected schema | Credential, agent, and target search only when relevant to selected type and permissions. |
| Importer profiles / Monitoring | One page of summarized rows | Expanded instances/check observations; no per-row metrics requests for every row. |

Proposed techniques:

- Split routes with the existing router's lazy route mechanism; load chart and map chunks on demand. Keep navigation available while a route loads. Review real build output before promising transfer savings.
- Keep ADR-130's `page/pageSize/search/sort/order` contract and 25/50/100 sizes. Reset page on filter changes, retain useful old results while refetching, cancel obsolete searches, and handle an emptied final page after deletion.
- Use server-side filtering for global correctness. Virtualization only reduces DOM work; it does not replace bounded requests. Prefer pagination for ordinary tables; reserve virtualization for measured large expanded views.
- Query keys include every effective filter, entity, environment, and time window. Share summaries between widgets and nav where semantics match. Invalidate affected queries after mutations; do not globally refetch the catalog.
- Set freshness deliberately by data class. Candidate values: manifests 10 minutes, ordinary lists 30–60 seconds, visible monitoring summaries 15–30 seconds. These are proposed UX tolerances, not existing guarantees.
- Poll only the visible, active operational view when needed. Stop in hidden/offline contexts and after terminal run status. Stagger or deduplicate observers. For ordinary browsing prefer user refresh/focus revalidation over continuous polling.
- Clear identity-sensitive cached state on logout/account change. Authenticated responses stay private; never cache credential values. A cached timestamp indicates when data was obtained, not proof of a recent successful import.
- Keep dependencies optional to initial rendering: a badge failure cannot block the shell, nor can an activity failure block health cards. Errors stay local and retry the failed query, not a different sibling query.

TanStack Query considers cached queries stale by default; `staleTime` controls freshness and refetch frequency. Set it intentionally rather than assuming caching removes requests ([official defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults)).

### Proposed performance budgets

Treat these as starting targets for grilling and measurement, not benchmark results:

| Measure | Proposed gate |
| --- | --- |
| User experience | p75 LCP ≤2.5s, INP ≤200ms, CLS ≤0.1 on a recorded representative profile. These thresholds follow [Web Vitals](https://web.dev/articles/vitals). |
| Initial authenticated route code | Aim for ≤250 KiB gzip JS excluding deferred feature chunks; baseline before agreeing a hard gate. |
| Dashboard data | Aim for ≤100 KiB compressed initial JSON and ≤4 route-owned reads, excluding session/bootstrap; no count derived from downloaded full collections. |
| List/detail data | One page per primary list; no hidden-tab fetches. Default 25 rows, maximum 100. Record payload size and query count as catalog size grows. |
| Charts | Server-bucketed series, proposed maximum 240 points per series and bounded series count; explain aggregation. No raw-observation download to paint an overview. |
| API performance | Candidate p95 ≤300ms for indexed ordinary lists/summary, ≤750ms for bounded explain/impact reads on the agreed dataset; record hardware/concurrency. |

Measure cold and warm navigation at 500 products/5,000 Components/2,000 checks, then a scale case of 5,000 products/100,000 Components/20,000 checks. Include dense group memberships and long observation histories. Record device, network/CPU throttle, DB hardware, request count, compressed bytes, SQL duration, and DOM/render cost. Counts may stay expensive even when result rows are paginated; measure the count query separately.

## 9. API consolidation and enhancement plan

These are candidate contracts. All paths below are relative to `/api/v1`. Reuse existing services and population predicates; one route per visual card is not a design goal. Existing operations are documented in [OpenAPI](../docs/openapi.yaml).

| Need | Existing anchor | Recommended decision | Priority |
| --- | --- | --- | --- |
| Dashboard counts + coverage | `GET /dashboard/summary` | Enhance this route; return enabled-config and bounded nav/monitoring counts where authorized. Stop frontend fetch-all counting. Avoid a parallel overview endpoint. | P0 |
| Heavy summary vs lightweight consumers | Dashboard summary contains attention, coverage, all-config last runs | Add an explicit allowlisted section selection if profiling justifies it; omitted sections should not execute their SQL. Preserve default compatibility during migration. | P0 |
| Importer list context | `GET /importer-configs`, dashboard `lastRuns` | Put batched latest-run summary and authorized credential display metadata on paginated config rows; remove this screen's dependency on the whole dashboard. Reuse existing fields first. | P0 |
| Badge counts | Sidebar full-agent reads and suggestion totals | Add counts to a lightweight existing summary section, role-scoped; compute distinct matching entities server-side. Do not add a second fleet-list API just for pills. | P0 |
| Detail/suggestion/picker scope | Existing component, product, agent, target, credential, suggestion lists | Use existing filters first; add exact IDs/product scope and search only where absent. Replace first-page-global-then-local-filter and full-catalog joins. | P0 |
| Fleet URL Checks | Per-component check list and per-check metrics/observations | New `GET /url-checks` is justified for cross-component filtering; standard paginated envelope, batched summaries, bounded optional recent observations. Reuse the same metric implementation. | P1 |
| Web/API live profiles | Config detail/scope + Source collection scope + component checks | Prefer `GET /importer-configs/{id}/profiles` only if existing Source reads cannot supply materialization + check evidence without fan-out. Define profile pagination separately from expanded instances. | P1 |
| Health explanation | Product detail health + health service | Add an on-demand explain read, candidate `GET /products/{slug}/health-trace`, sharing the actual rollup inputs/rule. Resolve slug/id conventions before ratification. | P1 |
| Instance provenance | Existing Component instance DTO | Add nullable authoritative provenance fields to existing reads; no standalone provenance API per row. Persistence changes need an ADR/spec. | P1 |
| Full attention worklist | Dashboard bounded preview | If no existing filterable worklist can represent all kinds, add a paginated attention read backed by the same derivation. Do not duplicate rules between routes. | P1 |
| Potential exposure | Product relations, Component relationships, typed junction tables | Start with direct dependent-product summaries on existing reads. Add bounded `.../impact` traversal only for the new transitive use case. | P2 |
| Historical dashboard charts | Check metrics/observations already retain observations | Extend existing metrics with bounded buckets first. New dashboard time series only for data with explicitly supported history/retention. | P2 |
| Import preview/probe | Existing schema validation and execution paths | Defer new POST preview/probe until a clear workflow gap remains; reuse the planner/validation/execution restrictions. They are not GET reads. | P2 |
| Run outcome detail | Existing run detail/errors/changes/aggregates | Extend current summaries or paginated child reads rather than inventing a second run model. | P2 |

### 9.1 Response consistency

Paginated worklists use the ADR-130 envelope. Totals honor the same filter population as rows. If a facet intentionally ignores its own selected filter, give that count an explicit `facetTotals` concept and document it; do not call it the filtered total.

Summary enhancements should identify calculation time, scope, and completeness. If combining cached sections, include per-section timestamps. Only claim a coherent snapshot if the backend actually provides one. A `partial`/truncated state includes a reason and a way to inspect the remaining evidence where feasible; never present a capped count as the full total.

Separate **evaluation scope** from **display pagination**. Health computes from all eligible contributors, then paginates explanation rows. A partial explain page must not change the health badge. Impact counts must disclose whether traversal was exhausted; lower bounds are labelled, not shown as exact totals.

Use summary/detail projections only where they avoid material over-fetching. Do not add an arbitrary field/filter DSL; preserve strict input validation and whitelisted sorting. Every endpoint extension includes OpenAPI, permission checks, mapper updates, and generated documentation in its future implementation change.

### 9.2 Server efficiency

Use set-based joins/aggregates and bounded batches rather than one query per card, row, or graph node. Reuse health and coverage derivations so dashboard, list filter, and detail explain agree. The backend still needs query-plan measurements: pagination limits transfer but does not prove cheap aggregates or `COUNT(*)`.

For high-cardinality queries, inspect `EXPLAIN (ANALYZE, BUFFERS)` on representative fixtures before proposing indexes. Index choices depend on actual filters, sort columns, join keys, and write cost. Avoid copying prototype indexes on nonexistent tables. Typed junctions remain canonical; no polymorphic `product_edges` table.

Consider short private caching for expensive summaries only with explicit freshness budgets and identity/role-aware keys. Conditional requests are useful for unchanged responses but do not automatically avoid recomputation. Introduce materialized aggregates only if measured costs justify update/invalidity complexity; do not persist derived health merely for convenience.

### 9.3 Impact semantics requiring ratification

Recommended first slice: direct products depending on a Component, including group-mediated dependence, with deduplicated counts and evidence paths. A second slice can traverse reverse product composition and reverse platform consumption as **potential exposure**. Specify every allowed edge and direction, retirement behavior, cycle handling, depth/node caps, path ordering, and multi-path counts before implementation.

Do not traverse `RUNS_ON`, `ATTACHED_TO`, or `MOUNTS` as causal dependencies. Observed topology is explicitly not product impact or health under [ADR-136](./adrs/ADR-136-observed-component-topology.md). Component dependency traversal is another separate choice; BOM contents alone are not edges. Read-only map expansion and a truthful path list are sufficient without introducing pan/zoom/graph authoring.

## 10. Suggested delivery sequence for later specs

These are research work packages, not allocated spec numbers or implementation authorization.

| Package | User outcome | Dependencies | Acceptance evidence |
| --- | --- | --- | --- |
| R1 — Metric and loading correctness | Dashboard and drill-down agree; opening it does not download full configs | Ratify population/copy changes; reuse current contracts | Fixtures for retired/GONE/library/no-data; network assertions; role checks. |
| R2 — Navigation and importer discovery | Users find the right importer and understand its real coverage | IA/category/maturity decisions | Tree-test tasks, category filters, scaffold disclosure, role-aware setup. |
| R3 — Dashboard/chart foundation | Useful, consistent and accessible status/coverage views | R1; chart-library evaluation | Data-table equivalence, keyboard/light/dark/zoom, transfer and rendering budgets. |
| R3M — Shared visual map foundation | Product and Component dependency exploration with groups, inspector, URL state, and list twin | Ratified graph presentation, bounded reads, cycle handling, and accessibility decisions | Selection/deep-link parity, group paths, hidden-error disclosure, and bounded expansion with current Docker/OpenShift data. |
| R4 — Explain health | Product error leads to specific valid evidence | Provenance availability and ADR-112 explain contract | Badge/trace parity across environments, groups, empty/gone/retired/certificate cases. |
| R5 — Monitoring and importer profiles | Operators inspect checks across the fleet and from their configuration | Batched summaries, profile materialization joins | Server pagination/filter tests, first-run state, no per-row fan-out, managed-edit links. |
| R6 — Impact and Infrastructure map lenses | Owners visually investigate dependent products and separately inspect shared observed infrastructure | R3M; ratified traversal/aggregation rules; R4 clarifies health distinction | Diamond/cycle/cap tests, deduplicated totals, source evidence, no observed-topology causal inference. |
| R7 — Advanced preview/history | Safer configuration review and meaningful trends | Explicit history, preview, and outcome semantics | Preview/actual parity where claimed; honest partial results; retention and network restrictions. |

R1 should precede new dashboard widgets. R3M is a first-class workstream alongside R4 and R5 once shared contracts are settled. R6 must not block useful direct health explanations. Provider inventory and the shared map can progress as coordinated slices: see the refresh's proposed n8n/Proxmox sequence. Scoping preview/probe separately avoids turning the initial UX improvement into a broad execution-engine rewrite.

## 11. Verification scenarios for specification authors

### Correctness and integrity

1. A retired product and gone-only Component do not inflate the default dashboard population; explicitly selected historical populations remain labelled.
2. Coverage count and its filtered list agree across direct/group mapping, libraries, zero-instance Components, and retired products. An empty denominator is not a successful percentage.
3. A product with production RUNNING and dev ERROR keeps the current production-preferred headline; its explanation makes both facts visible. No dependencies/no eligible instances is no data.
4. A disabled or never-executed check never appears healthy. Stale RUNNING remains visibly stale. A failed import does not erase the last valid state or imply an outage by itself.
5. Two dependency paths to the same product count once. Traversal caps show incomplete results; observed infrastructure evidence never changes product impact or health.
6. Filtered totals are computed over all matches, not the current page. Search and sort remain deterministic across duplicate names and page boundaries.
7. A relevant suggestion beyond the first global page remains discoverable on the owning product. Picker results include eligible records beyond the first page without fetching the whole set.

### UX and accessibility

8. Users can go Dashboard → reason → evidence → responsible configuration/check in a small, testable number of actions; target three actions for the common failing-check path.
9. A keyboard user can operate filters, chart drill-downs, row expansions, tab changes, and trace sheets. Closing a sheet restores focus. Selected state is shareable in the URL.
10. Chart text/table communicates the same values as the plot; color-independent status identification works in both themes. Tooltips are supplementary.
11. Initial load, stale refetch, empty filter, never imported, partial data, error, forbidden, and deleted-record states are each designed and tested.
12. Test shell/list/detail at 768px and 1280px plus 200% zoom. Broader mobile support is a separate product decision under the existing UX scope.

### Efficiency and permissions

13. Record a network trace for dashboard, importer list, product detail, and fleet page; assert no full-collection loop, inactive-tab read, or one-request-per-row metrics pattern.
14. A hidden browser tab stops optional polling; returning refreshes according to the chosen freshness policy. Changing filters aborts or ignores obsolete responses.
15. Viewer/editor/admin flows expose only permitted choices and server-authorized counts/links. A role-hidden destination's details do not leak through an aggregate response.
16. The largest fixture respects row/series/traversal bounds; report query plans and transfer rather than extrapolating from a tiny mock catalog.

Later specs require regression/unit/integration tests appropriate to the contract plus Playwright coverage of changed user flows. This research itself changes no runtime behavior.

## 12. Grilling agenda and ADR impact

| Decision | Recommended starting point | What must be settled | Likely authority touched |
| --- | --- | --- | --- |
| D1 Dashboard audience and scope | Shared overview, operational triage first | Default scope; useful owner/LOB/environment filters; which cards honor which filter | ADR-103, UX reference, dashboard contract |
| D2 Populations | Align dashboard with visible active catalog; label exceptions | Historical totals; GONE/library/certificate handling; exact drill-down parity | ADR-112 and current coverage/list decisions |
| D3 Freshness | Separate confidence from status | Schedule/grace rules, manual imports, unknown provenance, timestamp semantics | ImporterSource and monitoring ADRs |
| D4 Coverage | Separate mapping, discovery, monitoring, freshness | Eligible monitoring/BOM populations; external denominator provenance | Coverage and importer contracts |
| D5 Attention | Explainable grouped queue with full counts | Priority, deduplication, recovery, owner actions, permission filtering | Dashboard attention enums and relevant ADR amendments |
| D6 Charts | Simple native bars; one lazy-loaded library for time series | Required chart types, evidence/history availability, budgets, accessibility gate | ADR-103; new dependency decision if needed |
| D7 Navigation | Overview / Catalog / Ownership / Imports / Administration | Label tests; target/credential placement; personal settings visibility | ADR-103; preserve existing URLs/permissions |
| D8 Importer metadata | One primary category + capability tags + maturity | Exact labels/status values; scaffold creation policy; generation owner | Core manifest contract, ADR-056/065 as applicable |
| D9 Health explanation | Explain ADR-112 unchanged | Page size, contributor ordering, legacy provenance, stable evidence snapshot | ADR-112 and status-writing/monitoring ADRs |
| D10 Impact | Direct dependent products first; transitive potential exposure later | Edge directions, environments, group paths, cycles, caps, exact vs lower-bound totals | ADR-112/118/127; retain ADR-136 separation |
| D11 API composition | Enhance existing summary/lists; add fleet and explain only where justified | Section projections, route ID conventions, totals, batching, permission boundaries | ADR-070/071/095/104/130 |
| D12 Runtime budgets | Explicit data/JS/request budgets with representative fixtures | Deployment sizes, freshness tolerance, percentile/hardware target, caching | UX guidelines; performance decisions where contract-affecting |
| D13 Preview and run outcomes | Later isolated capability | Save vs run effects; partial success and reconciliation; probe execution limits | Importer execution/reconciliation and URL Check ADRs |

The prototype's gap identifiers and future spec numbers are not available reservations. Current G36–G39 and G41 cover BOM-related work, while G40 reserves deferred vulnerability/risk scope. Do not add flags or edit the gap registry during this research-only phase; register the final capability/fallback pair during the later design/spec workflow. Do not mark roadmap entries shipped based on this assessment.

## 13. Limitations and validation record

Findings are reproducible against the pinned sources and local file links. Runtime screenshots, chart-library bake-off, network captures, usability tests, and query-plan measurements remain required before claiming the proposed experience is validated. Performance targets and importer taxonomy are recommendations requiring grilling, not observations about current production behavior.

Documentation impact: research files only; no application, schema, API contract, generated region, sidebar, roadmap, or ratified ADR was changed. No generated-region regeneration is applicable.

Validation on 2027-01-01: the normal `pnpm --filter @componode/backend docs:oracle:check` and `docs:sidebar:check` commands could not launch because this worktree has no installed dependencies (`tsx` missing). Running the unchanged sidebar checker directly with Node 24 succeeded. The docs oracle remains unverified because it requires the workspace packages/importer manifests. Local research-link and whitespace checks were performed separately; no runtime tests were run for this documentation-only assessment.

## 14. Grilling outcome (2027-01-02)

Sections 1 to 13 are the proposal as researched. Where they differ from the ADRs, the ADRs win.

| Agenda item | Outcome |
| --- | --- |
| D1, D2, D3, D5, D6, D7, D8, D12 | [ADR-142](./adrs/ADR-142-dashboard-evidence-and-navigation.md) |
| D4 | "Catalog coverage" keeps its meaning; Source freshness and Monitored share are separate terms in [CONTEXT.md](../CONTEXT.md). External discovery coverage is not shown |
| D9 | [ADR-144](./adrs/ADR-144-health-explanation-and-fleet-monitoring.md) |
| D10 | [ADR-143](./adrs/ADR-143-shared-map-and-potential-exposure.md): goes beyond direct products and follows Component dependencies |
| D11 | Existing reads are extended; new reads are limited to attention, the map, the health explanation and the URL Check list |
| D13 | Deferred: import preview, endpoint probe and partial run outcomes need their own research |

Defects confirmed in source during grilling, not reproduced at runtime:

1. The Importers page loads ADMIN-only credentials for every role and shows an error page when that read fails.
2. The dashboard requests the ADMIN-only activity feed for every role and shows a refusal as no activity.
3. `GET /dashboard/summary` returns credential labels and Import Agent names to every role.
4. Product detail filters the first 100 global suggestions in the browser, so later ones are missed.
5. Product health reads the reported `environment` and ignores the human override (ADR-034 Amendment 1).

Items 3 and 5 were not in the original assessment. All five belong to the first bugfix spec. The spec order is in the [roadmap](../docs/roadmap.md).

## 15. Follow-ups from the role-gating bugfixes (2027-01-02)

Left unfixed by specs 117 ([PR 422](https://github.com/Componode/componode/pull/422)) and 118 ([PR 423](https://github.com/Componode/componode/pull/423)). They are reported by those workloads and were not re-verified here. The spec that takes an item confirms it first, then marks it in place. The spec numbers are positions in the [roadmap](../docs/roadmap.md) program list, not `specs/` directory numbers. Specs 2 and 3 MUST either fix their items or say why not.

| # | Finding | Take it in |
| --- | --- | --- |
| F1 | An agent-supplied `errorType` is free text, up to 100 characters, returned to every role, so it can carry an admin-only name | Fixed in spec 119: confirmed by test; non-ADMIN reads return only recognised types. The unauthenticated `/metrics` `errorType` label still carries the raw value; take it with F10 |
| F2 | Run errors can still be sorted by the `errorMessage` that non-ADMIN users cannot see | Fixed in spec 119: confirmed by test; non-ADMIN sorting and filtering use the shown values |
| F3 | The frontend checks `FORBIDDEN` in `app.tsx`, but the API returns `AUTH_FORBIDDEN`, so a 403 shows a generic toast | Fixed in spec 119: confirmed by test |
| F4 | `tls-certificate-import.test.ts` (US4) reads the dependency edge right after `COMPLETED`, before it is written; it failed once | Fixed in spec 119: confirmed by delaying the edge pass; the test drains the run queue |
| F5 | The certificate attention Playwright tests failed in a full local run and passed in a smaller one; not compared with the base commit | Fixed in spec 119: the old 20-row attention cap ranked certificate changes below failures and agents left by other tests; the specs read the kind-filtered worklist |
| F6 | Hub target entity history is readable by every role | Program spec 3 |
| F7 | Run pages show non-ADMIN users a raw user id as "triggered by" | Program spec 3 |
| F8 | The empty Importers list invites every role to add one | Program spec 3 |
| F9 | ADMIN sees "Rotate the credential “None”" when no credential is linked | Program spec 3 |
| F10 | The unauthenticated `/metrics` endpoint carries an `agent` label with agent names | Security/auth batch |
| F11 | `docs:importers:check` and `docs:schema:check` report stale files on Windows because of line endings only | Unassigned |
| F12 | `docs/roadmap.md` has one invalid UTF-8 byte on the `115-bugfix-import-phase-crash` entry | Unassigned |
| F13 | Seven broken relative links in `alibaba-cloud-importer_research.md`, `docker-importer-research.md` and `url_check_monitoring_gap_analysis.md` | Unassigned |
