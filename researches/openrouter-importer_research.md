# OpenRouter Importer Research

> **Research tracking**
> - **Status:** `awaiting-grilling`
> - **Grilling:** `pending`
> - **Decisions:** none
> - **Implementation:** none
> - **Refreshed by:** none
> - **Superseded by:** none
> - **Next action:** `grill`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** Proposed OpenRouter importer design only; the importer is absent from the current registry and no ADR or spec exists.

**Purpose:** Assess the OpenRouter Management API as a source for a read-only
`openrouter` Componode importer, and propose its end-to-end design: catalog
mapping, identity, security, configuration, UX, documentation, testing and
delivery.

**Scope:** Research only — no code or schema changes. **Status: not grilled, not
ratified.** Every recommendation is a proposal; §14 lists the open decisions.
Reviewed 2027-01-02.

---

## 1. Executive view

OpenRouter is a worthwhile importer source for a reason no current importer
covers: it knows **which AI models and model providers an organisation's
software calls**. It is a gateway, so the inventory is factual rather than
declared.

The unit that matters is the **API key**. A team normally creates one key per
application or environment, and OpenRouter attaches a name, tags, a spending
limit, an expiry and usage to it. Imported as a component, a key becomes the
link between a Digital Product and the models it uses.

Recommended first release:

- one `ACCOUNT` component for the account, one `SECRET` component per API key
  (metadata only; the API never returns the secret again);
- one component per workspace group, so a Product can depend on a workspace;
- status from disabled, expiry and limit state;
- key tags as `details.topics`, and an `env` tag mapped to the environment;
- a strict allowlist: the same API family can return stored prompts, system
  prompts, member email addresses and observability secrets.

Second release: one component per **model actually used**, and `DEPENDS_ON`
edges from key to model. This is the highest-value part. It was verified on a few
free-model calls, not on production traffic.

No SDK and no Hub target are needed: one fixed public HTTPS host.

Spend and limit figures are **snapshots taken by a run**, not monitoring.

### 1.1 What is worth importing

| OpenRouter object | Value as asset management | Verdict |
| --- | --- | --- |
| API keys | Application identity, owner workspace, spend limit, expiry, last use | **Import, phase 1** |
| Workspaces | Organisational boundary (team, project, environment) | **Import, phase 1**, as groups |
| Account / organisation | Container and Source identity | **Import, phase 1** |
| Models used (analytics) | Which products depend on which model; model retirement dates | **Import, phase 2** |
| Guardrails and guardrail policies | Which keys are bound to ZDR, provider, model and budget rules | Details on keys, phase 2 |
| BYOK provider credentials | Which upstream AI accounts are plugged in | `SECRET` components, phase 2 |
| Observability destinations | Where prompts and traces leave to (data egress) | `OBSERVABILITY` components, phase 2 |
| Presets | Named, versioned model configurations | Later |
| Public model and provider catalogue | Enrichment: context, price, modalities, provider headquarters | Enrichment for used models only |
| Usage, cost, credits | FinOps context | Bounded details, not a feature |
| Organisation members | Ownership | **Never** (personal data) |
| Generations, generation content | Prompts and completions | **Never** |
| Inference, files, batches, media | Not inventory | Out of scope |

## 1a. Supported API surface

OpenRouter is a hosted service with no versioned releases, so there is no
minimum version.

| | |
| --- | --- |
| **Base** | `https://openrouter.ai/api/v1` |
| **Contract** | OpenAPI document at `/openapi.json`, `info.version` 1.0.0, 149 paths on the review date |
| **Account types** | Run-tested on a **personal free-tier account only**, with seeded test data |
| **Release gate** | Run against an organisation account with more than one workspace, real traffic and tagged keys before shipping phase 1 |

Some surfaces are plan-gated (capacity policies need Enterprise) or in private
beta (routing configurations). A run must not depend on them.

## 1b. Fit with Componode objectives

