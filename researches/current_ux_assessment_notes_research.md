# Current Componode UX and API assessment notes

> **Research tracking**
> - **Status:** `reference`
> - **Grilling:** `not-required`
> - **Decisions:** [ADR-142](./adrs/ADR-142-dashboard-evidence-and-navigation.md), [ADR-143](./adrs/ADR-143-shared-map-and-potential-exposure.md), [ADR-144](./adrs/ADR-144-health-explanation-and-fleet-monitoring.md)
> - **Implementation:** none
> - **Refreshed by:** [UX refresh](./ux_importer_refresh_research.md)
> - **Superseded by:** none
> - **Next action:** `none`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** Evidence for the [UX evolution assessment](./ux_frontend_evolution_research.md), which was grilled 2027-01-02 and carries the lifecycle.

**Purpose:** Evidence supporting a comparison with the v0 design repository and a subsequent UX plan. **Scope:** source-based assessment of the checked-out application; documentation only. **Baseline:** `0fd5a12cb6b269becac021dac56026ded8e56798`, inspected 2027-01-01. **Status:** informative research, not an ADR, specification, implementation task list, or measured performance report.

This document distinguishes observed implementation from proposals. No browser workload, database benchmark, accessibility audit, or production telemetry was run. Findings described as risks require reproduction during the eventual spec workflow. Relative links identify the owning primary sources; use the baseline commit above when comparing later changes.

## 1. Preserve the established foundation

The application already has a substantial UX system: grouped collapsible navigation, Geist typography, semantic tokens, light/dark themes, shared page anatomy and async states, URL-synchronized filters and tabs, and server pagination. Avoid framing the next work as introducing these capabilities from scratch. The normative baseline is [docs/ux.md](../docs/ux.md), ratified through [ADR-103](adrs/ADR-103-ux-ui-reference-adoption.md). [ADR-130](adrs/ADR-130-standardized-list-contract.md) standardizes numbered 25/50/100-page UI lists; cursor pagination is reserved for observation streams. The actual dependency versions in [frontend package.json](../packages/frontend/package.json) differ from some historical stack prose; implementation planning should use the manifest.

The current sidebar uses one navigation model for both sidebar and command menu, which is a useful consistency property. It includes Overview, Catalog, Organization, Sources, and Administration. Catalog includes Products, Components, Component groups, Packages, and Suggestions; Sources includes Importers, Import agents, and Importer sources. Targets currently lives in Administration. Role filtering and flags govern visible entries. [Navigation model](../packages/frontend/src/ux/lib/nav.ts)

**Proposal:** retain the single model and URL contracts, but test task language rather than merely rearranging icons. A source is durable provenance, an importer configuration schedules discovery, an agent executes remotely, and a target is a remote access route. Explain those distinctions at each page entry and link related entities contextually. Grouping Targets nearer Importers could improve setup discovery, but retaining role gates is mandatory; a menu relocation must not broaden permissions.

## 2. Dashboard: useful data is present, but semantics and presentation need tightening

### Observed composition

The dashboard requests summary, all importer configurations, and five activity items. It shows catalog totals first, then an attention list and recent activity on the left, and instance health plus catalog completeness on the right. The entire main region waits for summary and the fetch-all configuration request. There is no dashboard product-health distribution or ranked product-impact panel. The dashboard summary already contains component wiring coverage, but its mapper/card render product completeness facets and BOM coverage, leaving wiring coverage unused here. [Page](../packages/frontend/src/ux/app/index.tsx), [mapper](../packages/frontend/src/api/mappers/dashboard.ts), [coverage service](../packages/backend/src/services/catalog-coverage-service.ts)

### Metric truth table

| Surface | Observed calculation | Assessment and proposed treatment |
| --- | --- | --- |
| Products headline | All product rows, without lifecycle filter | Differs from active-product coverage and default-visible catalog intent. Decide whether to align to active products or explicitly label all records and link to that exact population. |
| Components headline | All ACTIVE components | Includes libraries and gone-only components; coverage excludes LIBRARY and gone-only components. Do not reuse its denominator for coverage. |
| Instances headline | RUNNING + STOPPED + ERROR | GONE excluded. |
| Instance health chart | All status entries, including GONE | Its denominator differs from the headline. Separate active operational states from a clearly labeled missing-from-source count, or explicitly disclose the inclusive population. |
| “+N this week” | Rows created in trailing seven days, still within each headline population | This is not net growth, change since last visit, or week-to-date. Label “Created in the last 7 days”; never draw a growth trend from these values. |
| Active importers | Enabled importer configuration count computed in browser | Say “Enabled importer configurations” where precision matters. Enabled does not imply fresh, successful, or monitored. |
| “All healthy” importers | Zero failed-run + offline-agent issues | Does not establish complete freshness or health: never-run or stale configurations may still exist. Prefer “No reported import issues” until a freshness contract exists. |
| Completeness | Separate owner, description, dependency facets over non-retired products | Preserve separate facets, explicit denominators and zero-denominator unknown; do not invent a single quality score. |
| BOM coverage | Population components with one or more BOM rows | Presence is not exhaustive dependency inventory, security coverage, or absence of vulnerabilities. |

