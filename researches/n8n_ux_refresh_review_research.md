# n8n and imported-tag UX review

> **Research tracking**
> - **Status:** `awaiting-grilling`
> - **Grilling:** `pending`
> - **Decisions:** none
> - **Implementation:** none
> - **Refreshed by:** none
> - **Superseded by:** none
> - **Next action:** `grill`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** UX and contract review input for the proposed n8n importer; settle its contradictions with the parent proposal before specification.

**Purpose:** Review the proposed n8n importer and shared imported-tag signals against the refreshed Componode code, with emphasis on truthful health, visual dependencies, setup, and efficient reads.

**Scope:** Documentation-only assessment. Informative, not ratified. Reviewed against `main` commit `5c6610d40eb31b50c4fa2ffadc8150b32ac6d207` on 2027-01-02. No implementation, live n8n access, workflow execution, or secret access was performed.

Inputs: [n8n research](./n8n-importer_research.md), [shared tags research](./importer-tags-product-suggestions_research.md), [UX evolution](./ux_frontend_evolution_research.md), [vocabulary](../CONTEXT.md), and the current source/ADRs linked below. The n8n research records a prior live-instance experiment on 3.7.9. That is the earlier researcher's evidence, not a test repeated in this review.

## 1. Recommendation

n8n adds a valuable **Automation and integration** importer category: it discovers software workflows that repository and runtime inventory may miss. Keep `JOB` as the proposed Component category and `n8n:workflow` as the resource type; importer navigation category and Component taxonomy are separate decisions. Describe the initial capability as **workflow inventory and declared calls**, not workflow monitoring or verified business-process health.

The proposal is strong on published-versus-draft evidence, minimization, same-run edge resolution, target reuse, and regression fixtures. It is not yet ready to translate mechanically into a spec: publication/lifecycle semantics, incomplete inventories, cross-source expectations, and imported-tag confidence need grilling first.

The importer does not exist in the current registry. Research merged to main is not a shipped integration. The existing [registry](../packages/core/src/importer-registry.ts) still has the original eleven importers, and [provider constants](../packages/core/src/constants/component-providers.ts) do not yet establish N8N as a supported provider.

## 2. Highest-priority findings

| Priority | Finding | Why it matters | Required decision / correction |
| --- | --- | --- | --- |
| P0 | Published workflows map to RUNNING; drafts are excluded by default and unpublishing retires a previously seen Component | A product can lose a stopped dependency from the active health population instead of showing a problem. Publication proves deployment intent, not execution success. | Explicitly ratify publication→operational-state mapping and the retirement consequence. Label publication as publication in provider detail and health explanations. Test the transition, not only steady-state defaults. |
| P0 | Restricted visibility can look like complete successful enumeration | A key that returns fewer visible workflows may cause valid memberships to retire, even if every page returned 200. A credential test proves access, not completeness. | Define an authoritative inventory scope. Require documented principal scope and acknowledge that API key scopes and user/project visibility are different. Show coverage unknown where it cannot be proven. |
| P0 | Data tables, filters, and source binding influence authoritative absence | Optional component-producing sections cannot degrade to an empty successful collection without retirement consequences. Multiple configurations targeting one instance also need a clear ownership policy. | Keep fail-run-on-enabled-section-failure as the safe starting proposal; ratify it against existing reconciliation. Document source identity and configuration overlap before allowing partitioned onboarding. |
| P1 | Literal/expression and filtered-target edges produce incomplete graph knowledge | A map with zero resolved dependencies could be mistaken for “independent workflow.” | Display declared, resolved, unresolved/dynamic, and excluded-target counts separately. Use “No resolved declared calls” instead of “No dependencies” when extraction is incomplete. |
| P1 | Source identity falls back to URL; `sourceKey` is optional | DNS/target changes can create a new Source and duplicate catalog identities; reusing an operator key can conflate distinct instances. | Make identity a deliberate advanced setup step. Explain permanence, uniqueness, URL fallback, and changed-identity consequences. Do not include `publicUrl` in identity. |
| P1 | n8n-to-Proxmox/other importer paths cannot be inferred from hostnames | The desired end-to-end troubleshooting map spans more than one importer, but current declared relationships resolve only within the same run. | Keep cross-source evidence as a later matching/suggestion or human-curated capability. Do not promise automatic workflow→VM paths in the importer release. |
| P1 | Imported tag proposal equates native grouping keys with explicit product intent | Kubernetes `part-of` names a broader application; it does not establish the value as a Componode product slug. A score of 1.0 can overstate certainty. | Reserve explicit intent for Componode-prefixed tags or an explicitly configured mapping. Treat native grouping labels as heuristics with their original key disclosed. |