| Componode needs | OpenRouter supplies | Fit |
| --- | --- | --- |
| Component inventory | Keys and workspaces visible to the management key | Good |
| Operational status | Disabled, expiry, limit remaining. Not whether calls succeed | Partial |
| Environment per instance | Nothing native; `env` key tag or config | Operator input |
| Component dependencies | Key → model from usage; observed, not declared | Good; checked on free calls only |
| Product health (ADR-112) | Follows from key status (§4.2) | Useful: an exhausted key is a real outage cause |
| Product suggestions (ADR-113) | Key name, key tags, application attribution | Good if keys are named and tagged |
| Ownership (Team, Person) | Workspace name, `creator_user_id` (opaque) | Weak |
| Package inventory (BOM) | Nothing | None |

## 2. Method and evidence levels

| Tag | Meaning |
| --- | --- |
| **[I]** | Observed on a live account with a management key, 2027-01-02 |
| **[S]** | Read from `https://openrouter.ai/openapi.json` |
| **[D]** | Published OpenRouter documentation (§16) |
| **[R]** | This repository's source or ADRs |
| **[A]** | Assumption — **not verified** |

**Verification runs (2027-01-02).** Both on one personal free-tier account.

1. With a management key that **cannot write** (creates returned `403`): `GET`
   requests and `POST /analytics/query` on an account holding one workspace, one
   API key and nothing else.
2. With a read/write management key supplied by the owner, test data was added:
   a second workspace, eight API keys (tagged, disabled, zero-limit, expiring,
   duplicate names), one guardrail assigned to one key, and six successful
   free-model calls. The results were read back, mostly with the first key.

Still without data: BYOK credentials, observability destinations, presets,
guardrail policies, paid usage, an organisation account and a workspace-scoped
key. **Shapes for those come from the schema [S].**

No key material, identifiers or names from the account's own objects appear here.

## 3. OpenRouter API facts

### 3.1 Access

| Topic | Fact |
| --- | --- |
| Auth | `Authorization: Bearer <key>` [S][I] |
| Management key | Organisation- or workspace-scoped; Read only, Read/write or Custom per-resource access; expiry fixed at creation; cannot call completion endpoints [D] |
| Self-description | `GET /key` returns `is_management_key`, `expires_at`, `workspace_id`, `organization_id`, `creator_user_id` [I]. **It does not return the access level** [I] |
| Pagination | `offset` and `limit` (max 100) on most lists; `limit=1000` is a `400` [I]. `/keys` takes `offset` only, page size not stated [S] |
| Rate limit | 256 requests per minute per client IP, counted per endpoint, on `/keys`, `/keys/{hash}` and `/analytics/query`; `429` with `Retry-After` [S] |
| Errors | `{"error":{"code","message"}}`; bad key `401`; no permission `403`; unknown object `404` [I] |

### 3.2 Relevant read endpoints

| Endpoint | Result on the test account [I] | Use |
| --- | --- | --- |
| `GET /key` | 200 | Credential test |
| `GET /organization/settings` | `404` "only available for organization accounts" | Source identity |
| `GET /workspaces` | 200; one, then two after seeding | **Inventory** |
| `GET /keys?include_disabled=true&include_expired=true` | 200 | **Inventory** |
| `POST /analytics/query` | 200; rows appeared within about a minute of a call | Model usage |
| `GET /analytics/meta` | 200: 80 metrics, 21 dimensions | Metric names |
| `GET /activity` | 200, empty for same-day calls; last 30 completed UTC days [S] | Alternative usage source |
| `GET /guardrails`, `/guardrails/assignments/keys` | 200, one of each | Governance details |
| `GET /guardrails/policies/{budget,model-availability,moderation}` | `400` without `workspace_id`, then 200 | Governance details |
| `GET /workspaces/{ref}/budgets` | 200, empty | Budget details |
| `GET /byok` | 200, empty | BYOK components |
| `GET /observability/destinations` | 200, empty | Egress components |
| `GET /presets` | 200, empty | Later |
| `GET /credits` | 200 | Optional account detail |
| `GET /organization/members`, `/workspaces/{id}/members` | `404` / `403` on a personal account | **Not used** |
| `GET /models`, `/models/{author}/{slug}/endpoints`, `/providers` | 200 **without a key**: 490 models, 137 providers | Enrichment |

