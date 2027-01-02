---
title: Using the catalog
description: "A tour of the app: factual vs. meaning layers and curation workflows."
---

# Using the catalog

A tour of what each part of the app does, and the mental model behind it.
If a term is unfamiliar, the [vocabulary](./vocabulary) defines it — and
[Digital Products in depth](./digital-products) walks through worked
examples.

## The two layers

Everything in Componode belongs to one of two layers:

- **Factual layer** — what _exists_, imported by importers: Components and
  their Instances. Importers report; the core upserts, deduplicates, and
  reconciles. You mostly _read_ this layer.
- **Meaning layer** — what it _means_, curated by humans: Digital Products,
  composition edges, ownership, groups. You mostly _write_ this layer.

The app mirrors this split: **Sources** (importers, runs, agents, sources)
feeds the factual layer, and **Catalog** (products, components, groups,
suggestions) is where meaning gets built on top.

## Dashboard

**Dashboard** (`/`) — the landing view after sign-in. Every role sees the same
three panels, each loading and failing on its own:

1. **Needs attention** — what is broken or overdue, and which Digital Products
   it affects. One row per affected item, with its failure count, latest time
   and owner. The dashboard shows the first 10 and the true total; **View all**
   opens the full worklist at `/attention`, where you can search, sort and
   filter by kind.
2. **Catalog gaps** — how many records have an owner, a description and wired
   dependencies, shown as "n of d" ("no eligible records" when there is nothing
   to count), and how old imported data is. Each freshness count opens the
   matching filtered list.
3. **Inventory** — products, components, instances, libraries, `GONE`
   instances, active importers and importer issues, with this-week deltas and
   the instance status distribution.

Each total counts the same records as the list it links to: retired products
are left out; the component total leaves out libraries (counted on their own)
and components whose instances are all `GONE`; the instance total leaves out
`GONE` instances (also counted on their own). Instance figures are not links,
because there is no instance list. ADMIN also sees **Recent activity**, the
audit tail.

![The dashboard: attention worklist, catalog gaps, and inventory totals](./assets/dashboard.png)

### What raises attention

- An importer whose latest runs failed, until a newer run completes.
- An importer whose data is stale (see below) and has no failed-run row.
- A Digital Product with health `ERROR`, or a Component with `ERROR` or `GONE`
  instances.