Health evidence: [ADR-112](./adrs/ADR-112-product-health-rollup.md) and [health service](../packages/backend/src/services/product-health-service.ts). Inventory evidence: [ADR-119](./adrs/ADR-119-importer-source-identity-and-lifecycle.md), [Source service](../packages/backend/src/services/importer-source-service.ts), and [importer contract](../packages/core/src/contracts/discovered-asset.ts). Native grouping semantics: [Kubernetes recommended labels](https://kubernetes.io/docs/concepts/overview/working-with-objects/common-labels/).

## 3. Health and lifecycle truth

The current health computation considers direct product→Component dependencies and group-expanded dependencies. It does not transitively follow component→component calls, platform consumption, or product composition. Thus discovering workflow A → workflow B does **not** automatically make B's state part of a Product depending only on A. The visual Impact lens can explain potential exposure, but must not imply the existing health badge already performs that traversal.

Three separate labels are needed:

1. **Publication:** published, unpublished, archived; derived from supported n8n fields.
2. **Catalog lifecycle:** active or retired, with reason where known (filter/scope changes are not deletion).
3. **Operational evidence:** the mapped current Instance status and its basis; execution success is unavailable in the first proposed phase.

The proposal's instance/account and data-table RUNNING values also need careful copy: a successful inventory read is not datastore or workflow execution monitoring. Avoid generic “All automations healthy” dashboard cards. A first-release n8n card can truthfully show imported workflows, published count, last successful import, unresolved references, and capability coverage.

Excluding drafts avoids one kind of noisy group STOPPED state, but it changes the denominator rather than establishing health. Grilling should compare keeping drafts with explicit non-operational evidence versus the proposed exclusion policy; any health-neutral treatment for a new category is a contract change, not a frontend suppression.

Required fixture: Product depends on a published workflow; a later successful import observes it unpublished, excluded by default. Inspect both product health and the map. Neither surface should misleadingly celebrate an apparent recovery without disclosing that the dependency left the active population.

## 4. Visual mapping requirements for n8n

Use the shared dependency-map workstream rather than introduce an n8n-specific canvas. Suggested presentation:

| Surface | n8n-specific requirement |
| --- | --- |
| Workflow node | Name, workflow icon/type, Published/Unpublished text, environment, observation age; no green “execution healthy” claim. |
| Declared call edge | Caller→callee direction, `DEPENDS_ON`, importer provenance, published-version basis, Source/run link. |
| Data-table edge | Workflow→data table only when table collection and declared edges are enabled and target resolves. |
| Inspector | Published version identifier, draft divergence when reliably available, trigger summary, unresolved reference count, sanitized integration types, and safe Open in n8n link. |
| Cycle | A→B→A remains navigable without infinite expansion. Product COMPOSES DAG restrictions must not incorrectly reject component call cycles. |
| Impact | Reverse declared paths to dependent Components and curated products; count distinct products and disclose the traversal boundary. |
| Infrastructure | No invented host from `externalHosts`; a hostname is evidence text, not observed placement. Real n8n↔Proxmox hosting needs a separately established relation. |
| Suggestions | Candidate product links remain visually distinct from real dependencies; Accept/Dismiss/Why are human decisions. |

Show incomplete knowledge in the graph itself, not only a run-log footnote. For example: “3 resolved calls · 2 dynamic references not resolved.” Explain that imported graph edges represent configured calls, not measured runtime traffic or guaranteed execution. Error-handler links remain separate evidence unless their dependency semantics are ratified.

A workflow's internal nodes are not separate catalog Components in this proposal. Keep node-type and integration summaries in the inspector; do not recreate the n8n editor or display stored parameter payloads. Library/BOM entries remain inventory until actual catalog edges exist.

## 5. Setup, identity, and scope UX

Recommended sequence: choose **n8n — Automation and integration** → select public typed URL or an admin-managed target → select credential → verify access → select environment and inventory scope → review Source identity and retirement consequences → save/run → inspect materialized inventory.

The current generic [Hub target ADR](./adrs/ADR-139-hub-target-registry-generalisation.md) is the correct reuse point. A new N8N target kind should not create `/n8n-targets` or a separate settings family. The initial form should explain which fields are execution address, public navigation URL, and durable Source identity. These serve different purposes.

Public n8n documentation currently confirms the API uses `X-N8N-API-KEY`, is unavailable on the free trial, and supports key scopes on all plans from 2.14.0. Its navigation says **Instance settings → n8n API**; update the proposal's simpler “Settings” copy when writing the actual guide. [n8n authentication](https://docs.n8n.io/connect/n8n-api/authentication.md)

A successful `workflow:list` credential test should say “Can read workflow inventory,” not “Full coverage verified” or “n8n healthy.” Enabling data tables/community-package inventory needs a scope check specific to that capability, with clear remediation and no secret echo. Surface unavailable capability versus not enabled versus no records separately.

The source service stores and changes a single `boundConfigId`; it is not a multiple-partition aggregator. Do not encourage separate n8n configurations for dev/prod tags against the same canonical Source without defining how runs reconcile and bind. The proposed single environment per configuration is therefore not a simple substitute for mixed-environment tagging. An operator's Source key should not be offered as an undocumented trick to split one instance.

Scope review must explicitly describe exclusion precedence, archived/unpublished behavior, tag-filter changes, and credential visibility changes. The user should understand which existing records can retire on the next completed run. Preserve provenance/history and explain restoration when an item returns.

Keep “Open in n8n” separate from “Test connection.” Never probe workflow webhook addresses to test availability: those calls can execute work. The proposal already recognizes this boundary; the future monitoring setup and map inspector must preserve it.

## 6. Efficiency and API reuse

n8n's external API pagination is independent from Componode UI pagination. n8n documents cursor pagination with default 100 and maximum 250 items. The importer still needs bounded response bytes, page count, total item/request budget, cancellation, and repeated-cursor detection; an empty page must not cause arbitrary early termination if a continuation cursor is present. [n8n pagination](https://docs.n8n.io/connect/n8n-api/pagination.md)

The initial research says one paginated call is sufficient; clarify that as **one collection endpoint**, not one HTTP request. Large workflows embed draft and published structures, so modest page size does not guarantee modest bytes. Process page-by-page into sanitized records; do not retain all raw workflow JSON solely to render inventory or resolve edges. Use the current core's same-run relationship resolution rather than creating a frontend join.

The proposal says parsing published references “cannot partially fail.” That is too strong: unsupported node schemas, expressions, missing target records, and missing published payloads can all leave extraction incomplete. Define unsupported versus failed versus authoritative empty extraction. Sending `relationships: []` when extraction was unsupported can retire prior edges; absence preserves prior declarations under the existing contract. Ratify the precise behavior instead of equating parser completion with authoritative dependency completeness.

Reuse existing Component, Source, run, credential, and `/hub-targets` operations. New N8N provider/target enum values still require contract/docs checks even without new endpoints. Return workflow summary fields in existing detail/list projections; do not fetch the raw n8n object in the browser. Cross-catalog graph traversal and aggregate dashboard needs belong in shared API enhancements, not per-importer endpoints.

## 7. Imported topics and product suggestions

The current [signal service](../packages/backend/src/services/suggestion-signals.ts) reads curated tags and `details.topics`, then tokenizes punctuation. The proposed normalization and parsing address real noise. Retain the core principle: imported hints can stage a candidate, but cannot create product ownership, product hierarchy, or confirmed dependencies automatically. [ADR-113](./adrs/ADR-113-staged-edge-suggestions.md)

Adjust the shared proposal before specification:

- **Explicit vs heuristic:** `componode.product:<slug>` or `componode-product-<slug>` can express explicit intent. Native `part-of`, `app`, and `team` labels are context, not proof of product identity. Show the original key/value and mapping rule in Why.
- **Score is not probability:** a 1.0 score means a rule matched; it does not mean 100% certainty. Prefer “Explicit product tag” over a confidence percentage.
- **Normalization collisions:** lowercasing, stripping characters, truncating, and hyphen replacement can collapse distinct original values. Define how exact slug matching handles these collisions; never silently turn an arbitrary malformed tag into another existing product's exact identity.
- **Imported vs curated:** name the detail section “Imported topics” or “Source labels.” Explain that the current Tags filter covers curated component tags. If imported-topic filtering is deferred, avoid displaying identical tag chips that suggest otherwise.
- **Stale pending candidates:** current ADR-113 explicitly leaves PENDING rows untouched when their signal stops matching. Changing signal rules does not invalidate those old explanations automatically. Decide a visible stale-evidence marker or a ratified reevaluation behavior; do not quietly show the old reason as current fact.
- **Privacy:** dropping strings containing `@` is a heuristic, not a general sensitive-data guarantee. Maintain an allowlist for label-map keys and bounded sanitized text. The proposal should not promise that arbitrary free-form tags contain no personal data.
- **Source provenance:** canonical `details.topics` can be overwritten by another reporting Source. If Why claims a particular Source supplied the evidence, preserve/read Source membership evidence explicitly rather than guessing from the latest canonical details.

The phrase “no change to importer contract” is true only at the TypeScript field-shape level: standardizing the semantic contents of `details.topics` is still a cross-importer convention requiring documentation, tests, and ADR-113's signal amendment. It should not be smuggled into an n8n-only implementation.

## 8. Grilling and delivery gates

Resolve these before the n8n spec:

1. Publication/status/retirement truth and the exact dashboard wording.
2. Authoritative inventory scope, restricted keys, failed sections, and same-instance configurations.
3. Source-key uniqueness and endpoint-change handling.
4. Parser unsupported/partial/empty semantics and preservation of prior edges.
5. First-release scope: the document places data tables in phase 1 in §4.1 but phase 2 in §13; community packages are described as phase 2 but omitted from the proposed first-release config/run outline. Reconcile each capability, credential scope, BOM owner, and payload budget.
6. Minimum-version proof. The document reports runtime verification only on 3.7.9 and explicitly leaves 2.14.x verification open. A missing-field check does not prove a server version, especially on an empty instance. Treat 2.14 as a candidate supported floor until its release gate passes.
7. Explicit versus heuristic tag intent and stale PENDING evidence.
8. The visual map's traversal of importer-declared calls and cross-source evidence boundaries.

`110-n8n-importer` is stale numbering: specs 110–113 are already present at this main revision. Allocate through the current workflow. ADR numbers in research are also provisional reservations at most; use the next available number when ratifying.

The n8n research's blanket “no ADR conflicts found” should be narrowed: its same-run component edges and generic target approach align with current boundaries, but changing product-health interpretation, source partitioning, optional-section authority, or exact suggestion semantics requires explicit decisions. Do not let an ungrilled proposal serve as authority over an ADR.

## 9. Verification limits

This review verified current repository contracts and public n8n authentication/pagination documentation. Attempts to load the pinned 2.14 workflow handler and rate-limit page through the web tool failed; their detailed claims were not independently verified here. Security-release claims in the original research were not re-audited. No live instance, performance benchmark, rendered map, or end-to-end importer workload was run.

Future acceptance fixtures should include unpublished-after-published, hidden-by-permission, failed page two, repeated cursor, oversized workflow, missing published graph, expression target, filtered-out target, A→B→A, changed Source URL/key, same-Source competing configurations, colliding tag normalization, and stale suggestion evidence. These are proposed tests, not results.