### 3.3 Object shapes

| Object | Fields | Evidence |
| --- | --- | --- |
| API key | `hash`, `name`, `label` (masked secret), `disabled`, `limit`, `limit_remaining`, `limit_reset`, `include_byok_in_limit`, `usage` and `byok_usage` (total, daily, weekly, monthly), `created_at`, `updated_at`, `expires_at`, `last_used_at`, `creator_user_id`, `workspace_id`, `external_user`, `tags` (`{key,value}`) | [I] |
| Guardrail assignment | `id`, `key_hash`, `guardrail_id`, `key_name`, `key_label` (masked secret), `assigned_by`, `created_at`, `managed_by`, `legacy_policy_types` | [I] |
| Workspace | `id`, `name`, `slug`, `description`, `default_*` model and sort, `default_guardrail_id`, logging and broadcast flags, `api_key_tag_policy` (single read only) | [I] |
| BYOK credential | `id`, `name`, `label`, `provider`, `disabled`, `is_fallback`, `is_exclusive`, `is_required`, `is_byok_only`, `declared_region`, `declared_zdr`, `allowed_models`, `allowed_api_key_hashes`, `allowed_user_ids`, `workspace_id` | [S] |
| Destination | `id`, `name`, `type`, `enabled`, `config`, `privacy_mode`, `sampling_rate`, `api_key_hashes`, `filter_rules`, `regions`, `workspace_id` | [S] |
| Preset | `id`, `slug`, `name`, `status`, `designated_version_id`, `creator_user_id`; versions carry `config` and **`system_prompt`** | [S] |
| Model | `id`, `canonical_slug`, `name`, `architecture`, `context_length`, `pricing`, `expiration_date`, `knowledge_cutoff` | [I] |
| Provider | `name`, `slug`, `headquarters`, `datacenters`, policy URLs | [I] |

Useful analytics dimensions [I]: `api_key_id`, `model`, `provider`, `app`,
`workspace`, `api_key_tag`. Their values are **labels, not identifiers**:

| Dimension | Value returned [I] |
| --- | --- |
| `api_key_id` | The key's **name** |
| `model` | The `canonical_slug`, without the `:free` variant (`variant` is its own dimension) |
| `workspace` | The workspace **name** |
| `app` | The caller's `X-Title` header |
| `api_key_tag` | `key:value` |

A filter `api_key_id eq <key hash>` is exact: it returned each key's own rows,
and none for an unused or unknown hash [I].

### 3.4 Behaviour and traps

