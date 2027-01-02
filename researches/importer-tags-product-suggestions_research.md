# Importer Tags and Product Suggestions Research

> **Research tracking**
> - **Status:** `awaiting-spec`
> - **Grilling:** `complete`
> - **Decisions:** [ADR-145](./adrs/ADR-145-imported-tags-for-product-suggestions.md)
> - **Implementation:** none
> - **Refreshed by:** [imported-tags review](./importer_tags_review_research.md)
> - **Superseded by:** none
> - **Next action:** `create-spec`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** Grilled 2027-01-02. ADR-145 wins where it differs: tags live in `sourceDetails.topics` (T1), `part-of` and plain `product:` are hints (T6), and unmatched pending rows are deleted (T5).

**Purpose:** Give every importer one way to hand over tags, and teach the
suggestion engine a few tag formats so it proposes better
Component → Digital Product pairs.

**Scope:** Research only — no code or schema changes. **Status: not grilled, not
ratified.** Raised while designing the
[n8n importer](./n8n-importer_research.md); applies to all importers. Reviewed
2027-01-01; OpenRouter
([research](./openrouter-importer_research.md)) added 2027-01-02.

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
one. Platform keys often contain `/` or long namespaces
(`app.kubernetes.io/part-of`), which a Componode tag cannot, so known keys are
first renamed to a short **canonical key**:

```ts
// 1. lower-case and trim; 2. rename known keys (table below);
// 3. drop owner and contact keys; 4. spaces to "-", drop other characters;
// 5. de-duplicate, at most 50 entries of 100 characters
toTopics(values: string[] | Record<string, string>): string[]
```

| Canonical key | Recognised native keys (case-insensitive) |
| --- | --- |
| `product` | `product`, `componode.product`, `app.kubernetes.io/part-of` |
| `app` | `app`, `application`, `app.kubernetes.io/name`, `com.docker.compose.project`, `org.opencontainers.image.title` |
| `team` | `team`, `businessunit`, `opsteam` |
| `env` | `env`, `environment`, `stage`, `tier` |
| (dropped) | `owner`, `createdby`, `contact`, `email`, and any value containing `@` |

Label maps can also carry sensitive or noisy values, so label-based importers
pass only the keys in this table. Existing `details.labels` and `details.tags`
stay as they are.

| Source | Native form | `details.topics` |
| --- | --- | --- |
| GitHub | topic `payments` | `payments` (unchanged) |
| n8n | tag `Finance Ops` | `finance-ops` |
| n8n | tag `product:checkout` | `product:checkout` |
| Docker | label `com.docker.compose.project=shop` | `app:shop` |
| Kubernetes, OpenShift | label `app.kubernetes.io/part-of=shop` | `product:shop` |
| Alibaba Cloud | tag `{key:"product", value:"checkout"}` | `product:checkout` |
| OpenRouter | API key tag `{key:"product", value:"checkout"}` | `product:checkout` |
| OpenRouter | API key tag `{key:"beta"}` (no value) | `beta` |

### 2.2 Rules in the engine

Parsing lives in one place, `suggestion-signals.ts`, and applies to component
tags, `details.topics` and product tags alike.

| Rule | Format | Effect |
| --- | --- | --- |
| 1. Explicit product | `product:<slug>`, `componode.product:<slug>`, `componode-product-<slug>` | Exact product-slug match, score 1.0, reason `PRODUCT_TAG_MATCH`. No partial matching |
| 2. Identity pair | `app:checkout`, `project:checkout`, `service:checkout`, `workload:checkout`, `team:payments` | Only the value is matched |
| 3. Any other pair | `env:prod`, `costcenter:55332`, `version:2` | Ignored |
| 4. Word | `finance`, `order-service` | As today |

`componode-product-<slug>` exists for sources whose tags cannot contain `:`:
GitHub topics and Proxmox VE guest tags (§5).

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
| Importers | Docker, OpenShift, Alibaba Cloud, n8n and OpenRouter write `details.topics` |
| Frontend | Show topics on component detail for every provider (today only the GitHub panel does) |
| ADRs | Amendment to ADR-113: a fourth signal and the tag formats |
| Docs, tests | §3.1 and §3.2 |

The engine change helps curated tags and GitHub topics immediately, so it can
ship before any other importer adopts the helper.

### 3.1 Documentation

| Surface | Change |
| --- | --- |
| `docs/digital-products.md` | The signals table: new reason, tag formats, changed matching |
| `docs/using-the-catalog.md` | "Tagging for suggestions" under Suggestions |
| `docs/importer-development.md` | `details.topics` and `toTopics` as the convention for new importers |
| `docs/importers/<name>.md` | GitHub, Docker, OpenShift, Alibaba Cloud, n8n, Proxmox, OpenRouter: which tags or labels are read |
| `docs/openapi.yaml`, `docs/api.md` | `PRODUCT_TAG_MATCH` in the reason enum; run `docs:api` |
| Generated docs | `docs:schema` for the CHECK change, `docs:importers` |
| `CONTEXT.md` | The suggestion entry, if tag formats become vocabulary |
| `docs/roadmap.md`, changeset | Feature entry; changeset naming `"componode"` |

