# UX refresh: latest main, Proxmox VE, and n8n

> **Research tracking**
> - **Status:** `awaiting-grilling`
> - **Grilling:** `partial`
> - **Decisions:** [ADR-142](./adrs/ADR-142-dashboard-evidence-and-navigation.md), [ADR-143](./adrs/ADR-143-shared-map-and-potential-exposure.md), [ADR-144](./adrs/ADR-144-health-explanation-and-fleet-monitoring.md), [ADR-145](./adrs/ADR-145-imported-tags-for-product-suggestions.md)
> - **Implementation:** none
> - **Refreshed by:** none
> - **Superseded by:** none
> - **Next action:** `grill`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** UX and shared-tag questions were settled 2027-01-02; the n8n and Proxmox identity, publication, completeness and health questions still need grilling.

**Purpose:** Refresh the UX assessment against latest `main`, and integrate the new Proxmox VE, n8n, and shared-tag research into a coherent visual mapping, dashboard, and importer experience.

**Scope:** Research and assessment only. This is input for other tools to grill, ratify ADRs, and generate specs. No application, schema, API, or ADR implementation is authorized by this document.

**Reviewed:** 2027-01-02. **Status:** proposed, not grilled or ratified.

## 1. Baseline and what changed

Main was fetched and a fresh isolated worktree created on `research/ux-importers-refresh` from [`5c6610d40eb31b50c4fa2ffadc8150b32ac6d207`](https://github.com/Componode/componode/tree/5c6610d40eb31b50c4fa2ffadc8150b32ac6d207). This includes [PR #411](https://github.com/Componode/componode/pull/411), which merged the n8n, revised Proxmox, and shared importer-tag research. The older `proxmox-ve_importer_research.md` was replaced by [proxmox-importer_research.md](./proxmox-importer_research.md).

The prototype remote HEAD remains [`3c0e634a38b7bfadcc7a734b6485f4063590a549`](https://github.com/Componode/v0-componode-dpam/tree/3c0e634a38b7bfadcc7a734b6485f4063590a549), the revision used in the earlier assessment. Its dedicated dependency-map proposal remains the visual destination.

Compared with the earlier Componode baseline `0fd5a12cb6b269becac021dac56026ded8e56798`, `git diff --name-only` reports **no changes** in `packages/frontend`, `packages/core`, `packages/backend/src`, `docs/ux.md`, `CONTEXT.md`, or the constitution. Main's intervening changes concern release/CI/test infrastructure and research. Therefore:

- The prior dashboard, loading, permissions, and suggestion-filter findings remain applicable at source level; they have not become shipped UX fixes.
- Neither n8n nor Proxmox is implemented. The [importer registry](../packages/core/src/importer-registry.ts) still has eleven importers. Do not advertise thirteen working importers or include the proposed ones in operational coverage totals.
- ADR-139's generic target registry already exists and should be reused. It is not new work introduced by these proposals.
- Specs 110–113 now exist. The n8n research's suggested `110-n8n-importer` is stale; allocate identifiers only when specifications are generated.

The method is source/contract comparison plus primary-document verification. The test-instance observations recorded in the importer research belong to those research authors; they were not rerun in this session. No private instance was accessed. The interactive prototype, production app, performance budgets, and accessibility behavior have not been browser-validated here.

Read with the [main UX plan](./ux_frontend_evolution_research.md), [current-app evidence](./current_ux_assessment_notes_research.md), [prototype evidence](./prototype_ux_comparison_research.md), [n8n review](./n8n_ux_refresh_review_research.md), and [Proxmox review](./proxmox_ux_refresh_review_research.md).

## 2. Findings that should change the next design discussion

| Priority | Finding | Required design response |
| --- | --- | --- |
| P0 | Published n8n workflows are proposed as RUNNING; excluded unpublished workflows retire | Explain publication separately from execution health. Decide the health/lifecycle consequence before a green product badge can imply success. |
| P0 | Proxmox identity proposals disagree about VMID, UUID, override tags, and shared component instances | Settle one identity and instance-key contract before showing stable product mappings. A recreated guest must not silently inherit another guest's business links. |
| P0 | Both APIs may expose only what a credential can see | Distinguish successful retrieval from complete inventory. Reduced visibility must not quietly become a healthy-looking smaller graph. |
| P0 | A native Kubernetes grouping label is proposed as an exact product assertion | Reserve explicit-product wording for intentional Componode references or operator-approved mappings. Native grouping remains heuristic evidence. |
| P1 | The map is still one-hop, with duplicated engines and ambiguous failure coloring | Make the shared visual map a first-class workstream, not an optional visualization after table-based impact. |
| P1 | n8n dependency edges and Proxmox placement edges have different semantics | Use shared node/inspector mechanics with separate Dependencies/Impact/Infrastructure lenses and explicit edge evidence. |
| P1 | New target kinds risk duplicating setup pages and APIs | Extend the generic registry, generated forms, `/hub-targets`, and existing importer/credential flows. |
| P1 | Imported tags/topics will be visible but excluded from current curated-tag filtering | Label the two clearly; explain match provenance and decide whether a separate imported-signal filter is needed. |
| P2 | Proxmox backup-job coverage and n8n execution history are tempting dashboard metrics | Define denominators and evidence limits first. Backup-job membership is not recoverability; publication is not execution success. |

These are design/research findings. Source-derived runtime defects still require reproduction in the subsequent test-first bugfix/spec workload.

## 3. Keep the six UX goals together

| User goal | Updated recommendation |
| --- | --- |
| Useful dashboard | Prioritize product errors with explanations, operational state with evidence age, mapping gaps, and import visibility. Add provider-specific evidence only with precise labels and drill-downs. |
| Professional charts | Shared chart frame, units, denominators, no-data/partial states, accessible text/table equivalents. Use charts for comparisons/history; use the visual map for relational exploration. |
| Understandable navigation | Retain the proposed Overview / Catalog / Ownership / Imports / Administration grouping. Provider-specific details sit inside Components and Importers, not new top-level n8n/Proxmox menus. |
| Importer classification | Extend the proposed category catalog with Virtualization and private infrastructure, and Automation and integration. Display maturity separately from category and capability. |
| Lightweight frontend | Route/tab/row-demand loading, server pagination, batched summaries, bounded graph expansion. External API pagination and Componode UI pagination are separate concerns. |
| API simplification | Enhance current summary, list, relation, and topology reads; reuse generic targets and suggestion mutations. Add new bounded reads only for demonstrable cross-entity graph/aggregate gaps. |

## 4. Visual mapping is the primary investigation workflow

The [latest mapping review](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/docs/dependency-map-ux-review.md) and [implementation proposal](https://github.com/Componode/v0-componode-dpam/blob/3c0e634a38b7bfadcc7a734b6485f4063590a549/docs/dependency-map-implementation-plan.md) propose one shared deterministic canvas, three lenses, bounded depth, in-place exploration, compound groups, a side inspector, and synchronized list/outline views. Adopt that direction. The earlier research's ranked impact table is the map's supporting worklist, not its replacement.

### Current source checks

- [Component Relationships](../packages/frontend/src/ux/components/catalog/component-relationships.tsx) computes `centerFailing` from any center-instance ERROR and applies it to every displayed edge. This confirms the coloring implementation described by the prototype review; whether it communicates false causality still needs a rendered task test.
- [Product Map](../packages/frontend/src/ux/components/products/product-map.tsx) uses per-node ERROR coloring, `LANE_LIMIT = 4`, and null group status. Selection inspection follows the canvas rather than being a shared docked inspector.
- Existing routes separately expose Component relationships, observed topology, and product supporting-infrastructure summary. There is no unified bounded multi-hop graph read in [OpenAPI](../docs/openapi.yaml).

### Lens behavior with the new importers

| Lens | n8n | Proxmox |
| --- | --- | --- |
| Dependencies | Workflow → literal sub-workflow/data-table references, only when the opted-in importer can resolve targets in the same run. Published/draft basis is explicit. | Human-curated product-to-VM/group links. Proxmox discovery itself supplies no causal dependency edges. |
| Potential impact | Traverse approved reverse dependency paths, cycle-safely; show unresolved references and distinguish reachable products from known failures. | Traverse declared dependency paths to guests/groups. Do not traverse placement to manufacture a business-impact claim. |
| Infrastructure | No hosting path is inferred from a workflow hostname. Show only evidence supported by a later hosting-link capability. | Guest instance → host; later storage/network attachments. Group shared targets and show observation age, Source/run, and hidden/partial evidence. |

A Product may depend on a workflow or VM/group. Neither importer creates the Product or its business ownership. Native workflow nodes are summarized details, not hundreds of additional Components. Guest disks/NICs should not become graph nodes merely because the provider returns them.

### Graph rules to settle before implementation

1. Use deterministic layers for presentation, but a cycle-safe graph model underneath: n8n sub-workflow cycles and general Component dependency cycles are not product-COMPOSES cycles. Condense cycles or show a clearly marked cycle group; never repeatedly expand them.
2. Keep entity identity independent from layout position. Recenter, selection, and lens changes retain stable IDs and a shareable trail. VM migration should move its observed host edge without creating a new business Component.
3. Distinguish declared, observed, and suggested relations. Suggestions are a separately enabled preview layer, excluded from health and impact totals until accepted.
4. Do not imply “no dependencies” when references are dynamic, outside the imported set, denied, or unsupported. Show a bounded visible graph with explicit unresolved/omitted counts where the backend can calculate them.
5. Expand groups and deeper hops on demand. Overflow carries hidden-node/error counts only when derived over the relevant complete scope. Capped counts are labelled lower bounds.
6. Keep factual evidence freshness visible. Preserving a prior placement after an incomplete read is not a new observation; do not refresh its timestamp or present it as current.
7. Use status labels such as Published, Power state: running, and Check failing to explain what was measured. Aggregate badges retain the ratified health rule until amended, with an explanation of their inputs.
8. Keep relations readable in grayscale, selected paths distinct, and off-path labels legible. Use relation labels/direction and separate provenance markers; avoid overloading dashes for two meanings.

Proxmox's override proposal also needs an authority decision: constitution IV and ADR-014 normally represent distinct provider assets as distinct Components, with Component Groups for human-declared equivalence. Prefer that model until an explicit logical-workload exception is ratified. If such an exception is approved, distinct physical guests still need distinct Instance external IDs; the proposal's Component-ID-plus-`:instance` formula would collide. Matching Docker's `workload:` text does not merge providers under the current `(category, provider, externalId)` deduplication key.

For n8n, unsupported/failed relationship extraction is not an authoritative empty graph. The importer contract distinguishes absence of `relationships` from `relationships: []`; the latter can retire old declarations. Decide preservation and warning behavior for missing published payloads, unsupported node formats, and unresolved references before describing extraction as complete.

### Example investigation journeys

**Workflow troubleshooting:** Product → group/workflow → published sub-workflow path → inspector with publication state, evidence age, unresolved references, and Source/run → potentially dependent products → copy link. Execution failures are unavailable until execution monitoring exists; the map must not invent them.

**Guest placement troubleshooting:** Product → VM/group → Infrastructure lens → selected host and all in-scope guest placements → per-claim Source/run and observation age → optional scope expansion showing other supported Components. “Shared host” is factual; “single point of failure” needs evidence the current model lacks.

**Cross-provider investigation:** a workflow host matching an API hostname, or Docker reporting a VM's workload, is not an identity proof. No cross-Source line is drawn automatically from matching names, addresses, or text IDs. A later correlation/curation capability must define identity, evidence, and human decisions.

## 5. Importer categories and setup guidance

Add these two entries to the existing eleven-type classification as **proposals**, not live options:

| Importer category | Proposed importer | Coverage goal | What the UI must not imply |
| --- | --- | --- | --- |
| Virtualization and private infrastructure | Proxmox VE | Cluster/host/VM/LXC inventory, power-state snapshots, observed placement; later storage/network and backup-job evidence | Guest application health, restore readiness, or causal dependencies from placement |
| Automation and integration | n8n | Workflow/publication inventory, optional data tables, static resolvable workflow dependencies; later package/execution evidence | Successful executions, full external-system dependency discovery, or secret inventory |

These are importer-navigation categories, separate from Component categories (`COMPUTE`, `CONTAINER`, `JOB`, `DATABASE`) and providers (`PROXMOX`, `N8N`, both proposed). Use capability tags across categories: inventory, observed placement, declared dependencies, package inventory, check monitoring. A tag must distinguish supported, configured, and successfully collected capability states.

### Shared setup journey

1. Choose coverage goal/provider and see maturity, supported version evidence, required permissions, and setup guide.
2. Choose a permitted public typed URL or registered target, then Hub/Agent execution where supported. Use the existing generic target kind model; explain administrator-owned target/credential steps to editors without making the whole page inaccessible.
3. Set explicit environment and inventory scope. One Source binding is not a general multi-config partitioning mechanism; explain conflicts before claiming that multiple tag-filtered configs can safely cover one external system.
4. Review whether changing source identity, publication filters, pools, or tag filters will retire/exclude previous inventory. Show exact predicted counts only if the server can calculate them reliably; otherwise explain the rule.
5. Test access with bounded read-only requests, save, run, and inspect outcomes. A credential test is not complete inventory validation or workflow/guest execution.
6. Show run result, collection completeness, optional capability gaps, and evidence age separately. Link to existing Source memberships and run errors/changes rather than building provider-specific history systems.

**n8n details:** publication state, archived state, version evidence, trigger/integration summaries, unknown/dynamic references, imported topics, and safe provider links. Do not render workflow JSON or test webhook URLs; a webhook request can execute a workflow.

**Proxmox details:** power state, guest type, host placement, configured environment, identity strategy, last successful refresh, optional evidence failures, and backup-job membership if supported. “Unknown power state” must not be written as “Guest failed” in UX copy merely because a conservative existing enum mapping yields ERROR.

## 6. Shared imported tags: valuable, but revise the certainty model

The [dedicated tags review](./importer_tags_review_research.md) details the parser, provider length limits, Source evidence, suggestion lifecycle, and visual map behavior for grilling.

The [tag proposal](./importer-tags-product-suggestions_research.md) improves reuse by normalizing provider metadata into `details.topics`, already consumed by [suggestion-signals.ts](../packages/backend/src/services/suggestion-signals.ts). This is different from curated `components.tags`, and its new exact-product signal is not yet implemented.

Recommended refinements:

- Reserve an exact-product assertion for deliberately authored Componode forms such as `componode.product:<slug>` and `componode-product-<slug>`, or an explicitly approved key mapping. Whether generic `product:<slug>` is explicit also needs agreement.
- Treat Kubernetes `app.kubernetes.io/part-of`, Compose project, Proxmox pool, and workflow project names as grouping hints by default. Kubernetes defines `part-of` as the higher-level application the object belongs to, not a Componode Product slug ([official recommended labels](https://kubernetes.io/docs/concepts/overview/working-with-objects/common-labels/)).
- A score of 1.0 is a matching score, not 100% certainty or permission to wire. Retain human accept/dismiss and terminal decision semantics under [ADR-113](./adrs/ADR-113-staged-edge-suggestions.md).
- Present the original allowed signal, normalized interpretation, Source, and match rule in a “Why suggested?” inspector. Redacted values remain redacted; do not preserve raw metadata merely to make explanations richer.
- Avoid lossy exact matching: silently deleting characters or truncating long values can turn an invalid reference into a different valid product slug. Invalid explicit references should remain invalid/unresolved with a safe explanation, not silently downgrade into a fuzzy match.
- Keep imported signals visually separate from curated tags. The current tag filter does not search imported topics; decide a separate filter or clearly explain this limitation.
- Define stale PENDING behavior when a signal disappears. The existing engine leaves nonmatching pending rows untouched; a rescan alone is not evidence refresh. Show loss of supporting evidence or ratify a lifecycle refinement without resurrecting terminal pairs.
- Shared Components can receive reports from multiple Sources. Decide whether current canonical `details.topics` is sufficient or source-specific evidence is needed for reliable explanations; the [contract](../packages/core/src/contracts/discovered-asset.ts) already has `sourceDetails` specifically to preserve Source-specific facts.

The carrier, parser, reason enum, normalization, stale-evidence policy, and source provenance should be one shared design decision. Do not let each importer define its own incompatible product-matching behavior.

## 7. Dashboard and charts with these providers

Preserve the main assessment's metric dictionary and chart standards. Add provider-specific cards only where they answer an operational question:

| Question | Display | Data truth / prerequisite |
| --- | --- | --- |
| Which mapped products need investigation? | Product-health summary → selected map and health explanation | Existing ADR-112 semantics; publication/power-state inputs explained. |
| Where is business mapping missing? | Eligible unlinked Component count by importer category → filtered list/suggestions | Use the existing coverage population, exclude scaffolds/proposed importers, and separate import scope from catalog mapping. |
| Are workflow relationships incomplete? | Known resolvable references plus unresolved/out-of-scope counts | Parser-supported references only; not a percentage of every real runtime dependency. |
| Which hosts are shared? | Infrastructure graph plus ranked support counts | Distinct Components/instances and scope labelled; server aggregation, not sum of paginated rows. |
| Which guests lack configured backup jobs? | Covered / not covered / unknown, with evidence age | No “backup healthy” or “recoverable” claim. Unknown is not uncovered. |
| Is evidence fresh enough to use? | Source/run freshness and capability gaps | Last successful complete observation, not just last attempted run. |

Historical workflow success, guest uptime, and backup success charts remain unavailable unless appropriate retained observations are implemented. Do not manufacture trends from current inventory snapshots. New chart rendering should remain lazy-loaded and share the same summary/window definitions as its drill-down.

## 8. API reuse and performance decisions

Paths below are relative to `/api/v1`; proposed changes are not new implementation instructions.

| Need | Existing surface | Recommendation |
| --- | --- | --- |
| New importer setup | `/importers`, `/importers/{name}/schema`, `/importer-configs`, credential tests | Extend manifest/provider contracts and reuse forms. Schema-driven first; specialized controls only for validated complex choices. |
| n8n/Proxmox connectivity | `/hub-targets`, `/hub-targets/kinds`, existing target lifecycle | Registry entries and schema/migration updates under ADR-139. No `/n8n-targets` or `/proxmox-targets` parallel route families. |
| Imported inventory and diagnostics | Components, Sources/memberships, runs/errors/changes | Enrich relevant existing DTOs with bounded provider summaries; use standard list/filter contracts. |
| Suggested product mapping | `/suggestions`, `/{id}/accept`, `/{id}/dismiss`, `/rescan` | Reuse mutations. Add missing product/component scope and explanation fields only after checking current schema. No second tag-review queue. |
| Component dependency map | `/components/{id}/relationships`, product detail relation reads | Reuse relation services; a new generic bounded graph read is justified only for depth/direction/expansion semantics beyond one hop. Product and Component views share it. |
| Infrastructure lens | `/components/{id}/observed-topology`, `/products/{slug}/supporting-infrastructure/summary` | Reuse evidence queries and add target-grouped, scoped aggregate reads where missing. Avoid per-row topology fan-out and client aggregation of partial pages. |
| Dashboard context | `/dashboard/summary` | Add bounded provider/category/capability aggregates only after defining populations. Do not load raw workflows/guests to count them in the browser. |

External inventory costs differ: n8n returns cursor pages containing heavy workflow definitions; Proxmox lists may be unpaginated and need per-guest enrichment. Bound importer bytes, time, requests, and concurrency independently of UI paging. Fetch complete inventory safely before authoritative reconciliation, persist only allowlisted compact facts, then serve small paginated Componode read models.

The Proxmox proposal's optional degradation and offline-node preservation need core semantics, not a clever frontend. The n8n proposal's failed second page must fail the inventory run; an empty page with a cursor is not end-of-inventory. Partial evidence remains explicit in all summaries/maps.

## 9. Revised sequence and grilling gates

| Workstream | Intended outcome | Decisions before specification |
| --- | --- | --- |
| Shared semantics | Trustworthy status, identity, source completeness, imported-tag evidence | Resolve the P0 findings, Component vs Instance identity, exact vs heuristic matches, lifecycle consequences. |
| Existing UX correctness and efficiency | Consistent populations, permitted reads, scoped suggestions, bounded loading | Reproduce existing source findings; agree metric/filter parity and first-load budgets. |
| Shared map foundation | Product/Component canvas, inspector, URL state, groups, list twin, bounded expansion | Relation directions, cycle handling, accessible keyboard behavior, replacement/redirect plan, ADR-118/127/128/136 amendments. |
| Provider inventory slices | Proxmox guests/hosts and n8n workflows with honest evidence | Target/credential prerequisites, stable identity, version verification, completeness/reconciliation policy. |
| Visual evidence slices | n8n declared dependency paths and Proxmox Infrastructure lens | Same-run resolution limits, unresolved references, retained stale claims, server aggregation and bounds. |
| Dashboard/chart enrichment | Useful provider-aware summaries that open exact maps/worklists | Population/denominator/window/provenance; no implied execution/restore monitoring. |
| Advanced correlation/monitoring | Cross-Source paths, execution stats, broader backup evidence | Separate value case, evidence model, API/retention/permissions, and ADRs. |

Inventory does not need to wait for every graph enhancement, and the shared map can improve existing Docker/OpenShift/product data before the new importers ship. Keep these as coordinated slices rather than one large rewrite.

Grilling completion should produce explicit decisions for: publication vs health, include-unpublished/retirement, Proxmox override identities, unknown/offline evidence, visibility completeness, single-Source configuration scope, exact tag intent, pending-suggestion refresh, importer categories/maturity, multi-hop graph semantics, target registry reuse, and provider-specific coverage denominators. Reconcile contradictory clauses in the source research before generating tasks.

## 10. Acceptance scenarios for the future specs

1. A published n8n workflow shows Published and observation age; it never implies successful executions. Unpublishing has the agreed visible lifecycle/health consequence.
2. Workflow A → B → A is inspectable without unbounded traversal or duplicate product counts. An expression target appears as unresolved evidence, not “no dependency”.
3. A Proxmox VM moves between nodes without changing its Component, Instance, or product links. Deletion/recreation with reused VMID follows the explicitly chosen identity rule.
4. Distinct guests remain separate Components grouped under the ratified model. If an explicit logical-workload exception is approved, they retain distinct Instance IDs and environment/state evidence; matching a Docker external-ID string does not accidentally merge providers.
5. Reduced permission, failed pagination, offline-node identity failure, and non-quorate data never masquerade as complete empty inventory. Maps retain honest stale/partial states.
6. An explicit Componode tag creates a staged suggestion with inspectable evidence; a native grouping label remains heuristic. Dismissal remains terminal after subsequent imports.
7. Graph → List, lens switching, recenter, browser Back, and copied links preserve scope and selection. Group members and hidden errors remain discoverable by keyboard.
8. Shared infrastructure shows factual support counts and provenance. It never colors all dependents as failed or feeds observed edges into product health.
9. New target kinds work through existing generic routes/forms and authorized role flows. No raw provider payload is fetched by the frontend for charting or counting.
10. Network and DB traces demonstrate bounded initial reads, no inactive-tab loading, and no per-node fan-out. Dataset sizes and budgets are agreed before claiming performance gains.

## 11. Validation boundary

Only research documentation is changed. Existing provider research remains intact so its authors' observations and unresolved questions stay auditable. Updated main-plan references identify this refresh as the current handoff.

Validation on 2027-01-02: local Markdown link targets and whitespace were checked. Both pnpm documentation commands (`docs:oracle:check`, `docs:sidebar:check`) could not launch because this fresh worktree has no installed dependencies and `tsx` is missing. The unchanged sidebar checker passed when run directly with Node. The docs oracle remains unverified; no generated-doc regeneration applies to these research-only changes. Application tests would not establish that this proposal is implemented; runtime, visual, accessibility, and performance verification belongs in the later test-first specification workloads.