| # | Observation | Consequence |
| --- | --- | --- |
| 1 | The key list held the one ordinary key and **not** the management key in use [I] | Management keys are probably not inventoried; say so in the guide |
| 2 | Expired and disabled keys are excluded unless asked for [S] | Always send both flags, or expiry looks like deletion |
| 3 | An organisation key lists only the **default workspace's** keys unless `workspace_id` is given [S]; BYOK and presets behave the same way | Iterate every workspace. Missing this silently retires nothing and imports a fraction |
| 4 | `GET /guardrails/policies/assignments/{members,api-keys}/…` **creates** the assignment on first read and needs write access [D] | Never call it. A `GET` here is not side-effect-free |
| 5 | A workspace carries `default_guardrail_id` while reading that guardrail returns `404` "not configured" [I] | Do not treat the reference as a guardrail |
| 6 | `creator_user_id` is null both for workspace-owned keys and when the management key may not view members [S] | Null does not mean "no owner" |
| 7 | `/activity` aggregates across workspaces unless `group_by=workspace` [S] | Prefer the analytics query |
| 8 | `/activity` history before workspaces existed is attributed to the default workspace [S] | Same |
| 9 | Of 490 public models, 29 ids start with `~` (moving aliases), 134 carry a `:` variant and 24 have an `expiration_date`; 383 differ from `canonical_slug` [I] | Define model identity carefully (§5) |
| 10 | `/files` and `/batches` return `403` to the test key [I] | Unclear whether every management key is refused; the importer calls neither |
| 11 | A write with a key lacking write access is `403` "Management key does not have permission for this request" [I] | A read-only key is enough for the reads in §3.2 |
| 12 | The default key list omitted the other workspace's keys, and the disabled and expired keys [I] | Confirms 2 and 3 |
| 13 | Two keys may share a name; grouping by `api_key_id` then returns two rows with identical labels [I] | Never join usage to keys by name |
| 14 | An expired key still has `disabled: false` [I] | Compare `expires_at` with the run time |
| 15 | `last_used_at` stayed null and `usage` 0 minutes after successful free calls [I] | Do not use either to mean "never used" |

## 4. Catalog mapping

### 4.1 Components

| OpenRouter object | Category | `resourceType` | Phase | Why |
| --- | --- | --- | --- | --- |
| Account / organisation | `ACCOUNT` | `openrouter:account` | 1 | Billing and administrative container |
| API key | `SECRET` | `openrouter:api-key` | 1 | A credential an application holds |
| Model used | `API` | `openrouter:model` | 2 | An external managed API the product depends on |
| BYOK credential | `SECRET` | `openrouter:byok-credential` | 2 | Upstream AI account link |
| Observability destination | `OBSERVABILITY` | `openrouter:destination` | 2 | Data egress |
| Preset | `LIBRARY` | `openrouter:preset` | later | Reusable model configuration |

Workspaces are **auto-groups**, not components: one group per workspace plus one
for the Source, so a Product can depend on a workspace (ADR-110).

Provider: a new `OPENROUTER` value (Platforms group).

Only **used** models are imported. Importing all 490 would bury the catalogue.

### 4.2 Instances and status

Each component gets one instance. Environment: the key's `env` tag when it maps
to a Componode environment (`prod` → `PRODUCTION` and so on), else the config
`environment`.

| Key condition, first match wins | Instance status |
| --- | --- |
| `disabled` | `STOPPED` |
| `expires_at` in the past | `ERROR` |
| `limit` set and `limit_remaining` ≤ 0 | `ERROR` |
| otherwise | `RUNNING` |

Account, model and destination instances are `RUNNING`, except a disabled
destination (`STOPPED`) and a model past `expiration_date` (`ERROR`).

Status is as of the run. A limit that resets daily can read `ERROR` until the
next run.

### 4.3 Details allowlist

| Asset | Keys |
| --- | --- |
| API key | `createdAt`, `expiresAt`, `lastUsedAt`, `limitUsd`, `limitRemainingUsd`, `limitReset`, `usageMonthlyUsd`, `workspaceId`, `topics`, `externalUser` (presence only), `guardrails` (names and rules), `capabilities` |
| Model | `canonicalSlug`, `contextLength`, `inputModalities`, `outputModalities`, `expirationDate`, `providers` (slugs and headquarters) |
| BYOK credential | `provider`, `isFallback`, `isExclusive`, `declaredRegion`, `declaredZdr` |
| Destination | `type`, `privacyMode`, `samplingRate`, `keyCount` |
| Account | `workspaceCount`, `keyCount`, `capabilities`; credits opt-in |

Never stored: `label` (part of the secret), `config` of destinations (holds
tokens), `system_prompt` and preset `config`, `creator_user_id`,
`allowed_user_ids`, `external_user` values, member names and emails, anything
from `/generation*`.

