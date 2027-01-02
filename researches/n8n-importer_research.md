# n8n Importer Research

> **Research tracking**
> - **Status:** `awaiting-grilling`
> - **Grilling:** `pending`
> - **Decisions:** none
> - **Implementation:** none
> - **Refreshed by:** [n8n UX refresh review](./n8n_ux_refresh_review_research.md)
> - **Superseded by:** none
> - **Next action:** `grill`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** Proposed n8n importer design only; the importer is absent from the current registry and no ADR or spec exists.

**Purpose:** Assess the n8n Public REST API as a source for a read-only `n8n`
Componode importer, and propose its end-to-end design: catalog mapping,
identity, security, configuration, UX, documentation, testing and delivery.

**Scope:** Research only — no code or schema changes. **Status: not grilled, not
ratified.** Every recommendation below is a proposal; §14 lists the decisions a
grilling session must settle before an ADR or spec is written. Reviewed
2027-01-01.

---

## 1. Executive view

n8n is a strong importer source. One paginated call, `GET /api/v1/workflows`,
returns every workflow with its nodes, publication state, tags and owning
project — enough for a useful inventory with a **single API key scope**
(`workflow:list`). The catalog value is that workflows are production software
that usually appears in no repository, cluster or cloud inventory: they run on
schedules and webhooks, hold credentials to business systems, and call each
other.

Recommended first release:

- one `ACCOUNT` component for the n8n instance, one `JOB` component per
  workflow, optionally one `DATABASE` component per data table;
- operational status from publication state;
- opt-in `DEPENDS_ON` edges to sub-workflows and data tables, read from the
  **published** workflow graph;
- a strict data-minimisation allowlist (workflow JSON can contain secrets and
  real customer data);
- a new `N8N` Hub target kind, because **self-hosted n8n is usually on a
  private network, which the existing URL guard rejects** (§7). This is the
  largest design decision.

No SDK is needed; the importer uses `node:http`/`node:https`.

## 1a. Minimum supported n8n version

> **The importer supports n8n 2.14.0 and later. n8n 1.x and 2.0–2.13 are not
> supported.**

