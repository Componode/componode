# Importer Tags and Product Suggestions Research

**Purpose:** Give every importer one way to hand over tags, and teach the
suggestion engine a few tag formats so it proposes better
Component → Digital Product pairs.

**Scope:** Research only — no code or schema changes. **Status: not grilled, not
ratified.** Raised while designing the
[n8n importer](./n8n-importer_research.md); applies to all importers. Reviewed
2027-01-01.

## 1. Today

| Fact | Source |
| --- | --- |
| `DiscoveredAsset` has no `tags` field; `components.tags` is curated by people | `core/src/contracts/discovered-asset.ts` |
| The engine reads `components.tags` and `details.topics`, nothing else | `backend/src/services/suggestion-signals.ts` |
| Only the GitHub importer writes `details.topics` | `importer-github/src/importer.ts` |
| Docker and OpenShift write `details.labels` (a map); Alibaba Cloud writes `details.tags` (`{key,value}` pairs). **The engine ignores all three** | importer sources |
| Tags are split on every non-alphanumeric character | `tokenize` in `suggestion-signals.ts` |
| A Componode tag matches `[a-z0-9][a-z0-9.:_-]*`, at most 32 characters, 20 per entity | `core/src/schemas/metadata.ts` |

The splitting creates noise: `env:prod` yields `env` and `prod`, so it can match
any product with "prod" in its name, and `product:checkout` also matches every
product with "product" in its name.

## 2. Proposal

### 2.1 One carrier: `details.topics`

Every importer writes `details.topics: string[]`, the key GitHub already uses
and the engine already reads. No change to the importer contract, no migration,
and third-party importers only have to fill one list.

Each entry is either a **word** (`finance`) or a **pair** (`key:value`), the
same shape a person can type as a Componode tag.

A helper in `packages/core` does the conversion, so importers do not each invent
one:

```ts
// lower-case, trim, spaces to "-", "=" to ":", drop other characters,
// de-duplicate, at most 50 entries of 100 characters
toTopics(values: string[] | Record<string, string>): string[]
```

| Source | Native form | `details.topics` |
| --- | --- | --- |
| GitHub | topic `payments` | `payments` (unchanged) |
| n8n | tag `Finance Ops` | `finance-ops` |
| n8n | tag `product:checkout` | `product:checkout` |
| Docker, OpenShift | label `com.docker.compose.project=shop` | `com.docker.compose.project:shop` |
| Alibaba Cloud | tag `{key:"product", value:"checkout"}` | `product:checkout` |

Label maps can carry sensitive or noisy values, so label-based importers pass
only an allowlist of keys: `componode.product`, `product`, `app`,
`app.kubernetes.io/name`, `app.kubernetes.io/part-of`,
`com.docker.compose.project`. Existing `details.labels` and `details.tags` stay
as they are.

### 2.2 Rules in the engine

Parsing lives in one place, `suggestion-signals.ts`, and applies to component
tags, `details.topics` and product tags alike.

| Rule | Format | Effect |
| --- | --- | --- |
| 1. Explicit product | `product:<slug>`, `componode.product:<slug>`, `componode-product-<slug>` | Exact product-slug match, score 1.0, reason `PRODUCT_TAG_MATCH`. No partial matching |
| 2. Context, not identity | key is `env`, `environment`, `stage`, `tier`, `version`, `managed-by` | Ignored |
| 3. Other pair | `team:payments`, `app:checkout` | Only the value is matched |
| 4. Word | `finance`, `order-service` | As today |

`componode-product-<slug>` exists for sources whose tags cannot contain `:`
(GitHub topics, as far as we know — verify).

An explicit tag naming a slug that does not exist produces nothing.

### 2.3 What does not change

- Suggestions stay **staged**. A person accepts or dismisses them; nothing is
  wired automatically (ADR-113), however explicit the tag.
- `ACCEPTED`, `DISMISSED` and `SUPERSEDED` pairs stay terminal. A tag added
  after a dismissal does not bring the pair back.
- A `PENDING` pair is re-scored by the existing upsert.
- Imported topics do not become component tags, so they do not appear in the
  component list's tag filter.

## 3. Implementation surface

| Area | Change |
| --- | --- |
| `packages/core` | `toTopics` helper; `PRODUCT_TAG_MATCH` in `EDGE_SUGGESTION_REASON` and its label |
| `packages/backend` | Rules in `suggestion-signals.ts`; migration widening the `edge_suggestions.reason` CHECK |
| Importers | Docker, OpenShift, Alibaba Cloud and n8n write `details.topics` |
| Frontend | Show topics on component detail for every provider (today only the GitHub panel does) |
| ADRs | Amendment to ADR-113: a fourth signal and the tag formats |
| Docs | "Tagging for suggestions" section in `docs/using-the-catalog.md`; each importer guide |
| Tests | One unit case per rule, including the noise cases in §1; Playwright: tagged import → suggestion → accept |

The engine change helps curated tags and GitHub topics immediately, so it can
ship before any other importer adopts the helper.

## 4. Open decisions

| # | Question | Recommendation | Against |
| --- | --- | --- | --- |
| T1 | `details.topics`, or a typed `tags` field on `DiscoveredAsset`? | `details.topics` | Untyped; a typo silently does nothing |
| T2 | New reason `PRODUCT_TAG_MATCH`, or reuse `TOPIC_TAG_MATCH`? | New: reviewers see why it scored 1.0 | Needs a migration |
| T3 | Fixed key lists, or configurable by an admin? | Fixed at first | Organisations have their own conventions |
| T4 | Should imported topics also be filterable? | Not here | Users may expect tags to filter |
| T5 | Applying rules 2 and 3 changes which suggestions appear. Acceptable? | Yes | Some current `PENDING` rows lose their basis and stay until decided |