`topics` follows the
[tag research](./importer-tags-product-suggestions_research.md). OpenRouter tags
are already `{key,value}` pairs, so `product:checkout` works without the hyphen
form.

### 4.4 Relations

| Relation | From → to | Source | Phase |
| --- | --- | --- | --- |
| `DEPENDS_ON` | API key → model | One analytics query per key, filtered by hash, grouped by `model` [I] | 2 |
| `DEPENDS_ON` | API key → BYOK credential | `allowed_api_key_hashes` | 2, to decide |

Opt-in through `importDeclaredEdges` (ADR-133), targets within the same run.

One grouped query over all keys **cannot** be used: it labels rows by key name
(§3.4, 13). One query per key costs one request per key against a limit of 256 a
minute, so large accounts need pacing. `last_used_at` cannot be trusted to skip
idle keys (§3.4, 15).

To settle (Q4): usage is **observation**, and ADR-133 covers importer-declared
edges. An edge disappears when a model goes unused for the whole window, which a
monthly job can do. Use a 30-day window and never a shorter one.

Product links stay human: a person attaches the key to a Product. **The models do
not follow today.** Product health, packages and a component's dependents read
only a Product's direct and group-expanded components [R]; they do not walk
component → component edges. A Product therefore reaches a model only if someone
links the model too, or if the core learns to traverse key → model (Q11).

### 4.5 Provider taxonomy

Add only `OPENROUTER`. Direct AI providers (OpenAI, Anthropic and others) get a
value when they get an importer. No `MODEL` category in the first release (Q3).

## 5. Identity and reconciliation

**Source identity**, in order:

1. `scope.sourceKey` when set;
2. workspace-scoped management key: its `workspace_id`;
3. organisation: the `org_…` id from `GET /organization/settings` [S];
4. personal account: the default workspace's id [A stable; it can be deleted].

Identity never uses the management key, its hash or its creator.

| Asset | `externalId` |
| --- | --- |
| Account | `{identity}::account` |
| API key | `{identity}::key:{hash}` |
| Model | `{identity}::model:{canonical_slug}` |
| BYOK credential | `{identity}::byok:{id}` |
| Destination | `{identity}::destination:{id}` |

Model identity is the **`canonical_slug`**, which is what usage reports. A call
to a `~` alias was reported under the model it resolved to [I], so neither the
alias nor the requested id survives. Several catalogue ids can share one slug;
catalogue enrichment must pick deterministically (the id without `~` or `:`).

**Key rotation is the main reliability risk.** No rotate operation for API keys
was found: rotating means creating a new key and deleting the old one, which gives
a new `hash`, a new component and **lost Product links**. Proposal: a
`componode-component-id:<uuid>` key tag overrides the hash, as the Docker label
does. A personal account
accepted free-form tags with no definitions [I]; an organisation's tag policy may
restrict them [S].

**Completeness.** Report identity before the first yield. Any failed workspace or
key page fails the run; a partial list must never retire keys. A workspace-scoped
key sees one workspace, which is a Source of its own, not a partial account.
Validate every asset before yielding.

## 6. Data minimisation and security

| Risk | Control |
| --- | --- |
| Management key can create spending keys or delete them | Require Custom or Read only access. **The importer cannot detect the access level**, so the guide carries this |
| Accidental write | `GET` plus the one analytics `POST`, from an exact path allowlist; tests assert it |
| A `GET` that writes | Policy assignment paths are not on the allowlist (§3.4, 4) |
| Prompts and completions | Never call `/generation*` or preset versions |
| Personal data | Never call member endpoints; drop creator and user ids |
| Secrets in responses | Never persist `label`, destination `config` or BYOK `label` |
| Redirect leaks the key | Do not follow redirects |
| Logs | Endpoint and status only (ADR-090) |
| Resource exhaustion | Bound response size, pages, requests and timeouts; honour `Retry-After` |

