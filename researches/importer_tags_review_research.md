# Review of imported tags and Product suggestions

> **Research tracking**
> - **Status:** `awaiting-spec`
> - **Grilling:** `complete`
> - **Decisions:** [ADR-145](./adrs/ADR-145-imported-tags-for-product-suggestions.md)
> - **Implementation:** none
> - **Refreshed by:** none
> - **Superseded by:** none
> - **Next action:** `create-spec`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** Grilled 2027-01-02 with the shared tag proposal; ADR-145 deletes unmatched pending rows instead of flagging them "Evidence changed".

**Purpose** — Assess the [shared tags proposal](./importer-tags-product-suggestions_research.md) against Componode `5c6610d4` and prepare decisions for grilling. The review covers Product suggestion signals, imported metadata, and how both appear in the catalog and visual map.

**Scope** — Research only. Recommendations are provisional. Evidence comes from repository source and published provider documentation.

## Findings and recommendations

| Finding | Recommended decision |
| --- | --- |
| The current scorer tokenizes punctuation in curated tags and `details.topics`. A structured value like `product:checkout` can contribute `product` to fuzzy matching. | Parse structured intent before tokenization. Use an exact lookup for valid explicit Product references. Ignore unrelated pairs as tag evidence while preserving independent name and namespace signals. Document when a candidate appeared for an independent reason. [Scorer](../packages/backend/src/services/suggestion-signals.ts) |
| The proposal aliases Kubernetes `app.kubernetes.io/part-of` to `product` before an exact slug match. The source label describes a higher-level application. | Preserve native grouping labels, Compose projects and Proxmox pools as heuristic evidence. Reserve exact matching for Componode-specific syntax or an explicitly configured mapping. Grill whether a generic `product:` label conveys explicit intent in any supported context. [Kubernetes labels](https://kubernetes.io/docs/concepts/overview/working-with-objects/common-labels/) |
| Normalization can collapse values into the same slug. The proposed tag forms also have different length limits. The GitHub topic limit of 50 characters leaves 32 for the slug after `componode-product-`, while the Product API permits slugs up to 100 characters. | Validate explicit references against the Product slug as authored. Reject malformed values without destructive normalization or truncation. Document provider-specific limits and decide how unsupported long references surface. Keep curated tag limits independent of imported evidence limits. [Product schema](../packages/core/src/schemas/product.ts), [tag schema](../packages/core/src/schemas/metadata.ts), [GitHub topic rules](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics) |
| `details.topics` is compatible with today's reader, but the Component payload distinguishes canonical details from Source membership details. A flattened topic can lose the original key and reporting Source. | Keep GitHub compatibility during rollout. For explanations, retain a bounded allowlisted Source-scoped record with native key/value, match kind and observation time where available. Specify how multiple reporting Sources, retirement and failed refresh affect eligibility. Load evidence in batches. [Asset contract](../packages/core/src/contracts/discovered-asset.ts), [Source lifecycle](./adrs/ADR-119-importer-source-identity-and-lifecycle.md) |
| The engine updates matching `PENDING` pairs, while ADR-113 leaves prior pending rows untouched when a match disappears. Changing tokenization can leave an obsolete reason in the queue. | Reevaluate pending evidence under an agreed policy when relevant signals change. Start with a visible “Evidence changed” state and require review before accepting a stale match. Ratify state and write semantics before implementation. Preserve terminal decisions and group-coverage suppression. [ADR-113](./adrs/ADR-113-staged-edge-suggestions.md), [suggestion service](../packages/backend/src/services/edge-suggestion-service.ts) |
| The service prepares tokens once and scores a Product × Component matrix within its selected scope. Extra label signals can increase queue size even when parsing is cheap. | Resolve explicit references through a slug lookup, deduplicate per pair, and measure fuzzy staging volume and full-rescan cost. Define whether conflicting explicit references stage multiple candidates. Keep scoped passes and server pagination. [Suggestion service](../packages/backend/src/services/edge-suggestion-service.ts) |

## UX and API guidance

- Show **Tags** for curated metadata and **Imported topics** or **Source labels** for provider evidence. Explain the scope of the existing Tags filter. Add a separate, server-side imported-topic filter only if users need to find Components by source evidence.
- In the Suggestions queue, show the match rule and an expandable **Why suggested?** panel with safe evidence, reporting Source, and freshness. A score ranks candidates. For an exact reference, label the rule “Explicit Product tag.” Prefer this concrete reason to a confidence percentage. Reuse the existing accept and dismiss operations and enhance the current paginated read only where explanation and entity filters are missing. [Queue](../packages/frontend/src/ux/components/catalog/suggestion-queue.tsx), [OpenAPI](../docs/openapi.yaml)
- Keep optional map previews visually distinct and labelled “Suggested.” Count the relationship in coverage, health inputs, and potential Impact only once it exists as a declared edge and qualifies under each view's rules. Preserve role-aware review actions. [ADR-113](./adrs/ADR-113-staged-edge-suggestions.md), [refreshed UX plan](./ux_importer_refresh_research.md)
- Allowlist provider fields and cap values and evidence counts. Treat `@` exclusion as one heuristic. Apply the exposure policy before placing imported values in UI, API responses, logs or audit data. [ADR-090](./adrs/ADR-090-no-secrets-in-logs.md)

## Grilling and delivery

1. Agree the explicit grammar, native heuristics, precedence when explicit references disagree or fail, and exact versus fuzzy rollout. Include GitHub, n8n, Proxmox, and OpenShift examples.
2. Choose the canonical evidence carrier and provenance policy. Define absent, empty and stale evidence for a Source, including reimports and changes in visibility.
3. Decide how pending candidates react to tag removal, Product slug changes and rescans. Specify authorization and what an editor sees when evidence changes before acceptance.
4. Amend ADR-113 if introducing a fourth reason or new lifecycle behavior. Stage parser changes and importer adoption together or in an order that avoids feeding structured strings to the old tokenizer. Update the reason enum, database constraint and API docs when applicable.
5. Verify malformed, overlength and conflicting tags, duplicate provider aliases, multiple Sources, stale pending evidence, and terminal decisions. Test that a candidate remains excluded from map traversal until accepted, and measure generated queue size and rescan time on representative data.

Three details affect the contract. First, the current Product update path skips rescoring for slug-only changes. An exact-reference rule needs to reevaluate evidence for the old and new slug, including when a slug is reused. Second, the service updates pending rows only when the reason or score changes, so two equally scored signals can replace one another without changing the stored row. Track evidence freshness separately from score. Third, acceptance currently checks whether the row is pending. If stale evidence should prevent acceptance, enforce that rule on the server and provide a separate manual linking path. [Product update service](../packages/backend/src/services/product-service.ts), [suggestion service](../packages/backend/src/services/edge-suggestion-service.ts)