| | |
| --- | --- |
| **Minimum** | **2.14.0** |
| **Run-tested** | 3.7.9 only |
| **Checked in source at 2.14.0** | `GET /workflows` returns `activeVersionId`, `activeVersion` and `isArchived`, and accepts `excludePinnedData` ([handler](https://raw.githubusercontent.com/n8n-io/n8n/n8n%402.14.0/packages/cli/src/public-api/v1/handlers/workflows/workflows.handler.ts), [parameters](https://raw.githubusercontent.com/n8n-io/n8n/n8n%402.14.0/packages/cli/src/public-api/v1/handlers/workflows/spec/paths/workflows.yml)) |
| **Documented at 2.14.0** | API key scopes on all plans (§3.1), so a least-privilege key is possible on every edition |
| **Release gate** | Run the importer against a real 2.14.x instance before shipping. If it fails, raise the minimum; do not add fallbacks |

**Enforcement.** The Public API has no version endpoint. If a workflow item
lacks `activeVersionId` or `isArchived`, the run fails with "n8n 2.14.0 or
later is required". This detects missing features, not the exact version, and
cannot detect anything on an empty instance.

**Supported is not the same as safe.** n8n published high-severity advisories
on 2026-12-23
([GHSA-35pc-7m6h-6c56](https://github.com/n8n-io/n8n/security/advisories/GHSA-35pc-7m6h-6c56),
[GHSA-p92p-r46p-g8gw](https://github.com/n8n-io/n8n/security/advisories/GHSA-p92p-r46p-g8gw))
fixed in 2.50.19, 3.7.5 and 3.8.1. The user guide should recommend those
releases or later, without the importer enforcing it.

## 1b. Fit with Componode objectives

| Componode needs | n8n API supplies | Fit |
| --- | --- | --- |
| Component inventory | Every workflow and data table the key can see | Good |
| Environment per instance | Nothing; set in the importer config | Operator input |
| Operational status | Published or not. Not whether runs succeed | Partial |
| Product health (ADR-112) | Follows from status; see the warning below | Needs care |
| Component dependencies | Literal sub-workflow and data table references in one instance | Good within n8n |
| Dependencies on other systems | Credential types and hostnames as text, never edges | **Weak** |
| Product suggestions (ADR-113) | Workflow names and tags | Good if tags go in `details.topics` |
| Ownership (Team, Person) | Only a `projectId`; names need a licence, and user data is excluded | **None** |
| Business description | Not in the workflow list; the single-workflow read has `description` | Deferred |
| Package inventory (BOM) | `/community-packages` gives npm name and version (shape from 3.7.9; empty on the test instance) | Phase 2 |

**Health warning.** ADR-112 ranks `STOPPED` above `RUNNING` and takes the
worst. If drafts were imported, a Product depending on this Source's auto-group
would read `STOPPED` because of one unfinished workflow. So
`includeUnpublished` defaults to `false`. The cost: unpublishing a workflow
retires its component at the next run instead of showing it `STOPPED`;
publishing it again restores it.

## 2. Method and evidence levels

| Tag | Meaning |
| --- | --- |
| **[I]** | Observed on the local test instance (n8n **3.7.9**, self-hosted, community licence). First with a read-only key on the empty instance, then with a full key that seeded sample data |
| **[S]** | Read from that instance's own OpenAPI document, `/api/v1/openapi.yml` (142 paths) |
| **[D]** | Published n8n documentation (§16) |
| **[R]** | This repository's source or ADRs |
| **[A]** | Assumption from general n8n knowledge — **not verified**, must be checked before specification |

**Verification run (2027-01-01).** The instance started empty. With a full API
key supplied by its owner, sample data was created: 12 workflows (published,
unpublished, archived, diverged draft, sub-workflow caller, error handler,
webhook, form, MCP, duplicate names), 3 credentials with dummy values, 3 tags
and 1 data table. URLs point at `example.invalid`, schedules fire yearly and no
workflow was executed. The samples remain on the instance, carrying
`PW-N8N-CANARY-*` markers where an importer must not leak.

**Still unverified:** any release other than 3.7.9, a restricted-user key, a
licensed instance (projects), instances with more than one page of 100, and the
node types not listed in §3.4.

## 3. n8n API facts

### 3.1 Access

| Topic | Fact |
| --- | --- |
| Base path | `/api/v1` [D][S] |
| Auth | Header `X-N8N-API-KEY` [D][S]. The key is a JWT with audience `public-api` and an expiry [I] |
| Availability | All self-hosted editions; Cloud Starter, Pro, Enterprise. **Not on the Cloud free trial** [D] |
| Disabling | `N8N_PUBLIC_API_DISABLED=true`; Swagger UI via `N8N_PUBLIC_API_SWAGGERUI_DISABLED=true` [D] |
| Scopes | All plans from n8n **2.14.0**; earlier non-Enterprise keys have full access [D] |
| Pagination | `limit` (default 100, max 250) and `cursor`; envelope `{data, nextCursor}` [D][S]. A page may be empty and still carry `nextCursor` — stop only when it is `null` [D] |
| Rate limit | Added in 2.47.0, **off by default**; per key; reads default 1,200/min overall and 1,000/min per endpoint; `429` with `Retry-After` [D]. No rate-limit headers on the test instance [I] |
| Errors | `{"message": "…"}`. Bad key `401`; unlicensed feature `403`; unknown id `404`; bad cursor `400` [I] |
| Unauthenticated | `/api/v1/openapi.yml`, `/api/v1/docs/` and `/healthz` answer `200` without a key [I] |
| Instance identity | **No instance-id or version endpoint** in the Public API [S]. The running version appears only as `info.x-n8n-version` in the OpenAPI document [I] |

### 3.2 Relevant read endpoints

| Endpoint | Scope | Community licence [I] | Use |
| --- | --- | --- | --- |
| `GET /workflows` | `workflow:list` | 200 | **Primary inventory** |
| `GET /workflows/{id}/dependencies` | `workflow:read` | 200 | Not used for edges (§3.4) |
| `GET /workflows/{id}/publication-status` | `workflow:read` | 200; `404` on synchronous publication [S] | Trigger errors (later) |
| `GET /data-tables` | `dataTable:list` | 200 | Data table components; includes `columns`, `projectId`, `sizeBytes` |
| `GET /executions` | `execution:list` | 200 | Activity statistics (later) |
| `GET /insights/summary` | `insights:read` | 200 | Instance-wide totals only (later) |
| `GET /credentials` | `credential:list` | 200 | Names and types, no secrets; owner/admin only (later) |
| `GET /community-packages` | `communityPackage:list` | 200 | Third-party node inventory (later) |
| `GET /tags` | `tag:list` | 200 | Not needed: tags are inline on workflows |
| `GET /users` | `user:list` | 200 | **Not used** (personal data) |
| `GET /discover` | any key | 200 | Lists the key's scopes and endpoints |
| `GET /projects` | `project:list` | **403** (`feat:projectRole:admin`) | Project names (licensed only) |
| `GET /variables` | `variable:list` | **403** (`feat:variables`) | **Not used** (returns values) |
| `GET /source-control/status` | `sourceControl:read` | **403** | Not used |

Newer surfaces (`/agents`, `/skills`, promotions, execution limits) exist in
3.7.9 [S] and are out of scope for the first release.

### 3.3 Workflow object [S]

`GET /workflows` items carry: `id`, `name`, `activeVersionId` (nullable),
`active` (**deprecated** — use `activeVersionId != null`), `isArchived`,
`versionId`, `triggerCount`, `createdAt`, `updatedAt`, `nodes[]`,
`connections`, `nodeGroups[]`, `settings` (includes `errorWorkflow`,
`timezone`, `availableInMCP`), `staticData`, `pinData`, `meta`, `tags[]`,
`shared[]` (`role`, `projectId`), `activeVersion` (the published `nodes` and
`connections`, plus `authors`), and `parentFolder` when
`includeParentFolder=true`.

Query parameters: `limit`, `cursor`, `offset`, `active`, `isArchived`, `tags`,
`name`, `projectId`, `excludePinnedData`, `includeParentFolder`, `sortBy`,
`sortOrder`.

The dependencies endpoint returns `{data:[{type,id,name,projectId}],
nextCursor, inaccessibleCount}` with `type` one of `credential`, `dataTable`,
`subWorkflow`, `errorWorkflow`, `parentWorkflow`, `errorWorkflowParent`,
`agent`.

Traps for an importer:

1. `nodes` is the **draft**. For a published workflow, what runs is
   `activeVersion.nodes` [I].
2. `meta.instanceId` is template metadata that travels with exported
   workflows. It is **not** an instance identifier.
3. `pinData` can contain real production records; node `parameters` can contain
   hard-coded tokens. `staticData` is returned even with
   `excludePinnedData=true` [I].

### 3.4 Behaviour observed on real data [I]

| # | Observation | Consequence |
| --- | --- | --- |
| 1 | `excludePinnedData=true` removes `pinData` from the item; `activeVersion` never carries it. Without the parameter, pinned data is returned | Always send the parameter |
| 2 | `/workflows/{id}/dependencies` lists a sub-workflow call that exists **only in the draft**, and also one that exists **only in the published version** | It cannot say what is running. Derive edges from `activeVersion.nodes` |
| 3 | A sub-workflow id given as an expression is absent from dependencies, with `inaccessibleCount` still `0` | Count such calls from the nodes; never claim the edge list is complete |
| 4 | Dependencies also returns reverse links (`parentWorkflow`, `errorWorkflowParent`); on a credential, the workflow using it is labelled `parentWorkflow` | The `type` names are direction-sensitive |
| 5 | `PUT /workflows/{id}` on a published workflow republishes it unless `publishIfActive=false` [S][I] | Draft and published often match, but not always |
| 6 | Archiving unpublishes (`activeVersionId` null) while `triggerCount` stays `1` | Status follows `activeVersionId`, never `triggerCount` |
| 7 | `triggerCount` is `0` for published sub-workflow and error-trigger workflows | Same |
| 8 | `webhookId` appears on Slack nodes as well as webhook, form and MCP triggers | Identify triggers by node `type`, not `webhookId` |
| 9 | Node `type` strings: `n8n-nodes-base.` + `scheduleTrigger`, `webhook`, `formTrigger`, `manualTrigger`, `errorTrigger`, `executeWorkflowTrigger`, `executeWorkflow`, `dataTable`, `httpRequest`, `slack`; `@n8n/n8n-nodes-langchain.mcpTrigger` | Confirms §4.3 for these |
| 10 | `executeWorkflow` and `dataTable` targets are `parameters.workflowId.value` / `parameters.dataTableId.value` inside a resource locator (`__rl`); an expression value starts with `=` | Parser input for §4.4 |
| 11 | `nodes[].credentials` is `{<type>: {id, name}}`; HTTP Request URL and header values come back verbatim | Store the type key only |
| 12 | Server-side `tags=a,b` means **all** of the tags | The importer's "any of" filter must run on the client |
| 13 | List items carry `shared[].projectId` without a project object; the single-workflow read adds `project` (a personal project here) | No project names from the list |
| 14 | `limit=251` and `limit=1000` are accepted | Do not rely on the server to enforce 250 |

### 4.1 Components

| n8n object | Category | `resourceType` | Phase | Why |
| --- | --- | --- | --- | --- |
| Instance | `ACCOUNT` | `n8n:instance` | 1 | The administrative container that owns the assets, like a GitHub organisation |
| Workflow | `JOB` | `n8n:workflow` | 1 | Same category as `github:workflow` [R]; the taxonomy has no "workflow" category |
| Data table | `DATABASE` | `n8n:data-table` | 1, opt-in | A datastore that workflows depend on |
| Credential | `SECRET` | `n8n:credential` | later | Shows which external systems are connected |
| Webhook trigger | `API` | `n8n:webhook` | later | Enables `EXPOSES` |
| MCP Server Trigger | `MCP_SERVER` | `n8n:mcp-server` | later | Exposes tools to AI clients |
| n8n agent | to be decided | `n8n:agent` | later | New 3.x surface |

Provider: a new `N8N` value (Platforms group). `OTHER` is not acceptable for a
first-class importer.

Nodes are **not** components. They are summarised on the workflow.

### 4.2 Instances and status

Each component gets exactly one instance, in the environment named by the
config (`environment`, default `PRODUCTION`).

| Condition | Instance status |
| --- | --- |
| `activeVersionId` not null | `RUNNING` |
| `activeVersionId` null (only with `includeUnpublished`) | `STOPPED` |
| archived (only with `includeArchived`) | `STOPPED` |
| instance component, data table | `RUNNING` |

Failed executions do **not** set `ERROR`: that is run monitoring, not
inventory. A later phase may map `publication-status` = `failed`/`partial`
(triggers did not register) to `ERROR`.

Instance fields: `version` = `activeVersionId ?? versionId`; `deployedAt` =
null (the API has no publish timestamp that we can rely on); `url` =
`{publicUrl}/workflow/{id}`; `rawConfig` = null.

### 4.3 Component details (allowlist)

Workflow `details` — only these keys:

| Key | Source | Bound |
| --- | --- | --- |
| `workflowId`, `published`, `archived` | top level | — |
| `createdAt`, `updatedAt` | top level | — |
| `topics` | `tags[].name`, normalised as in [tags research](./importer-tags-product-suggestions_research.md); the key the suggestion engine reads. Not component tags: no tag filtering, and the n8n panel must display them | 50 |
| `projectId` | `shared[]` | — |
| `triggers` | trigger node types mapped to `schedule`, `webhook`, `form`, `mcp`, `subworkflow`, `manual`, `error` [I]; `chat`, `app-event` [A] | distinct |
| `nodeCount`, `disabledNodeCount` | `nodes` | — |
| `nodeTypes` | `{type, count}` | 100 |
| `integrations` | distinct keys of `nodes[].credentials` (for example `slackApi`) [I] | 100 |
| `externalHosts` | hostname only, from HTTP Request `url` literals [I] | 100 |
| `unresolvedCallCount` | sub-workflow or data table references given as expressions | — |
| `hasErrorWorkflow`, `availableInMcp` | `settings` | — |
| `capabilities` | per optional section, `{status, message?}` | — |

Nodes are read from `activeVersion.nodes` when published, otherwise `nodes`.
Disabled nodes do not contribute to triggers, integrations or hosts.

The instance component's `version` is the running n8n version when
`/api/v1/openapi.yml` exposes `x-n8n-version` (seen on 3.7.9); otherwise null.

Instance component `details`: `workflowCount`, `publishedCount`,
`capabilities`. It is yielded last, or its counts computed after the full
listing.

### 4.4 Edges

Opt-in through `importDeclaredEdges` (ADR-133). Only `DEPENDS_ON`, and only
between assets of the same run:

- workflow → sub-workflow (`subWorkflow`)
- workflow → data table (`dataTable`, requires `includeDataTables`)

`errorWorkflow` is an operational handler, not a runtime dependency; it stays
in `details`.

**Read the references from the published graph** (`activeVersion.nodes`, or
`nodes` when unpublished): `executeWorkflow` → `parameters.workflowId.value`,
`dataTable` → `parameters.dataTableId.value`, skipping disabled nodes. The
dependencies endpoint is not used, because it mixes draft and published
references (§3.4, observation 2). Parsing also needs no extra call, no
`workflow:read` scope, and cannot partially fail.

The parser must also accept a plain string id (older node versions [A]).
Sub-workflow tools used by AI agents and inline or URL workflow sources are
[A] and need fixtures before they are supported.

With edges on, every workflow asset carries `relationships`, `[]` included:
ADR-133 treats a run with no such field as not authoritative and would keep
stale edges.

A reference that cannot be resolved (an expression, or a target outside the
run) produces no edge and is counted in `unresolvedCallCount`. ADR-133 then
retires edges only when a completed run no longer declares them.

Cycles between sub-workflows are legal in n8n. No component-edge cycle check was
found in the edge store (the cycle rule in ADR-049 is for product `COMPOSES`);
confirm that graph views handle a loop.

**Not possible today:** edges from a workflow to components imported by
*another* Source (for example an `externalHosts` entry matching an `api-url`
component). ADR-133 resolves targets within one run only. A staged suggestion
signal is the natural later step.

## 5. Identity and reconciliation

The API offers no instance id, so identity follows the URL-identity precedent
(ADR-120):

1. `scope.sourceKey` when set (operator pin, survives DNS changes);
2. otherwise the canonicalised base URL (no userinfo, query, fragment, trailing
   slash or `/api/v1`).

`publicUrl` never participates in identity.

Rejected: `meta.instanceId` (travels with copied workflows); owner user id from
`GET /users` (needs the owner's key and reads personal data); the key's JWT
`sub` (changes when someone else issues the key).

| Asset | `externalId` |
| --- | --- |
| Instance | `{identity}::instance` |
| Workflow | `{identity}::workflow:{id}` |
| Data table | `{identity}::datatable:{id}` |

Qualification is mandatory: workflow ids can be identical across instances that
copy workflows through source control or export/import [A].

Reconciliation consequences, all of which belong in the user guide:

- A workflow that is deleted, archived (default config), filtered out by tag,
  or no longer visible to the key is **absent** and gets retired.
- A key belonging to a restricted user yields a partial inventory. Require an
  owner or admin key.
- Any failed page fails the run; a partial list must never look complete
  (same rule as the OpenShift client [R]).
- `401`/`403` on the workflow listing fails the run. It is never an empty
  success.
- A genuinely empty instance still reports identity, then yields the instance
  component.

**Optional sections that create components.** The development guide says
optional capabilities degrade with a marker. For data tables that would retire
previously imported components after a permission change. Proposal: if the
operator set `includeDataTables: true` and the listing fails, fail the run.
This departs from the guide and needs a decision (§14, Q9).

## 6. Data minimisation and security

| Risk | Control |
| --- | --- |
| Pinned production data | Always send `excludePinnedData=true`; never read `pinData`, nor `staticData`, which is still returned |
| Secrets in node parameters | Never persist `nodes`, `parameters`, `connections`, `settings` or `meta`. Build `details` from the §4.3 allowlist only |
| Tokens in webhook-style URL paths | Keep hostname only. Skip values that are n8n expressions (`={{…}}`) |
| Personal data | Never call `/users`; drop `activeVersion.authors` and `shared[].project` names of personal projects |
| Secret values | Never call `/variables`, data table rows, executions with `includeData`, or `POST /credentials/{id}/test` |
| Logs | Never log response bodies, headers or the key. Errors name the endpoint and status only (ADR-090) |
| Redirect leaks the key | **Do not follow redirects.** Custom headers are not stripped across origins the way `Authorization` is |
| Over-privileged key | Document the minimum scopes; `testSecrets` needs only `workflow:list` |
| Resource exhaustion | Bound response bytes, item count, request budget and timeouts, as `OpenshiftClient` does [R] |
| Triggering side effects | **Never request a webhook URL**, including from URL checks: calling it executes the workflow |

The importer issues `GET` only. Unit tests must assert no other method is used.

Workflow and tag names are stored as data and rendered as text (ADR-085).

## 7. Connectivity: the private-network problem

`urlSafetyError` [R] rejects `localhost`, `.local`, RFC 1918, link-local and
CGNAT addresses. The test instance (`http://localhost:5678`) — and most
self-hosted n8n deployments — would be refused if `baseUrl` were a plain
guarded field. Weakening the guard is not an option (ADR-106).

| Option | Verdict |
| --- | --- |
| A. Typed `https` URL only, guarded | Simple; excludes private instances |
| **B. Typed URL *or* Hub-managed `N8N` target (ADR-139)** | **Recommended.** Same shape as OpenShift: public URL typed, private address registered by an administrator |
| C. Agent-only | Forces every user to deploy an Import Agent |

Design for B:

- Typed `baseUrl`: `https` only, SSRF-guarded.
- Target profile (`.strict()`): `baseUrl`, and `allowPlainHttp` (default
  `false`). Plain HTTP sends the API key in clear text, so it is an explicit
  administrator decision, available only on a target (§14, Q2).
- `testRequiresConfig: true` (the API key is a config credential);
  `probe: false`.
- Agent-run configs resolve `targetId` from `${SECRETS_DIR}/n8n-targets.json`.
- Private CA through the optional `caCert` secret. No TLS-skip option.

Note for the guide: when Componode runs in Docker, `localhost` means the
Componode container. A same-host n8n is reached through
`host.docker.internal` or a shared Compose network.

## 8. Proposed contract

### 8.1 Manifest

```ts
export const manifest = {
  name: "n8n",
  label: "n8n",
  description: "Import n8n workflows and data tables as components.",
  version: "1.0.0",
  implPath: "@componode/importer-n8n/importer",
  reportsSourceIdentity: true,
  autoGroups: "source" as const,
  declaredEdgesConfigKey: "importDeclaredEdges",
  configSchema: n8nConfigSchema,
  targetRefKey: "targetId",
  targetKind: "N8N" as const,
  targetRefOptional: true,
  targetAlternativeKey: "baseUrl",
  targetProfileSchema: n8nTargetProfileSchema,
  secrets: [
    { key: "apiKey", label: "n8n API key", required: true },
    { key: "caCert", label: "CA certificate (private CA, PEM)", required: false },
  ],
};
```

The registry derives the class name `N8nImporter` from `n8n` [R].
`autoGroups: "source"` also needs an `n8n` strategy in
`source-group-service.ts`.

### 8.2 Configuration

| Field | Type | Default | Effect |
| --- | --- | --- | --- |
| `baseUrl` | https URL | — | Instance address. Exactly one of `baseUrl` / `targetId` |
| `targetId` | string | — | Registered n8n target |
| `sourceKey` | string | — | Pins Source identity across URL changes |
| `publicUrl` | http(s) URL | the base URL | Used only to build "open in n8n" links; never requested |
| `environment` | environment enum | `PRODUCTION` | Environment of every instance |
| `includeUnpublished` | boolean | `false` | Import workflows that are not published |
| `includeArchived` | boolean | `false` | Import archived workflows |
| `includeTags` | string[] | `[]` | Import only workflows with any of these tags |
| `excludeTags` | string[] | `[]` | Skip these; exclusion wins |
| `includeDataTables` | boolean | `false` | Import data tables |
| `importDeclaredEdges` | boolean | `false` | Create `DEPENDS_ON` edges without review |

Filter on the client: the server's `tags` parameter requires **all** listed tags
[I], while `includeTags` means any of them. Use `.strict()` and keep an unrefined
base schema for `testSecrets` (`.partial()` precedent [R]).

### 8.3 Credential test

`testSecrets(secrets, config, resolvedTarget)` performs
`GET /workflows?limit=1&excludePinnedData=true`.

| Result | Message |
| --- | --- |
| 200 | ok |
| 401 | API key rejected or expired |
| 403 | API key lacks `workflow:list` |
| 404 | Public API not found — disabled, free trial, or wrong base URL |
| 3xx | Redirect refused — enter the final URL |
| TLS / DNS / timeout | Cannot reach n8n (category only) |

### 8.4 Run outline

```text
parse config → resolve base URL (typed or target)
reportSourceIdentity
list workflows (cursor loop, limit=100, excludePinnedData)
if includeDataTables: list data tables
apply filters
if importDeclaredEdges: parse references from each published graph
yield data tables → workflows → instance component
```

Page size 100 rather than 250 because each item embeds two node graphs. Honour
`Retry-After` on `429` with bounded retries, check `context.signal` between
pages and calls, and report phases.

### 8.5 Componode API surface

No new endpoints. `/hub-targets` (ADR-139) already covers the new kind, and no
per-kind alias route is added. The `N8N` provider and target kind change enum
values, so `docs/openapi.yaml` must be checked for enumerations and `docs:api`
re-run.

## 9. UX

The importer form and target pages are schema-generated (specs 037, 107), so
most of the UX is copy and field order.

**Flow A — public or Cloud instance**
1. Credentials → new credential with `apiKey`; set its expiry to the key's
   expiry date.
2. Importers → new → **n8n**; enter the URL, pick the credential.
3. Test, save, run. Sources shows the instance; Components shows the workflows.

**Flow B — private instance**
1. Admin → Targets → new → kind **n8n**; enter the address (and allow plain
   HTTP if intended).
2. Importer form → choose the target instead of typing a URL.

**Form copy (drives `describe()` text)**
- API key help: "Create in n8n under Settings → n8n API. Read scopes only."
- `importDeclaredEdges`: reuse the shared wording — "Added to the catalog
  without review. You can hide any edge later."
- Tag filters and archive switch: "Workflows excluded here are retired from the
  catalog on the next run."

**Component detail** — an `n8n:workflow` panel (pattern:
`github-details.tsx`): publication state, trigger kinds, integrations, external
hosts, tags, node summary, capability markers, "Open in n8n" (`safeUrl`).
Relationships and Sources tabs work unchanged. Data tables need only the
generic detail view.

**States to design:** zero workflows; key expired (run failed, actionable
message); capability degraded; workflow without tags.

Anything the UX needs and the backend cannot provide goes to
`researches/ux-rewrite-gaps.md` with a flag, per AGENTS.md.

## 10. Implementation surface

| Area | Change |
| --- | --- |
| `packages/importer-n8n` | New: `manifest.ts`, `config.ts`, `target-profile.ts`, `client.ts`, `mapping.ts`, `importer.ts`, `index.ts`, tests, changeset |
| `packages/core` | `IMPORTER_PACKAGES`; `N8N` in `component-providers.ts` (values, meta, platforms group); `N8N` in `HUB_TARGET_KINDS` plus registry entry |
| `packages/backend` | Dependency; migration(s) after `042` widening the provider and `hub_targets.kind` CHECKs; source-group strategy |
| `packages/agent` | Dependency (lockstep handshake, ADR-116) |
| `Dockerfile`, `Dockerfile.agent` | `COPY packages/importer-n8n/package.json` — easy to miss |
| `packages/frontend` | `Provider` type, `PROVIDER_META`, `IMPORTER_NAMES`, `IMPORTER_PROVIDERS`, provider mark, workflow detail panel |
| `playwright/` | `mocks/n8n/server.ts`, compose service with TLS, control facade, certificate, coverage mapping, `registry-coverage.spec.ts` (§12.3) |
| ADRs | New ADR (next free number at time of writing: 142); amendments to ADR-013 (provider), ADR-065 (importer count), ADR-129 (new adopter) |

## 11. Documentation plan

- `docs/importers/n8n.md` (required): what it imports; n8n setup (API enabled,
  owner/admin account, key creation, scopes, expiry and rotation, plan
  limits); secrets; every config field; targets and private networks; what is
  never read; retirement behaviour; troubleshooting.
- `docs/importers/index.md` and the sidebar in
  `docs-site/.vitepress/config.ts`.
- `docs/architecture.md` (importer label — checked by `docs:oracle:check`),
  `docs/credentials-and-access.md`, `docs/using-the-catalog.md` if the panel
  adds concepts, `docs/roadmap.md`, `AGENTS.md` importer count and list.
- Re-run `docs:importers`, `docs:api`, `docs:schema`, then the `:check`
  variants.

Troubleshooting table to include: free trial has no API; API disabled by env
var; expired key; key from a restricted user (workflows retired); `localhost`
from a container; redirect from HTTP to HTTPS or from a path prefix; private
CA.

Suggested scopes: **required** `workflow:list` (edges included);
**data tables** `dataTable:list`. n8n exposes no "read-only" preset in the
documentation — tell users to select these explicitly. State the minimum
version (§1a) at the top of the guide.

Also owed, per AGENTS.md and `docs/importer-development.md`:

| Surface | Change |
| --- | --- |
| `docs/quickstart.md` | Check whether the import overview should name n8n |
| `docs/deployment.md`, `docs/import-agents.md` | `${SECRETS_DIR}/n8n-targets.json` for Agent runs |
| `docs/openapi.yaml`, `docs/api.md` | Provider and target kind enumerations |
| `README.md` | Importer counts and list |
| `CONTEXT.md` | Only if grilling introduces a new term |
| `researches/ux-rewrite-gaps.md` | Any capability the UX needs and the backend lacks |
| Changeset | Names `"componode"` |

The documentation impact gate runs `docs:oracle:check`, `docs:sidebar:check`,
`docs:api:check`, `docs:importers:check` and `docs:schema:check`.

## 12. Testing

### 12.1 Unit (test-first)

- Every yielded asset passes `validateDiscoveredAsset`.
- Pagination: multiple pages, empty page with `nextCursor`, failure on page 2
  fails the run.
- Status mapping; a response without `activeVersionId` or `isArchived` fails
  with the minimum-version message.
- Published graph preferred over draft.
- **Redaction canaries:** fixtures carry marker secrets in `parameters`,
  `pinData`, `staticData`, URL paths and query strings; assert no marker
  appears in any asset or log line.
- Only `GET`; redirect refused; `429` retried within bounds; `AbortSignal`
  stops.
- Source identity reported before first yield, including empty inventory.
- Edges: taken from the published graph, expression ids skipped and counted,
  disabled nodes ignored, off by default.
- Config: exactly one of `baseUrl`/`targetId`; unsafe URLs rejected.
- `testSecrets` error table.

Required beyond the importer package:

- Hub target kind: a backend integration test modelled on
  `hub-targets-fixture-kind.test.ts`, and a frontend unit test modelled on
  `hub-targets-pages.test.tsx`.
- Frontend unit tests for the workflow panel and `PROVIDER_META`.
- `docs/importer-development.md` checklist: `pnpm build` and `pnpm typecheck`.

### 12.2 Integration and E2E

- Backend: run persists components, second run retires an absent workflow,
  edges retire correctly, target kind lifecycle.
- Playwright: credential → config → test → run → component detail → sources;
  target flow; auth failure; redaction check on the API responses; filter
  change retiring a workflow.

### 12.3 Mock n8n API for E2E

`playwright/mocks/n8n/server.ts`, built like the OpenShift mock [R]:
`startDataServer`, `startControlServer`, a scenario store and a request log
from `mocks/lib/mock.ts`, reached by tests through the `mock-control` facade.

**Listeners**

| Port | Protocol | Purpose |
| --- | --- | --- |
| 5678 | HTTPS, workload-CA leaf for `mock-n8n` | Typed `baseUrl`; the credential carries `caCert` |
| 5679 | HTTP | Hub target with `allowPlainHttp` |
| 5680 | HTTP | Redirect sink; records only whether the API key header arrived |
| 9444 | HTTP | Control (`/__control/*`), internal network only |

**Routes** (everything requires `X-N8N-API-KEY`, except `/healthz`)

| Request | Behaviour |
| --- | --- |
| `GET /api/v1/workflows` | `{data, nextCursor}`. Pages of 2 whatever `limit` says, so every run exercises the cursor. Unknown cursor → `400`. Without `excludePinnedData=true` the response **includes** pinned data, so a missing parameter is detectable |
| `GET /api/v1/data-tables` | `{data, nextCursor}` |
| `/webhook/*`, `/webhook-test/*` | Logged; the suite asserts zero hits |
| Any other path | `404 {"message":"Not Found"}`, logged |
| Any non-`GET` method | `405`, logged |

The log records method, path **with query string**, scenario and response
status — never headers or bodies. Tests assert that no request reached
`/users`, `/variables`, `/credentials`, `/executions` or a webhook path.

**Baseline fixtures** (fixed ids, so assertions are exact)

| Id | Workflow | Proves |
| --- | --- | --- |
| `wfSchedule` | Published, schedule trigger, HTTP Request node, tag `prod` | `RUNNING`, trigger kind, hostname-only extraction |
| `wfWebhook` | Published, webhook trigger, pinned data | No webhook call, no pinned data |
| `wfDraft` | Unpublished | Excluded by default; `STOPPED` when included |
| `wfDirty` | Published calling `wfChild`; draft without the call | Published graph wins, for details and edges |
| `wfArchived` | Archived | Excluded by default |
| `wfParent` | Calls `wfChild` by id and one target by expression; uses data table `dtOrders` | Edges, unresolved count |
| `wfChild` | Sub-workflow trigger, tag `internal` | Edge target, tag filter |
| `wfDupA`, `wfDupB` | Same name | Slug collision |

Plus data table `dtOrders`.

**Canaries.** A marker string `PW-N8N-CANARY-<place>` sits in node
`parameters`, a header value, code-node source, a URL path and query string,
`pinData`, `staticData`, `meta`, a credential *name* and an author's email.
The redaction test searches every component, instance, run, run-error and
audit response for `PW-N8N-CANARY`.

**Scenarios**

| Scenario | Mock behaviour | Expected result |
| --- | --- | --- |
| `baseline` | Fixtures above | Run completes |
| `empty` | No workflows | Completes; Source and instance component exist |
| `workflow-removed` | `wfSchedule` gone | Its component is retired, others unchanged |
| `edge-removed` | `wfParent` no longer calls `wfChild` | That edge is retired; curated edges stay |
| `unauthorized` | `401` everywhere | Run fails; prior inventory intact; credential test explains |
| `scope-missing` | `403` on workflows | Same |
| `datatables-forbidden` | `403` on data tables | Run fails if enabled (Q9) |
| `page-two-fails` | `500` on the second page | Run fails; nothing retired |
| `rate-limited` | One `429` with `Retry-After: 1`, then normal | Completes |
| `rate-limited-hard` | Always `429` | Fails within the retry bound |
| `api-disabled` | `404` on all `/api/v1` | Credential test names the cause |
| `redirect` | `302` to port 5680 | Refused; sink never receives the key |
| `too-old` | Items without `activeVersionId` or `isArchived` | Run fails with the minimum-version message; prior inventory intact |

One-shot state (`rate-limited`) must reset when the scenario is selected.

**Tests** under `playwright/tests/importers/`: `n8n-inventory`, `n8n-failures`,
`n8n-targets` (typed URL, Hub target, Agent `n8n-targets.json`),
`n8n-redaction` and, with phase 2, `n8n-declared-edges`.

**Wiring**

- `compose.test.yml`: `mock-n8n` service, and a `depends_on` entry on
  `mock-control`.
- `mocks/control/server.ts`: add `mock-n8n` to `TARGETS`.
- `scripts/private-material.ts`: certificate for `mock-n8n`.
- `scripts/validate-coverage.ts`: add `n8n` to `IMPLEMENTED` **and** a mock
  directory branch. Its fallback is `docker-engine`, so a new name without a
  branch passes the guard with no mock of its own.
- `coverage-matrix.md` and `registry-coverage.spec.ts`.

The suite runs with `pnpm e2e` in `playwright/`, and must pass before the PR.
Test branches do not change `packages/**`; defects become issues.

**Fidelity.** A mock written from assumptions can agree with an importer that is
wrong. Build the node-level fixtures from the sanitised §12.4 captures, not
from §4.3, and keep one fixture-shape test that fails when a field the importer
reads is missing or renamed. Do not copy n8n's OpenAPI document into this
repository: it is under the Sustainable Use License, not Apache 2.0.

### 12.4 Real-instance verification

Done on 3.7.9 (§3.4): node types and parameter paths, pinned-data exclusion,
dependency semantics, publish, draft and archive states, tag filter, data table
and credential shapes.

Open before the spec is final:

1. a restricted-user key (what is hidden, and whether `inaccessibleCount` moves);
2. a 2.14.x instance, the release gate for the minimum version (§1a);
3. sub-workflow tools, `toolWorkflow`, MCP client and chat triggers;
4. a licensed instance for project names;
5. payload size and timing with about 1,000 workflows (12 sample workflows are
   about 22 KB).

## 13. Delivery phases

| Phase | Content |
| --- | --- |
| 1 | Instance and workflows, status, allowlisted details, typed URL and target, docs, detail panel |
| 2 | Data tables, declared edges, community packages as BOM entries |
| 3 | Execution statistics (last run, failure count, bounded window), publication errors, project groups (licensed), credential components |
| 4 | Webhook `API` and MCP server components with `EXPOSES`, n8n agents, cross-Source suggestion signal |

Phases 1 and 2 are small enough to ship as one spec (`110-n8n-importer`);
split if the target kind makes review too large.

## 14. Open decisions for grilling

**For the grilling and ADR sessions:** §11 (documentation) and §12 (testing)
are part of the scope to settle. An ADR or spec that drops an item should say why.

| # | Question | Recommendation | Main argument against |
| --- | --- | --- | --- |
| Q1 | Hub target kind, typed URL only, or Agent only? | Typed URL **or** target | Adds a migration and admin surface |
| Q2 | May a target allow plain HTTP? | Yes, explicit flag, targets only | API key in clear text; OpenShift is https-only |
| Q3 | Workflow category `JOB`, `SERVERLESS`, or a new `WORKFLOW`? | `JOB` | Webhook-driven workflows behave like services |
| Q4 | Is the instance `ACCOUNT` or `CONTAINER_ORCHESTRATION`? | `ACCOUNT` | n8n does execute the workflows |
| Q5 | Import unpublished workflows by default? | No (§1b health warning) | Unpublishing then retires instead of showing `STOPPED` |
| Q6 | Retire archived workflows (default)? | Yes | Users may want the history visible |
| Q7 | Parse published nodes, or use the dependencies endpoint? | Parse nodes: the endpoint mixes draft and published | Parser must track n8n node formats |
| Q8 | Store `externalHosts` at all? | Hostname only | Internal hostnames are sensitive topology |
| Q9 | Fail the run when an enabled component section is denied? | Yes | Departs from the degrade-gracefully guide |
| Q10 | One environment per config, or map tags to environments? | One per config | Some teams run dev and prod in one instance |
| Q11 | Credential components in phase 1? | No | They are the best evidence of integrations |
| Q12 | Extend the OpenShift "targets mandatory" setting (spec 105) to n8n? | Not now; note the gap | Typed URL sends a key wherever an admin points it |
| Q13 | Minimum supported n8n version? | **2.14.0** (§1a) | Excludes 1.x and early 2.x installs |
| Q14 | Auto-create a URL check on `/healthz`? | No; let users add one | Loses free availability data |

## 15. Risks

- **Node formats are version-specific.** Extraction is verified for the node
  types in §3.4 on 3.7.9 only.
- **n8n moves quickly** (3.7.9 has many surfaces absent from older releases),
  and no API deprecation policy was found in the pages read. Parse leniently,
  ignore unknown fields, and treat `active` as already deprecated.
- **Large instances:** list payloads are heavy. Enforce byte limits and test
  with about 1,000 workflows.
- **Identity by URL:** changing the address without `sourceKey` creates a new
  Source and duplicates components.
- **ADR conflicts:** none found. The items in §10 are extensions; Q9 departs
  from `docs/importer-development.md`, not from an ADR.

## 16. Sources

n8n (read 2027-01-01):

- <https://docs.n8n.io/connect/n8n-api>
- <https://docs.n8n.io/connect/n8n-api/authentication.md>
- <https://docs.n8n.io/connect/n8n-api/pagination.md>
- <https://docs.n8n.io/connect/n8n-api/rate-limits.md>
- <https://docs.n8n.io/deploy/host-n8n/configure-n8n/security/disable-the-public-api.md>
- <https://docs.n8n.io/connect/n8n-api/build-and-run/workflows.md>
- OpenAPI document served by the test instance (`/api/v1/openapi.yml`,
  `x-n8n-version: 3.7.9`)

Repository: `docs/importer-development.md`;
`packages/core/src/{importer-registry,validation/url-safety,constants}`;
`packages/importer-openshift`, `packages/importer-github`,
`packages/importer-mcp-server`; `packages/backend/src/services/`
(`import-run-service`, `importer-edge-pass`, `hub-target-service`,
`source-group-service`); ADR-085, 090, 098, 106, 119, 120, 133, 139.