Least-privilege setup for the guide [D]: a management key with **Custom** access,
Read only on API keys, workspaces, analytics, activity, guardrails, BYOK and
observability, and an expiry date.

The importer credential lives in `credentials`, encrypted and write-only
(ADR-107). It must be a management key; an ordinary key fails the test.

## 7. Connectivity

One fixed public host, `https://openrouter.ai`. **No `baseUrl` field, no Hub
target, no private network, no CA.** A configurable URL would let an
administrator's typo send a management key elsewhere. Regional hosts for
in-region routing, if they serve management routes, would be a fixed enum [A].
Import Agents work unchanged.

## 8. Proposed contract

### 8.1 Manifest

```ts
export const manifest = {
  name: "openrouter",
  label: "OpenRouter",
  description: "Import OpenRouter API keys, workspaces and models used.",
  version: "1.0.0",
  implPath: "@componode/importer-openrouter/importer",
  reportsSourceIdentity: true,
  autoGroups: "source" as const,
  declaredEdgesConfigKey: "importDeclaredEdges",
  configSchema: openrouterConfigSchema,
  secrets: [{ key: "managementKey", label: "OpenRouter management key", required: true }],
};
```

Workspace groups need an `openrouter` strategy in `source-group-service.ts` [R].
The derived class name `OpenrouterImporter` follows the registry rule [R].

### 8.2 Configuration

| Field | Type | Default | Effect |
| --- | --- | --- | --- |
| `sourceKey` | string | — | Pins Source identity |
| `environment` | environment enum | `PRODUCTION` | Used when a key has no `env` tag |
| `workspaces` | string[] (slugs) | `[]` | Limit to these workspaces; others are retired |
| `includeDisabled` | boolean | `true` | Import disabled keys |
| `includeExpired` | boolean | `true` | Import expired keys |
| `includeModels` | boolean | `false` | Import models used in the last 30 days (phase 2) |
| `includeByok`, `includeDestinations` | boolean | `false` | Phase 2 |
| `importDeclaredEdges` | boolean | `false` | Create key → model edges |

### 8.3 Credential test

`GET /key`, then `GET /workspaces?limit=1`.

| Result | Message |
| --- | --- |
| `is_management_key` true, both 200 | ok; warn when `expires_at` is within 14 days or absent |
| `is_management_key` false | This is an API key; a management key is required |
| 401 | Key rejected or expired |
| 403 on workspaces | Key lacks workspace read access |
| 429 / network | Cannot reach OpenRouter (category only) |

### 8.4 Run outline

```text
GET /key → verify management key → resolve identity → reportSourceIdentity
list workspaces (offset loop)
for each selected workspace: list keys (include_disabled, include_expired), offset until empty
optional: guardrails, BYOK, destinations (per workspace)
optional: per key, one analytics query (30 days, filter by hash, group by model); catalogue lookup
validate all → yield models → keys → account
```

No new Componode endpoints. The `OPENROUTER` provider changes an enum, so check
`docs/openapi.yaml` and re-run `docs:api`.

Optional sections that create components (models, BYOK, destinations) fail the
run when enabled and denied, for the reason given in the n8n research (§5).

## 9. UX

**Flow:** OpenRouter → Settings → Management keys → create (Custom, read only,
expiry) → Componode credential → importer → test → run → Components.

**Component detail** — an `openrouter:api-key` panel: status reason, limit and
remaining, expiry, last used, workspace, tags, guardrails, models used, "Open in
OpenRouter". Money is labelled with the run time.

**States to design:** no keys; key without limit or expiry; expired and
exhausted keys; model with a retirement date; section unavailable for the plan.

**Backend gaps for the high-value views.** None is registered in
`researches/ux-rewrite-gaps.md` yet, because that registry pairs each entry with a
frontend flag and nothing is specified. The spec that adopts a view must register
it, or build it:

