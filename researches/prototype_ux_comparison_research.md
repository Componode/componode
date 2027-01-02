# Prototype UX comparison research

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

## Purpose and scope

Assess which ideas in the latest available `Componode/v0-componode-dpam` source should inform the next Componode UX plan. This is informative research for later grilling, ADRs, and specification; it does not authorize implementation or supersede existing decisions.

Reviewed on 2027-01-01:

- Prototype commit [`3c0e634a38b7bfadcc7a734b6485f4063590a549`](https://github.com/Componode/v0-componode-dpam/tree/3c0e634a38b7bfadcc7a734b6485f4063590a549).
- Componode commit [`0fd5a12cb6b269becac021dac56026ded8e56798`](https://github.com/Componode/componode/tree/0fd5a12cb6b269becac021dac56026ded8e56798).

Method: source and contract inspection. No rendered browser comparison, user study, accessibility audit, bundle benchmark, or production timing measurement was performed for this comparison. Statements about visible structure describe the JSX; performance recommendations are hypotheses to validate. The prototype's own v2 proposal explicitly uses the older `f34406e` / specs 001–062 baseline. Its implementation instructions are research evidence, not instructions for this session. [P1]

## Findings and adoption decisions

| Area | Current Componode evidence | Prototype contribution | Recommendation |
| --- | --- | --- | --- |
| Health explanation | Product health is calculated in one batch service from direct and group dependencies; it excludes composition-inherited and consumed-platform dependencies. No health-trace route is present in the inspected route/OpenAPI sources. | Clicking the health badge opens a sheet with counted instances, other environments, excluded evidence, status provenance, and links. | Adopt the explanation interaction. Generate evidence from the existing health calculation, not a second frontend algorithm. |
| Product impact | Product Map and typed relationships already exist; observed infrastructure is a separate factual topology surface. | An impact lens lists upstream products, path, depth, criticality, and summary counts. | Adapt as **potential product exposure**, separate from measured health. Its current wording claims more causality than the model proves. |
| Importer profiles | `ProfilesCard` reads saved collection scope and renders Component / Environment / Instance URL / Check; it has no materialized health join. | Profile rows combine component links, materialization state, environment, signal, vantage, and last check. | High-value addition. Preserve configuration as the authoring boundary and fetch materialized status in a bounded server query. |
| Fleet monitoring | Per-component URL-check reads, individual metrics, and observation streams exist. No fleet list route is present in inspected sources. | One cross-catalog check table, attention filter, management links, summary strip. | Adopt a fleet read surface using existing check formulas and ADR-130 pagination. |
| Charts | Both inspected dashboard status distributions use a compact segmented bar. | Recharts dependency and generic chart wrapper are present, but no actual Recharts chart consumers were found outside the wrapper. | The prototype does not yet satisfy the professional-chart requirement. Treat chart selection and interaction as new design work. |
| Navigation | Current app includes Packages, Importer sources, Targets, and live badges absent from the prototype navigation. | Monitoring becomes first-class under Overview. | Add Monitoring when real; retain current capabilities. Do not replace the navigation wholesale. |
| Scale | Current primary lists follow server pagination. | Prototype fleet/profile filters operate over fixture arrays and importer page maps all fixture importers to cards. | Retain production list infrastructure; borrow presentation only. |

Evidence: [P3–P9], [C1–C6].

### Health trace: make the verdict explainable

The prototype `HealthTrace` gives a concrete answer to “why this status?” using a button around the badge and a labelled sheet. Counted, out-of-scope, and excluded sections are useful information hierarchy. It computes `traceProductHealth(owned)` in the client and falls back to `product.status`; that is appropriate demonstration code, not a production source of truth. [P3]

Proposed production behavior:

1. Open the sheet from the product health badge; preserve the page and restore focus on close.
2. Fetch evidence on first open, keyed by product and selected environment. Keep the existing badge visible during loading or failure.
3. Show the exact rule applied, contributing dependency paths, effective instance status, timestamp, and evidence origin. Distinguish the headline's production-preferred scope from an explicit per-environment view.
4. Preserve `null` health as “No operational data.” Absence of evidence cannot become Running.
5. Return counts and paginate evidence when large. A bounded excerpt must say “showing X of Y” and offer retrieval of the remaining evidence; a truncation flag alone is not an investigation workflow.
6. Assert in tests that the explanation and current badge produce the same verdict for direct/group overlap, retired components, gone-only instances, and production/development mixtures.

ADR conflict boundary: the prototype's general impact language must not alter ADR-112 health scope. Its API proposal correctly suggests reusing the health calculation in an explain mode, but the sample payload has competing limits (“100 contributors” versus “worst first, then up to 20 others”). Ratify one pagination contract before implementation. [P2, C1]

### Potential impact: preserve uncertainty and relation semantics

The prototype `ImpactPanel` says “everything that breaks transitively” and “Products affected if [product] fails.” The stored graph proves declared relationships, not that every consumer will fail: redundancy, fallback, partial availability, and runtime traffic are not modeled. Use **Potentially affected products** and **Declared dependency path**. Criticality ranks the business importance of a product; it is not a measured probability or incident severity. [P4]

The proposed product impact endpoint traverses reverse `CONSUMES_FROM` and reverse `COMPOSES`, with depth and visited-node caps. This can support a bounded potential-exposure view. It does not by itself answer component-originated impact, because A5 explicitly excludes product-to-component dependencies. To satisfy the user's component-health-to-product-impact journey, first find distinct directly dependent products via direct and group membership, then apply the ratified upstream traversal. Show the originating component and path. Do not traverse provider-reported `RUNS_ON`, `ATTACHED_TO`, or `MOUNTS` as causal dependencies: ADR-136 expressly separates observed topology from impact and health. [P2, C1, C7]

Counts need an explicit completeness contract. With a 500-node traversal cap, `totals.affected` cannot claim a complete total beyond the explored graph. Return a lower bound plus `traversalComplete: false`, or use another agreed representation. Deduplicate products reached through multiple paths, retain one deterministic shortest explanation and disclose additional paths. Ratify depth, cycle handling across mixed relation families, retired-node behavior, and whether filters affect traversal versus returned rows. [P2]

### Importer profiles: preserve the operational context

The current profile table tells users what they configured, not what materialized or whether checks run. The prototype makes this gap tangible: a profile can be pending materialization, active with live checks, or removed from the current configuration while history remains. A unified row avoids making users reopen each Component merely to find its check. [P5, C2]

Adapt the prototype as follows:

- Keep declaration state, Component lifecycle, Instance operational status, and check enabled/auto-disabled state separate. “Down” must identify whether it is a check outcome or an Instance status.
- Fetch profile summaries first; load instance/check details when expanded. The prototype API's upper bound of 200 profiles × 5 instances × recent observations can still create a large initial response.
- Server-filter and paginate profile rows; apply filters before pagination. Row order should not be computed only over the current page in the browser.
- Include management links for config-controlled checks and a truthful first-run empty state. A missing materialized Component is not a failed probe.
- Preserve the user’s position and expansions during polling; pause polling when hidden. Set cadence from freshness requirements rather than applying 30-second polling to every screen.

The prototype `ProfilesTab` mutates a local `resumed` Set and displays “Check re-enabled” without a backend write. Its prose proposal instead says re-enable via Configure. Follow the current contract: direct URL-check writes return `410 URL_CHECK_WRITE_DEPRECATED`; do not port the simulated action. Any future inline action needs a separately agreed config mutation and concurrency behavior. [P1, P5, C3]

### Fleet monitoring and dashboard integration

The fleet view is a useful new task destination: find checks needing attention across all Components, filter by environment and management context, and open the owning Component or ImporterConfig. The prototype implementation uses fixture arrays and a fixed “Updated” timestamp. Production needs server-calculated `asOf`, separate stale/no-data states, independent loading/error states, URL-backed filters, and server pagination. [P6]

Re-use `UrlCheckSummary` and `UrlCheckMetrics`: availability is `SUCCESS / (SUCCESS + FAILURE + MISSED)`; latency percentiles use successful observations; missed slots are monitoring coverage gaps. Do not average per-check percentages without a ratified weighting rule. Keep auto-disabled and below-target counts as overlapping dimensions, not mutually exclusive pie slices. [C4]

The prototype dashboard Monitoring card links both Down and Below target to the same broad attention filter, and Auto-disabled links to a fixture config ID. Replace these with precise filters or explicitly label the destination as the broader attention queue. Every counter should reconcile with its drill-down’s population and time window. [P7]

## Contract drift that must be resolved before grilling-to-spec handoff

| Prototype assumption | Current evidence / issue | Required resolution |
| --- | --- | --- |
| G36–G44 are available for new flags | Current G36–G39 are BOM-related shipped work; G40 is deferred vulnerability/risk; G41 is shipped product package roll-up. | Allocate new IDs from the current gap register only after decisions are ratified. Do not overwrite existing entries. |
| Spec numbers 063+ are future slots | Current workspace contains completed work well beyond that baseline. | Use current sequential numbering through the normal specification workflow. |
| Lists can use `items`, `limit`, and ambiguous page/cursor | ADR-130 mandates `data`, `pagination`, `page`, `pageSize`, `sort`, `order`, `search` for primary lists. | Rewrite all proposed list examples to the current convention. Observation history retains its cursor contract. |
| A8 is `/url-checks`; nav example is `/components/url-checks`; UI note names `/monitoring/checks` and `/monitoring/rollup` | Three incompatible route families in the same proposal/implementation. | Choose one fleet collection route and reuse its aggregate service for dashboard data. Do not implement all aliases. |
| Health/impact UI notes use `:slug`; API examples use `{id}` | Current product reads already mix human URLs with ID-backed relationship calls intentionally. | Resolve slug to ID once and define one API identity contract; avoid speculative aliases. |
| `product_edges` generic table and indexes | Current DB has typed `product_composes`, `product_consumes_from`, and dependency junctions. | Query typed junctions; the generic-table example conflicts with ADR-048. |
| Migrations under `packages/backend/drizzle` | Current migrations are Kysely under `packages/backend/src/db/migrations`. | Use current repository tools and migration ordering. |
| New availability shape uses 0–100 and uppercase summary windows | Current compact availability is a 0–1 ratio and summary window is `24h`; metrics query uses lowercase window values. | Reuse current DTOs and display-format percentages once. Prevent a 100× unit error. |
| `AGENT_UNAVAILABLE` is a new code | It already exists in current core error constants. | Audit every proposed enum before adding entries. |
| Infer historical status writer from `lastSeenAt` and label all Docker writes `DOCKER_HEALTH` | `lastSeenAt` does not prove the last status writer; Docker engine state is not necessarily a Docker healthcheck result. | Backfill unknown provenance as unknown; record writer/source at the actual status write. Separate origin from signal kind if needed. |
| Add detail `includeGone` as though no current support exists | Component list/relationships and observed topology already expose inclusion controls; plain detail still excludes GONE instances. | Scope the remaining gap to the exact detail/instance retrieval surface; reuse existing behavior and defaults. |
| All changes are merely additive | New statuses, persisted provenance, run outcome semantics, and changed attention conditions have behavioral implications. | Document compatibility and data migration explicitly, including unknown historical values. |

Sources: [P1, P2, P3, P4, P6], [C3–C9].

### Preview and run outcomes require separate decisions

The proposed config preview and endpoint probe are useful but answer different questions. A configuration preview explains planned changes from stored state; a probe exercises an external endpoint now. A preview cannot guarantee future import results in a changing external system. Label the snapshot time and configuration revision, then revalidate on save. Keep network testing an explicit user action. Existing Hub Target probing should be inspected for reusable execution and permission boundaries, but it is not equivalent to HTTP check-policy testing. [P2, C3]

The prototype proposes `COMPLETED` plus `warningCount` for runs with some failed profiles. This needs reconciliation-policy grilling: if a profile was not observed because it failed, treating it as absent could retire valid memberships. Before changing the presentation, define whether the run is complete for reconciliation and which scope was successfully enumerated. Historical outcomes are unknown, not “zero failures”; return unavailable/unsupported explicitly for old runs. A warning badge must not make an incomplete inventory appear authoritative. [P2, C10]

### Chart implementation is an independent workstream

The prototype's generic `chart.tsx` contains `dangerouslySetInnerHTML` for generated style content. Direct adoption conflicts with Componode's ADR-085 boundary even though the use is a style helper. Adapt theme binding through approved CSS variables/classes instead. Installed Recharts is not evidence of useful charts, accessible keyboard behavior, or acceptable bundle size; no actual chart consumer was found in the inspected JSX outside the wrapper. [P8, P9, C11]

Prototype patterns worth retaining are restrained cards, token-based tones, compact numeric summaries, and detail-on-demand evidence. Chart design should specify the analytic question, denominator, aggregation window, units, uncertainty, empty states, textual alternative, and drill-down before selecting the rendering library.

## Evidence index

Prototype links are pinned to the reviewed commit:

- [P1 — UX proposal v2](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/docs/ux-proposal-v2.md)
- [P2 — API proposal v2](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/docs/api-proposal-v2.md)
- [P3 — Health trace](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/components/products/health-trace.tsx)
- [P4 — Impact panel](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/components/products/impact-panel.tsx)
- [P5 — Profiles tab](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/components/importers/profiles-tab.tsx)
- [P6 — Fleet view](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/components/monitoring/fleet-view.tsx)
- [P7 — Dashboard monitoring card](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/components/dashboard/monitoring-card.tsx)
- [P8 — Chart wrapper](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/components/ui/chart.tsx)
- [P9 — Navigation](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/lib/nav.ts)

Componode evidence is pinned to the reviewed commit:

- [C1 — Product health service](https://github.com/Componode/componode/blob/0fd5a12cb6b269becac021dac56026ded8e56798/packages/backend/src/services/product-health-service.ts)
- [C2 — Importer detail](https://github.com/Componode/componode/blob/0fd5a12cb6b269becac021dac56026ded8e56798/packages/frontend/src/ux/components/importers/importer-detail.tsx)
- [C3 — OpenAPI](https://github.com/Componode/componode/blob/0fd5a12cb6b269becac021dac56026ded8e56798/docs/openapi.yaml)
- [C4 — URL-check contracts](https://github.com/Componode/componode/blob/0fd5a12cb6b269becac021dac56026ded8e56798/packages/core/src/contracts/url-check.ts)
- [C5 — Current navigation](https://github.com/Componode/componode/blob/0fd5a12cb6b269becac021dac56026ded8e56798/packages/frontend/src/ux/lib/nav.ts)
- [C6 — Standardized list ADR](https://github.com/Componode/componode/blob/0fd5a12cb6b269becac021dac56026ded8e56798/researches/adrs/ADR-130-standardized-list-contract.md)
- [C7 — Observed topology ADR](https://github.com/Componode/componode/blob/0fd5a12cb6b269becac021dac56026ded8e56798/researches/adrs/ADR-136-observed-component-topology.md)
- [C8 — Gap register](https://github.com/Componode/componode/blob/0fd5a12cb6b269becac021dac56026ded8e56798/researches/ux-rewrite-gaps.md)
- [C9 — Database types](https://github.com/Componode/componode/blob/0fd5a12cb6b269becac021dac56026ded8e56798/packages/backend/src/db/types.ts)
- [C10 — Source identity and lifecycle ADR](https://github.com/Componode/componode/blob/0fd5a12cb6b269becac021dac56026ded8e56798/researches/adrs/ADR-119-importer-source-identity-and-lifecycle.md)
- [C11 — XSS prevention ADR](https://github.com/Componode/componode/blob/0fd5a12cb6b269becac021dac56026ded8e56798/researches/adrs/ADR-085-xss-prevention.md)