- A changed TLS certificate, until you open its Certificate Component and
  choose **Acknowledge** (see the
  [Web URL importer](./importers/web-url.md#tls-certificate-tracking)).
  OpenShift Routes that declare their own certificate appear the same way when
  the importer's `trackRouteCertificates` option is on (see
  [OpenShift](./importers/openshift.md#optional-route-tls-certificates)); their
  trust shows as "not assessed", and a Route that stops declaring a certificate
  is reported as "Certificate no longer declared".
- A Digital Product or Component past its `sunsetAt`.
- A credential expiring within 30 days, and an offline Import Agent that still
  has importers bound to it. Both are shown to ADMIN only.

### Freshness

Each importer Source, and each importer config, shows how current its imported
data is. Freshness is judged against the schedule and never changes health.

| State | Meaning |
| --- | --- |
| Fresh | The schedule has not yet passed twice since the last completed run. |
| Stale | Two scheduled times have passed since the last completed run. |
| Unscheduled | Manual or paused; the age is shown and it is never called stale. |
| Never imported | No run has completed. |
| Unmonitored | The Source has no importer config. |

A failed run does not refresh a Source. Filter `/sources` or `/importers` by
freshness to find them.

## Catalog

**Products** (`/products`) — the curated hierarchy. A Digital Product has a
type (`BUSINESS_CAPABILITY`, `PLATFORM`, `CUSTOMER_FACING`), an owner (Line
of Business, Team, Person), and edges:

- `COMPOSES` — product → product ("parent is composed of child"). A DAG;
  cycles are rejected at write time.
- `CONSUMES_FROM` — product → `PLATFORM` product ("consumes this shared
  platform").
- `DEPENDS_ON` — product → component **or** component group.

![The products list with type, owner, criticality, health, and completeness columns](./assets/products.png)

The product detail's dedicated **Map** tab opens a read-only, one-hop
topology: products that compose or consume this one, products it composes or
consumes from, and the components and groups it depends on — each in its own
labeled lane with `+N` expansion and an inspect panel. Components reached
through a group stay inside the group node. The **Dependencies** tab keeps
list-form edge authoring, consumers, and suggested relationships.

The **Packages** tab aggregates the bill of materials across every component
the product depends on — direct edges, group members, and components inherited
through composed products — into one inventory: one row per package
(version-free purl) with ecosystem, versions in use, and how many of the
product's components report it. A **declared** marker shows packages the
product already `DEPENDS_ON` as a library; expand a row for the attributed
consumers (direct, via group, or inherited through a named child product) and
a deep link to each component's BOM. A coverage line shows how many reachable
components report package data at all. Inventory only — Componode does not
scan packages for vulnerabilities.

![The product Map tab: one-hop topology lanes around a product](./assets/product-map.png)

New to the model? Start with [Digital Products in depth](./digital-products).

**Components** (`/components`) — imported assets: repositories, workloads,
databases, endpoints. Each has a controlled `category` + `provider` and a
free-form `resourceType` (e.g. `ec2:instance`). Retired components are
hidden by default; use the filters to include them. `LIBRARY` components —
packages promoted from the bill of materials — are also hidden by default;
**Show libraries** reveals them and the Provider filter groups platform
providers separately from package registries.

![The components list with category, provider, resource type, health, and instance counts](./assets/components.png)

**Component Instances** — inside a component's detail page. One component
has many instances, one per environment (`DEV` … `PRODUCTION`), each with
operational status (`RUNNING`/`STOPPED`/`ERROR`/`GONE`). A resource that
disappears from the source becomes `GONE` — it's marked, not deleted. A
manually created `ACTIVE` Component with no instances offers **Add first
instance** from its URL checks card — a focused recovery path that saves
one environment without creating a second Component. The environment an
importer reports can be overridden per instance with the pencil on the
Instances table: the override survives later import runs (the reported
value keeps refreshing underneath and shows as provenance in the edit
dialog), and **Reset to reported** returns the instance to following the
importer. Product health uses the overridden environment too. URL checks
themselves are declared on a Web/API ImporterConfig and materialize on
import runs; the card is read-only and links to the owning configuration.

![A component detail page: instances per environment and the URL checks card](./assets/component-detail.png)

**Component Relationships** — the component detail's **Relationships** tab
is a read-only, one-hop view of everything stored about a component: typed
Component relations in both directions (`DEPENDS_ON`, `SOURCES_FROM`,
`EXPOSES`), Products that depend on it — directly or *via* a named
ComponentGroup — and its instances nested with environment and status.
Lanes show four entries with `+N` expansion; nodes are keyboard-operable
(Enter/Space to inspect, Escape to clear). Empty lanes are honest empty
states, not errors — the view never infers relations.

![The component Relationships tab: product dependents and instances around one component](./assets/component-relationships.png)

**Observed topology** — the component detail's **Topology** tab is a
read-only, one-hop view of provider-reported instance facts (`RUNS_ON`,
`ATTACHED_TO`, `MOUNTS`) stored separately from curated relationships.
**Instance topology** shows what this component's own instances run on,
attach to, or mount; **Observed workloads** reverses the question for an
infrastructure component and lists the workload instances observed
targeting it, with a link back to each owning component. Rows preserve the
instance, factual relation wording, exact mount destination, freshness,
and expandable per-Source/import-run provenance; exact corroboration stays
grouped as one logical fact. Hidden evidence is disclosed only as a count,
empty reads say no visible topology was reported rather than claiming the
external reality, and `GONE` instances stay excluded until **Include gone**
is selected. These observations are evidence, not causal dependencies,
impact analysis, Product composition, or Product health.

**Product supporting infrastructure** — a Product detail's **Components**
tab adds a compact read-only Supporting infrastructure summary and one
collapsed affordance per reachable Component. The Product boundary is the
same set already shown on that tab: direct Components, current members of
depended ComponentGroups, and Components inherited through composed child
Products, deduplicated with visible `Direct` / `Group` / `Inherited`
attribution. Platform internals reached only through `CONSUMES_FROM` are
not expanded. Expanding a row lazily opens the canonical forward observed
topology for that Component: factual `runs on`, `attached to`, and
destination-qualified `mounts` rows with instance attribution, target
links, freshness, provenance, and server-backed pagination. Counts are
distinct visible target Components, not raw claims. Hidden evidence remains
count-only, empty states do not prove external absence, and gone subjects
require the surface-level **Include gone** control. These facts are not
Product health, curated dependencies, composition, or impact analysis.

**Component Groups** (`/component-groups`) — human-declared equivalences:
"these three imported things are the same logical component," plus
system-provisioned **auto-managed groups**. A component can belong to
several groups at once: importers that declare the capability (e.g.
Docker) maintain one group per source for exclusively reported
components, and — for Docker — one group per Compose project and Swarm
stack so an application's workloads, networks, and volumes arrive
pre-grouped. Auto-managed groups derive their lifecycle from member
activity — you can rename them, but lifecycle edits and deletion are
rejected (`GROUP_AUTO_MANAGED`); retire the group through its source
instead. Human group assignments never remove auto-managed memberships,
and auto passes never touch memberships in groups they don't own.
Products can depend on a group instead of a single component.

![Component groups: human-declared equivalences across imported assets](./assets/component-groups.png)

**Packages** (`/packages`) — the workspace where-used read over the bill
of materials. One row per package (normalized, version-free purl) with its
ecosystem, top-five versions, and component count; expand a row for the
paginated list of components reporting it (component, version, scope,
direct/transitive, last reported), or click a version chip to filter by
that version. Search covers package names and purls (`/packages?q=`),
and the component detail's Packages tab offers "See where it's used" on
each row to deep-link here. The **In catalog** column and filter show
whether a package already maps to a catalog component; **Add to catalog**
promotes a package to a `LIBRARY` component (one per version-free purl
identity) — or **Link** resolves it onto an existing component — either
wiring every consumer's dependency edge or staging suggestions for review.
Inventory only — Componode does not scan packages for vulnerabilities.

**Suggestions** (`/suggestions`) — the staged edge queue. The server
proposes `DEPENDS_ON` candidates from import data; a human accepts or
dismisses each one. Nothing is ever auto-wired — decided pairs are
terminal. The **Dependencies** segment lists component→library candidates
staged from BOM package matches, grouped per library — exact package
matches can be bulk-accepted; name and slug matches are reviewed one by
one.

![The Suggestions queue — pending staged edges awaiting a human decision](./assets/suggestions.png)

## Sources

**Importers** (`/importers`) — one config per source you want to pull from:
importer type + credential + scope fields. Runs execute in the background
with phases, errors, and a result summary. Every role can browse importers and
their runs. EDITOR and ADMIN can start and cancel runs; only ADMIN can add,
configure, enable or pause an importer. Credential names, Import Agent names and
the detailed text of a failed run are shown to ADMIN only — other roles see a
general reason such as "Credential problem". See the
[importers overview](./importers/) for what each one discovers.

![Importer configs with run history sparklines, schedules, and Run now actions](./assets/importers.png)

**Import Agents** (`/agents`, admin) — remote runtimes that run importers
inside networks the hub can't reach. See [Import Agents](./import-agents).
Target-capable importers (Docker) can also run on the hub against **managed
targets** — allowlisted connection profiles admins maintain under
Administration; a disabled target blocks new runs without deleting it.

![Import agents: enrolled remote runtimes reporting to the hub](./assets/agents.png)

**Sources** (`/sources`) — provenance records: which importer source each
component/instance membership came from, and its monitoring state. This is
what makes reconciliation source-scoped — deleting a config stops
monitoring instead of erasing history.

![Importer sources: provider identity, bound config, monitoring status, and owned counts](./assets/sources.png)

## Organization

**Lines of Business, Teams, People** (`/lobs`, `/teams`, `/users`) — the
ownership entities products and groups reference. People double as login
accounts with roles; see [Credentials & access](./credentials-and-access).

![Lines of Business: the top-level ownership grouping](./assets/lobs.png)

![Teams: ownership entities products and component groups reference](./assets/teams.png)

## Administration

Management screens live under **Administration** — most are admin-only:
**Users** (people, roles, activation), **Credentials** (the
[encrypted secret store](./credentials-and-access)), **Targets**
(Hub-managed Docker connection profiles and OpenShift cluster API addresses,
listed together and filterable by kind), **Activity**,
and **Settings** (workspace, authentication, session policy, appearance,
notifications). **Sessions** lists your own sign-ins and lets you revoke
them.

**Activity** (`/activity`) — the immutable audit feed: every change to
curated entities, every sign-in, and every import, with actor and
timestamp. Retained for one year.

![The Activity feed: an immutable audit log of changes, sign-ins, and imports](./assets/activity.png)

## Common workflows

- **Bootstrap an existing inventory** — Products → Import accepts a
  YAML/JSON file describing your current application landscape, so you
  don't wire the catalog from zero.
- **Promote a component to a platform product** — a guided flow on the
  component page for "this building block is actually a shared product."
- **Review coverage** — the dashboard summarizes how much of the factual
  layer is wired into products, plus worklist filters for gaps and
  sunset-overdue items.
- **Retire, don't delete** — retiring is the reversible default
  (`ACTIVE → RETIRED`); hard delete exists only for products with no
  edges.