| View | Missing today |
| --- | --- |
| Products affected by a retiring model | Product reach through component → component edges (§4.4) |
| Models retiring soon; keys with no limit or expiry | List filtering on component `details` [A] |
| Keys unused for 90 days | A trustworthy `last_used_at` (§3.4, 15) |

## 10. Implementation surface

| Area | Change |
| --- | --- |
| `packages/importer-openrouter` | New: `manifest.ts`, `config.ts`, `client.ts`, `mapping.ts`, `importer.ts`, `index.ts`, tests |
| `packages/core` | `IMPORTER_PACKAGES`; `OPENROUTER` provider (values, meta, group) |
| `packages/backend` | Dependency; migration widening the provider CHECK; source-group strategy |
| `packages/agent` | Dependency (ADR-116) |
| `Dockerfile`, `Dockerfile.agent` | `COPY packages/importer-openrouter/package.json` |
| `packages/frontend` | Provider meta, importer name, provider mark, key panel |
| `playwright/` | Mock server, coverage mapping |
| ADRs | New ADR (next free number); amendments to ADR-013 and ADR-065 |
| Changeset | Names `"componode"` |

## 11. Documentation plan

- `docs/importers/openrouter.md` (required): what it imports; management key
  creation, scope and access level; every config field; what is never read;
  rotation and lost links; retirement behaviour; troubleshooting (ordinary key
  pasted, expired key, workspace-scoped key sees one workspace, plan-gated
  sections, `429`).
- `docs/importers/index.md`, `docs-site/.vitepress/config.ts`,
  `docs/architecture.md`, `docs/credentials-and-access.md`,
  `docs/using-the-catalog.md`, `docs/roadmap.md`, `README.md`, `AGENTS.md`
  importer count.
- Run `docs:importers`, `docs:api`, `docs:schema`, then the `:check` variants,
  `docs:oracle:check` and `docs:sidebar:check`.

## 12. Testing

### 12.1 Unit (test-first)

- Every asset passes `validateDiscoveredAsset`.
- Status table; `env` tag mapping; tag override identity.
- Pagination across workspaces and offsets; failure on page 2 fails the run.
- Only allowlisted paths and methods; redirect refused; `429` bounded; abort.
- **Canaries:** marker secrets in `label`, destination `config`,
  `system_prompt` and creator ids never appear in assets or logs.
- Identity reported before first yield, including an empty account.
- `testSecrets` table.

### 12.2 Mock OpenRouter API for E2E

`playwright/mocks/openrouter/server.ts`, built like the other HTTP mocks, serving
TLS for `openrouter.ai` on the test network (the importer has no `baseUrl`, so
the harness needs a host alias and workload CA; **check this is possible before
committing to a fixed host**).

Scenarios: `baseline` (two workspaces; healthy, disabled, expired, exhausted and
tagged keys), `empty`, `key-removed`, `key-rotated-with-tag`, `unauthorized`,
`ordinary-key`, `page-two-fails`, `rate-limited`, `section-forbidden`,
`redirect`. Tests live under `playwright/tests/importers/` and run with
`pnpm e2e`.

### 12.3 Real account, still to verify

1. Organisation account: `org_` identity and a workspace-scoped key.
2. BYOK, destinations, presets and guardrail policies with data.
3. Paid traffic: cost fields, and how long `last_used_at` takes to update.
4. A Custom key: the smallest set of per-resource permissions that works (the
   access level is not reported by the API).
5. `/keys` page size with more than 100 keys.
6. Whether a renamed key keeps its `hash` and its usage history.

## 13. Delivery phases

| Phase | Content |
| --- | --- |
| 1 | Account, workspaces as groups, API keys, status, tags, override tag, panel, docs |
| 2 | Models used and key → model edges, model retirement, guardrail details, BYOK, destinations |
| 3 | Presets, application attribution as a suggestion signal, cost trends |

Phase 1 is a small spec: no target kind, no private networking.

## 13a. Reliability and value, with the Docker importer as baseline