### 3.2 Testing

**Unit and integration:** one case per rule in §2.2, including the noise cases in
§1; `toTopics` aliasing, dropped owner values and limits; each importer's mapping
through `validateDiscoveredAsset`; the migration accepts the new reason; decided
pairs stay decided.

**Playwright:**

- A new journey, `journeys/tag-suggestions.spec.ts`: tagged import → suggestion
  with its reason → accept; dismiss stays dismissed; `env:prod` produces nothing;
  `componode-product-<slug>` works; Viewer cannot decide.
- Tagged fixtures in the `github`, `docker-engine` and `openshift` mocks (and in
  the `alibaba`, `n8n`, `proxmox` and `openrouter` mocks when those importers
  write topics).
- Update the Suggestions row of `playwright/coverage-matrix.md`.
- Run `pnpm e2e` in `playwright/` before the PR.

## 4. Open decisions

**For the grilling and ADR sessions:** §3.1 (documentation) and §3.2 (testing)
are part of the scope to settle. An ADR or spec that drops an item should say why.

| # | Question | Recommendation | Against |
| --- | --- | --- | --- |
| T1 | `details.topics`, or a typed `tags` field on `DiscoveredAsset`? | `details.topics` | Untyped; a typo silently does nothing |
| T2 | New reason `PRODUCT_TAG_MATCH`, or reuse `TOPIC_TAG_MATCH`? | New: reviewers see why it scored 1.0 | Needs a migration |
| T3 | Fixed key lists, or configurable by an admin? | Fixed at first | Organisations have their own conventions |
| T4 | Should imported topics also be filterable? | Not here | Users may expect tags to filter |
| T5 | Applying rules 2 and 3 changes which suggestions appear. Acceptable? | Yes | Some current `PENDING` rows lose their basis and stay until decided |
| T6 | Treat `app.kubernetes.io/part-of` as an explicit product? | Yes; it is the platform's own grouping label | Its values were never meant to be Componode slugs |

## 5. Tag formats by platform

Read 2027-01-01. "Not verified" means no primary source was read for it. Limits
can differ per service within one provider.

### 5.1 Cloud providers

