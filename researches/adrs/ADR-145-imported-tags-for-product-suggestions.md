# ADR-145 — Imported tags for product suggestions

> **Status:** Ratified (2027-01-02)
> **Research:** `researches/importer-tags-product-suggestions_research.md`,
> `researches/importer_tags_review_research.md` (grilled 2027-01-02)
> **Amends:** ADR-056, ADR-113, ADR-120

## Context

The suggestion engine reads `components.tags` and `details.topics`, which only
the GitHub importer writes. It splits tags on punctuation, so `env:prod` can
match any product with "prod" in its name. `details` is last-writer-wins, so two
Sources reporting different tags for one Component would overwrite each other.
Pending suggestions that no longer match stay in the queue with an outdated
reason.

## Decision

1. **Carrier.** Importers write `topics: string[]` into the Component's
   `sourceDetails`. Each entry is a word (`finance`) or a pair (`key:value`). A
   shared helper in `packages/core` converts provider tags and labels, applies
   the key list, lower-cases, de-duplicates and caps them. Matching combines the
   topics of all effective-active Source memberships. `details.topics` is still
   read as a fallback. Imported topics never become curated Tags.
2. **Explicit product tag.** Only `componode.product:<slug>` and
   `componode-product-<slug>` name a product explicitly. They need an exact,
   existing slug, score 1.0 and use the new reason `PRODUCT_TAG_MATCH`. A
   malformed or unknown slug matches nothing and is not retried as a fuzzy
   match. Values are never shortened or repaired to fit. Tags naming several
   products create one suggestion each.
3. **Identity pairs.** For the keys `app`, `project`, `service`, `workload`,
   `team` and `product`, only the value is matched, as an ordinary topic.
   `app.kubernetes.io/part-of`, the Compose project and similar native grouping
   labels map to these keys as hints, never as explicit product tags. The key
   list is fixed in core.
4. **Everything else.** Any other pair is ignored. Plain words match as today.
   Owner and contact keys, and values containing `@`, are dropped in the importer.
5. **Same rules for every input.** The grammar applies to curated Tags, imported
   topics and product tags.
6. **Unmatched pending rows are deleted.** A generation pass removes `PENDING`
   rows within its own scope that no longer match. They may return if evidence
   returns. `ACCEPTED`, `DISMISSED` and `SUPERSEDED` rows stay terminal.
7. **Triggers.** A product slug change re-runs matching for that product, since
   an explicit tag may now resolve or stop resolving.
8. **Display.** The queue shows the match rule and the tag and Source behind it.
   Component detail lists imported topics separately from Tags. The Tags filter
   does not search imported topics.

Suggestions remain staged and human-decided, however explicit the tag.

## Consequences

- One migration widens the `edge_suggestions.reason` CHECK; the reason enum,
  OpenAPI and docs change with it.
- Some existing pending suggestions disappear after the first rescan.
- Matching rules ship before or with the importers that emit pairs, so the old
  tokenizer never sees them.
- GitHub topics allow 50 characters, leaving 32 for the slug; curated Tags allow
  32, leaving 14. The guides must state both limits.

## Amendments to earlier ADRs

- **ADR-056** — `sourceDetails.topics` is a documented convention.
- **ADR-113** — a fourth signal, the tag grammar, deletion of unmatched pending
  rows, and the slug trigger.
- **ADR-120** — `sourceDetails.topics` is read by the suggestion engine.

## Rationale

With unmatched rows deleted, a last-writer-wins carrier would make suggestions
appear and vanish on alternate imports. Storing topics per Source prevents that
and shows where a tag came from.

## Alternatives considered

- **`details.topics` as the only carrier** — rejected: last writer wins.
- **A typed `tags` field on `DiscoveredAsset`** — rejected: needs new storage
  for no extra behaviour.
- **Plain `product:<slug>` or `part-of` as explicit** — rejected: their authors
  may not have meant a Componode product.
- **Flag unmatched rows "Evidence changed"** — rejected: adds a state and a
  server check to keep rows nobody can trust.
- **Admin-configurable keys** — not now.