Sources: [dashboard service](../packages/backend/src/services/dashboard-service.ts), [stat grid](../packages/frontend/src/ux/components/dashboard/stat-grid.tsx), [instance health card](../packages/frontend/src/ux/components/dashboard/instance-health-card.tsx), [coverage card](../packages/frontend/src/ux/components/dashboard/coverage-card.tsx), [coverage population predicate](../packages/backend/src/services/catalog-coverage-service.ts).

The instance card says statuses are reported by each source's latest import, but URL Checks can also update current instance status under ADR-126. Copy should say “Current reported instance state” and show provenance/freshness when available. An operational state alone is not an availability percentage. [ADR-112 amendment](adrs/ADR-112-product-health-rollup.md)

### Product impact must preserve domain boundaries

Current product health uses only a product's own direct Component dependencies and Components expanded from its own Component Group dependencies. It excludes COMPOSES-inherited and CONSUMES_FROM dependencies. It takes worst-of non-GONE instances on non-retired Components, preferring production when present; otherwise it uses all environments. No usable instances yields null. [Product-health service](../packages/backend/src/services/product-health-service.ts), [ADR-112](adrs/ADR-112-product-health-rollup.md)

**Proposal:** a product panel should first show current derived health with source count and environment explanation. A separate exposure view may list consuming or composing products, but must say “Potentially exposed through declared relationships,” not assert an outage. Extending health transitively conflicts with ADR-112 and needs an explicit decision before implementation. Provider-observed topology must not become causal impact or health evidence; its distinct factual scope is recorded in [docs/ux.md §8](../docs/ux.md).

### Attention is capped and can be noisy

The server orders categories then truncates to 20. The UI displays `items.length`, with no total or disclosure that lower-ranked items may be hidden. Failed runs are suppressed only after a newer completed run for the same configuration; repeated failures before recovery can occupy multiple rows and count as multiple importer issues. Product ERROR entries have observation-time timestamps and no cause detail. Some categories fetch unbounded rows before truncation. Deleted configurations retain failed runs, so null config IDs also warrant a drilldown regression case. [Dashboard service](../packages/backend/src/services/dashboard-service.ts), [attention list](../packages/frontend/src/ux/components/dashboard/attention-list.tsx)

**Proposal:** group repeated failures by configuration/source with latest failure, unresolved count, and recovery status; separate issue count from affected entity count. Return total and counts by kind, bounded preview rows, and a canonical paginated drilldown. Do not imply observation time is the onset of an incident. Severity and ranking should be explicit; potentially affected critical products can be prioritized only with an agreed definition of criticality and exposure.

## 3. Concrete performance and correctness opportunities

| Priority | Observed source pattern | Proposed change | Verification needed |
| --- | --- | --- | --- |
| P0 | Importer page unconditionally fetches all credentials; credential reads require ADMIN. A credential error blocks the page. | Gate admin-only enrichment; render safe config summaries for all authorized readers. Prefer a role-safe credential status summary in importer list rows instead of fetching secret-store metadata. | VIEWER/EDITOR can browse importers without credential requests or 403; ADMIN sees permitted metadata. |
| P0 | Dashboard unconditionally requests admin-only activity feed; rejected activity is mapped to an empty recent-activity list. | Gate activity by permission or design an explicitly authorized separate product activity view. Distinguish error, forbidden, and genuinely empty states. | Each role receives honest widget state with no inaccessible activity requests. |
| P0 | Product detail requests first 100 global pending suggestions, then filters by product locally. | Add `productId` to existing suggestions endpoint, filter before pagination, and page the scoped queue. | A product's suggestion beyond the global first 100 remains discoverable; counts match scoped list. |
| P1 | Dashboard fetches every importer config to compute one enabled count. | Add bounded enabled/paused/never-run/failing counts to existing dashboard summary. | Request count and bytes do not grow with number of configurations. |
| P1 | Importer list fetches full dashboard summary solely for latest runs. Summary returns latest run for every configuration and computes unrelated catalog health/coverage. | Enrich the existing paginated `/importer-configs` response with latest-run summaries for page IDs. Reuse shared latest-run query semantics. Retire the dashboard's unbounded `lastRuns` consumer carefully. | A 25-row page returns at most 25 summaries, no dashboard request, no per-card N+1 fetches. |
| P1 | Sidebar fetches all agents for an attention badge. | Add bounded aggregate counts to an existing permitted agent summary/list response, or a single role-aware shell summary if justified by multiple cues. | Badge requests stay bounded for large fleets and do not execute for non-admins. |
| P1 | Product detail fetches the entire component catalog for mapping; requests history and suggestions before tab selection. | Return necessary Component summary fields in the existing product read model; paginate larger related collections; enable history/suggestions when their tab or preview is visible. | First product overview avoids global component sweep; inactive tabs make no data requests. |
| P1 | Route module statically imports all major route components. | Introduce route-level code splitting, keeping shell and selected entry small; load visualization and specialized form code on demand. | Compare production bundle chunks and cold-load transfer; no invented savings before measurement. |
| P2 | Coverage loads all eligible IDs, all product rows, and dependency surfaces into application memory to derive counts. Dashboard computes health for all active products. | Push counts and predicates to SQL, preserve shared semantics, profile joins/recursive work, consider bounded caching only after measurement. | Counts equal old logic on representative fixtures; measure database time and memory at scale. |