| Provider | Shape and limits | Case | Identifying keys in their guidance | Example |
| --- | --- | --- | --- | --- |
| AWS ([rules](https://docs.aws.amazon.com/tag-editor/latest/userguide/best-practices-and-strats.html)) | key 128, value 256; letters, numbers, spaces, `_ . : / = + - @`; 50 per resource; `aws:` reserved | Sensitive | `anycompany:application-id`, `anycompany:environment-type`, `CostCenter`, `Project` | `Environment=Production` |
| AWS myApplications ([AppRegistry](https://docs.aws.amazon.com/servicecatalog/latest/arguide/ar-user-tags.html)) | `awsApplication` tag | Sensitive | The value is an application ARN | `awsApplication=arn:aws:…` |
| Azure ([tags](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/tag-resources), [CAF](https://learn.microsoft.com/en-us/azure/cloud-adoption-framework/ready/azure-best-practices/resource-tagging)) | name 512, value 256; 50 per resource (some 15); no `< > % & \ ? /` in names | Names insensitive, values sensitive | `app`, `env`, `businessunit`, `costcenter`, `opsteam`, `criticality` | `app:catalogsearch1` |
| Google Cloud labels ([overview](https://docs.cloud.google.com/resource-manager/docs/labels-overview)) | 63 and 63; 64 per resource | Lower-case only | Examples `environment`, `team`, `service`, `costcenter` | `team:shopping-cart` |
| Google Cloud tags ([overview](https://docs.cloud.google.com/resource-manager/docs/tags/tags-overview)) | Key and value are separate managed resources | Not verified | `environment` | `environment/production` |
| Alibaba Cloud ([limits](https://help.aliyun.com/en/resource-management/product-overview/limits)) | 20 per resource; key up to 128 (some services 64); no `aliyun` or `acs:` prefix | Sensitive on OSS | None prescribed | `product=checkout` |
| Oracle Cloud ([tagging](https://docs.oracle.com/en-us/iaas/Content/Tagging/Concepts/taggingoverview.htm)) | Free-form `key=value` (10) and defined `namespace.key=value` (64) | Keys insensitive | `CostCenter`, `Project` in examples | `Operations.CostCenter=42` |
| DigitalOcean ([API](https://docs.digitalocean.com/reference/api/reference/tags/)) | Plain strings, 255; letters, numbers, `:`, `-`, `_`; no dots | First spelling is canonical | None prescribed | `product:checkout` |

### 5.2 Containers and orchestration

| Platform | Shape and limits | Identifying keys | Example |
| --- | --- | --- | --- |
| Kubernetes ([labels](https://kubernetes.io/docs/concepts/overview/working-with-objects/labels/), [recommended](https://kubernetes.io/docs/concepts/overview/working-with-objects/common-labels/)) | `[prefix/]name=value`; name and value 63, prefix 253; `kubernetes.io/` reserved | `app.kubernetes.io/name`, `instance`, `version`, `component`, `part-of`, `managed-by` | `app.kubernetes.io/part-of=wordpress` |
| OpenShift ([topology](https://docs.redhat.com/ko/documentation/openshift_container_platform/4.15/html/building_applications/odc-labels-and-annotations-used-for-topology-view_viewing-application-composition-using-topology-view)) | Kubernetes rules | `app.kubernetes.io/part-of` groups; `app.openshift.io/runtime` picks an icon; annotation `app.openshift.io/connects-to` declares connections | `app.openshift.io/runtime=nodejs` |
| Docker ([labels](https://docs.docker.com/engine/manage-resources/labels/)) | `key=value`; reverse-DNS advised; `com.docker.*` reserved | Compose sets `com.docker.compose.project` and `.service` | `com.example.team=payments` |
| OCI images ([annotations](https://github.com/opencontainers/image-spec/blob/main/annotations.md)) | String map | `org.opencontainers.image.title`, `vendor`, `authors`, `version`, `source` | `org.opencontainers.image.title=checkout` |

`app.openshift.io/connects-to` describes dependencies, not tags. It is a
candidate for declared edges in the OpenShift importer, separately from this
proposal.

### 5.3 Hypervisors and private cloud

| Platform | Shape and limits | Identifying keys | Example |
| --- | --- | --- | --- |
| VMware vSphere ([tagging API](https://developer.broadcom.com/xapis/vsphere-automation-api/9.0/data-structures/Vcenter%20Tagging%20Categories%20Info/)) | Tags live in categories with `SINGLE` or `MULTIPLE` cardinality; name limits not verified | None; organisations define categories | category `product`, tag `checkout` → `product:checkout` |
| Proxmox VE ([docs](https://pve.proxmox.com/pve-docs/chapter-pve-gui.html), [format patch](https://pve.proxmox.com/pipermail/pve-devel/2019-October/039346.html)) | Plain strings; letters, digits, `_ - + .`; **no `:`** (developer list and forum, not official docs) | None | `componode-product-checkout` |
| Nutanix Prism ([v4 API](https://www.nutanix.com/tech-center/blog/nutanix-prism-categories-v4-api-workflows-documentation)) | Categories are `key:value` pairs | `Environment`, `AppTier` appear in secondary sources; system categories not verified | `Environment:Production` |
| Hyper-V, SCVMM | Not verified | — | — |

### 5.4 Other infrastructure and development services

| Service | Shape and limits | Example |
| --- | --- | --- |
| HashiCorp Consul ([service config](https://developer.hashicorp.com/consul/docs/services/configuration/services-configuration-reference)) | `tags`: opaque strings; `meta`: up to 64 pairs, key 128, value 512 | `meta: {product: "checkout"}` |
| GitHub ([topics](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics)) | Lower-case letters, numbers, hyphens; 50 characters; 20 per repository | `componode-product-checkout` |
| GitLab ([topics](https://docs.gitlab.com/user/project/project_topics/)) | Plain strings; limits not verified | `payments` |
| n8n (observed on 3.7.9) | Plain names on workflows | `product:checkout` |
| Terraform `default_tags` | Not verified; it writes the target provider's tags | — |

### 5.5 AI gateways

| Service | Shape and limits | Case | Example |
| --- | --- | --- | --- |
| OpenRouter API keys ([OpenAPI](https://openrouter.ai/openapi.json), read 2027-01-02) | `{key, value?}`; at most 5 per key, each tag key once; key 1-32 of letters, numbers, spaces, `- _ . /`; value 1-64, may also contain `:`; the plan limits distinct keys and values | Insensitive | `product=checkout` |

Observed on a personal account: free-form tags were accepted with no prior
definitions, and analytics reports them as `key:value`. The tags sit on the API
key, not on models. Organisation tag policies were not tested. A
`componode-component-id` tag is an identity override, not a topic; the helper
should drop it.

### 5.6 What this means for the design

1. **Both shapes are common.** Clouds, Kubernetes, Docker, vSphere and Nutanix
   use pairs; GitHub, GitLab, Proxmox, DigitalOcean, Consul and n8n use plain
   strings. One list of words and `key:value` pairs covers both.
2. **There is no shared key for "product".** AWS, Azure and Kubernetes each use
   their own, so the alias table in §2.1 is required.
3. **Not every source can write `:`**, so the hyphen form is required.
4. **Case varies**, so matching is lower-case. This can merge two AWS tags that
   differ only in case.
5. **Most keys are not about identity** (cost centre, owner, version), so rule 3
   ignores unknown keys, and owner values never leave the importer.
6. **Some values are identifiers, not names** (`awsApplication` is an ARN). A
   future AWS importer would need to resolve the application's name first.
7. The AWS and Azure importers are scaffolds today, and no Google, Oracle,
   DigitalOcean, vSphere, Nutanix or Consul importer exists. Their rows guide
   future work.