| Docker capability [R] | OpenRouter equivalent | Verdict |
| --- | --- | --- |
| Identity survives recreation | Key hash changes on rotation | **Weaker**; override tag |
| Component-id override label | `componode-component-id` key tag | Add, phase 1 |
| Health-aware status | Disabled, expired, exhausted | Good for configuration, blind to call failures |
| Source and project groups | Source and workspace groups | Add, phase 1 |
| Observed topology | None | Not applicable |
| Declared dependencies, SBOM | Models used | Different and valuable |
| Per-item degradation | Capability markers for plan-gated sections | Add, phase 1 |
| Several connection types | One | Enough |

| # | Value beyond Docker | What the user gets | Phase |
| --- | --- | --- | --- |
| V1 | Model dependency per product | "Which products call this model?" (needs Q11) | 2 |
| V2 | Model retirement radar | Keys, and with Q11 products, affected by an `expiration_date` | 2 |
| V3 | Key hygiene | Keys without limit or expiry, or unused | 1 (data), view later |
| V4 | Data egress and residency | Destinations, provider headquarters, ZDR rules | 2 |
| V5 | Application attribution | Suggests Product links from the `app` dimension [I] | 3 |

Limits to state plainly: Componode sees only traffic through OpenRouter, not
direct provider calls; app attribution is caller-supplied and can be anything;
nothing says which repository or deployment holds a key.

## 14. Open decisions for grilling

§11 and §12 are part of the scope to settle. An ADR or spec that drops an item
should say why.

| # | Question | Recommendation | Against |
| --- | --- | --- | --- |
| Q1 | API key as `SECRET`, or a new category for the consuming application? | `SECRET` | It stands for an application more than a secret |
| Q2 | Workspaces as groups, or components? | Groups | Workspace settings then have no page |
| Q3 | Model as `API`, or new `MODEL` category? | `API` | Models are hard to filter apart from other APIs |
| Q4 | Are usage-derived edges allowed under ADR-133? | Yes, opt-in, 30-day window; ratify in an amendment | Observation is not declaration; edges churn |
| Q5 | Expired or exhausted key as `ERROR`? | Yes | Dormant old keys can redden a Product |
| Q6 | Override tag for rotation? | Yes | A copied tag merges unrelated keys |
| Q7 | Import `:free` and other variants as separate models? | No: one per `canonical_slug`, variants in details | A free and a paid variant can differ in data policy |
| Q8 | Store spend figures? | Monthly and limit only | Changes every run and adds audit noise |
| Q9 | Models imported without edges? | Yes | Unlinked components look orphaned |
| Q10 | One config for the whole organisation, or per workspace? | Whole organisation | Workspace keys are lower privilege |
| Q11 | Should a Product reach models through its keys' `DEPENDS_ON` edges? | Not in phase 2; specify it separately | Without it, V1 and V2 stop at the key |

## 15. Risks

- **Thin test data:** eight seeded keys and six free calls. BYOK, destinations,
  presets and organisation behaviour rest on the schema.
- **Over-privileged key** that Componode cannot detect.
- **Rotation** silently drops Product links unless the tag is used.
- **Fast-moving API:** private-beta and plan-gated areas. Parse leniently.
- **ADR conflicts:** none found. Q4 extends ADR-133 and needs an amendment.

## 16. Sources

Read 2027-01-02:

- <https://openrouter.ai/docs/guides/overview/auth/management-api-keys>
- <https://openrouter.ai/docs/api/reference/overview>
- <https://openrouter.ai/openapi.json>

Repository: `packages/core/src/constants`,
`packages/core/src/contracts/discovered-asset.ts`,
`packages/backend/src/services/source-group-service.ts`; ADR-013, 057, 065, 090,
107, 110, 112, 113, 116, 119, 133. Related:
[n8n research](./n8n-importer_research.md),
[Proxmox research](./proxmox-importer_research.md),
[tag research](./importer-tags-product-suggestions_research.md).