Evidence: [importer page](../packages/frontend/src/ux/app/importers/index.tsx), [credential hook](../packages/frontend/src/api/hooks/credentials.ts), [RBAC](../packages/backend/src/plugins/rbac.ts), [audit routes](../packages/backend/src/routes/audit.ts), [product detail](../packages/frontend/src/ux/app/products/$slug.tsx), [suggestion schema](../packages/core/src/schemas/suggestions.ts), [sidebar](../packages/frontend/src/ux/components/app/app-sidebar.tsx), [routes](../packages/frontend/src/routes.tsx), [coverage service](../packages/backend/src/services/catalog-coverage-service.ts).

The fetch-all helper makes sequential requests until `hasNext` is false. Pagination in primary lists therefore does not guarantee bounded loading in exempt pickers, detail enrichments, or dashboard widgets. Replace these call sites deliberately; do not change every list to cursors in conflict with ADR-130. Existing default query caching is 60 seconds, with dashboard 30 seconds and window-focus refetch disabled; reuse cached results and explicit invalidation instead of adding indiscriminate polling. [List helper](../packages/frontend/src/api/list-query.ts), [App QueryClient](../packages/frontend/src/app.tsx), [dashboard hook](../packages/frontend/src/api/hooks/dashboard.ts)

## 4. API design guidance

Enhance existing endpoints first. Candidate changes are `/dashboard/summary` for compact metrics and freshness, `/importer-configs` for page-scoped operational summaries, `/suggestions?productId=` for correct filtering, and existing product read paths for scoped component enrichment. A new paginated attention endpoint is justified only if attention becomes a reusable worklist whose independent filtering/pagination cannot fit the compact summary. A history-series endpoint is justified only after defining retained observations, aggregation windows, scope, timezone, missing buckets, and retention; current counts cannot reconstruct historic health or coverage.

Keep one shared derivation for dashboard metrics and drilldown predicates. Return numerator, denominator, unit, scope, `asOf`, and explicit unavailable/partial state where needed. Preserve strict Zod input validation, role enforcement, stable sorting with unique tie-breaks, URL filter state, and OpenAPI parity. Any endpoint additions or changed permission surfaces require the project ADR/spec and docs process; these notes authorize none of those changes.

## 5. Grilling inputs

1. Should the dashboard prioritize a product owner, catalog curator, or import operator? A shared fixed dashboard with role-sensitive actions is simpler than configurable widgets, which remain outside the normative scope.
2. Should headline counts match the default-visible worklist exactly, and should libraries be a separate inventory count?
3. Is “impact” limited to existing direct health, or does the user also want separately labeled transitive exposure? What traversals and depth bounds are acceptable?
4. What does freshness mean for manual, scheduled, disabled, failed, empty-success, and agent-offline sources? Do not impose one age threshold without agreement.
5. Should failures be grouped by importer configuration, durable Source, or latest unresolved run? Which timestamp means incident start?
6. Which dashboard filters must apply globally, and which metrics cannot truthfully respond to environment/team/product scope yet?
7. Is historical health/coverage worth retention and aggregation cost, or should the first iteration remain current-state plus existing run history?
8. What seeded catalog sizes, network conditions, and quantitative first-load/API budgets become acceptance gates?

## 6. Later verification workload

Use fixture populations with retired products, active libraries, gone-only Components, no instances, multiple Sources reporting one Component, production/non-production disagreement, no-data health, recovered and repeated failures, deleted configs, empty inventory success, more than 100 suggestions, large agent/config fleets, and each role. Assert metric-to-worklist equality; no silent global-first-page filtering; bounded initial requests and payload size; tab-demand loading; keyboard and screen-reader operation; readable dark/light chart labels; and no false health, coverage, or impact claims. These are suggested future spec acceptance cases, not tests performed in this research session.
