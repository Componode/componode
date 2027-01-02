# ADR-136 — Observed Component Topology

> **Status:** Ratified (2026-12-04)
> **Spec:** `specs/091-observed-topology-core` (core slice)
> **Amends:** ADR-048, ADR-057, ADR-103, ADR-121, ADR-128

## Context

The catalog has curated Component dependency edges and importer-declared causal edges, but no factual model for provider-reported instance topology: which workload instance runs on an engine, attaches to a network, or mounts storage. These facts are operational evidence, not human meaning, causal dependency, Product composition, impact analysis, or Product health.

## Decision

1. **Observed Component Topology is factual, provider-reported, instance-scoped evidence.** The subject is a `ComponentInstance`; the target is a logical `Component`. Initial relations are exactly `RUNS_ON`, `ATTACHED_TO`, and `MOUNTS`.
2. **Admission is fail-closed.** Only explicit provider-reported configuration or state with stable provider-native identity is admitted. Inferred traffic, weak evidence, confidence scores, and name-only guessing are not represented in v1.
3. **The importer contract is optional and presence-sensitive.** `DiscoveredAssetInstance.observedTopology` present — including `[]` — is authoritative for that instance; absent preserves prior claims. `MOUNTS` carries a required `destination` qualifier.
4. **Targets resolve same-run and same-Source only.** Unresolved genuine targets make that subject's set incomplete and prevent partial replacement. Exact duplicates collapse; self-references drop; malformed payloads fail contract validation for that asset.
5. **Persistence uses typed per-relation claim tables**, never the curated/importer-declared component-edge junctions or a polymorphic edge table. Source is part of claim identity. Rows carry latest run, creation, and last-observed provenance and represent current state only.
6. **Reconciliation is per subject instance and completed-run-only.** Re-reporting refreshes provenance; absent claims retire; empty authoritative sets clear; failed/cancelled/interrupted/partial runs write and retire nothing. Claims for subject instances that disappear from authoritative inventories delete even when hidden or disabled.
7. **Visibility is reversible and current-binding-based.** Claims are visible only while the reporting Source is not retired and its currently bound config enables `importObservedTopology`. Disabling or unbinding hides but preserves rows. Insert/refresh/replacement writes require the running config opt-in; disappearance reconciliation still applies.
8. **Reads are dedicated, one-hop, and bounded.** Forward reads expose topology of instances belonging to a Component; reverse reads expose instances targeting a Component. Reverse fan-out is paginated. Exact visible corroboration may group only when all independent provenance remains available. `RETIRED` targets and `GONE` subjects are default-excluded.
9. **No v1 topology history, suppression, cycle checks, alerts, recursive traversal, or Product-health effects.** Component inspection UI, Product Supporting-infrastructure UI, Docker emission, and Docker configuration UX are later specifications.

## Amendment 1 — Component topology inspection (spec 093)

Component detail gains a canonical read-only **Topology** tab for the
bounded one-hop read in decision 8. The tab presents evidence in a
server-paginated table rather than a graph because the meaningful
dimensions are rows, exact provenance, destination qualifiers, visibility,
and high fan-out. Forward **Instance topology** remains the deterministic
initial direction; reverse **Observed workloads** shows workload instances
targeting the focused Component. The read response additively carries the
subject instance's owning Component reference so reverse rows can identify
and navigate owners without per-row lookups.

The UI preserves the factual boundary: relation copy is exactly factual
placement/attachment/mount wording; hidden rows are disclosed only by
count; empty reads mean no visible rows, not proven absence in external
reality; gone instances require explicit inclusion and remain labeled; and
exact corroboration remains one logical row with every independent
Source/run provenance entry expandable. The surface has no authoring,
suppression, traversal, dependency, impact-analysis, Product composition,
or Product-health affordance. This amendment changes presentation only —
not claim persistence, admission, reconciliation, visibility, relations,
or Product semantics.

## Amendment 2 — Product supporting-infrastructure UI (spec 094)

Product detail may aggregate the factual observed-topology read into the
existing **Components** tab as progressive disclosure, but it must not
create a second topology truth. A dedicated authenticated Product summary
read reports only compact affordance metadata over exactly the reachable
Component set already used by Product detail — direct Components, current
members of depended ComponentGroups, and inherited Components through
composed child Products, deduplicated across paths. `CONSUMES_FROM` remains
a platform consumption relation and never expands platform internals.

The per-row count is distinct visible non-retired target Components across
`RUNS_ON`, `ATTACHED_TO`, and `MOUNTS`, never claims, instances,
destinations, or provenance rows. Hidden evidence is count-only and uses
the same current Source/config visibility boundary as the canonical detail
read. Expansion reuses the forward one-hop Component observed-topology read;
no Product-specific row endpoint, recursive traversal, write path,
suppression, impact analysis, composition change, or health rollup is
introduced. Copy remains factual placement/attachment/mount language, empty
means no visible reported rows rather than proven external absence, and
gone-subject inclusion is explicit and surface-wide.

## Amendment 3 — OpenShift carrier (spec 099)

`importer-openshift` becomes the second production carrier after Docker, behind
the per-configuration `importObservedTopology` opt-in (default `false`, the
same scope key the backend already reads for write gating and visibility).
The relation set is unchanged — still exactly `RUNS_ON`, `ATTACHED_TO`, and
`MOUNTS`.

**`ATTACHED_TO` may target a `NETWORK` Route component.** For an OpenShift
workload aggregate instance (subject), a claim to a Route component (target)
means the workload is *currently reached through that Route* as the cluster
itself defines it: Route backend → Service label selector → running pod →
owning workload (owner references). It is provider-reported placement-style
evidence, not a dependency, exposure policy, impact claim, Product
composition, or Product health input, and it reuses the existing Component
Topology tab and Product Supporting-infrastructure disclosure unchanged (the
Route's reverse read lists the workloads behind it). No new relation kind,
table, read endpoint, or UI surface is introduced.

Admission stays fail-closed: weight-zero backends, selector-less or
`ExternalName` Services, finished or terminating pods, and pods that do not
resolve to an imported workload contribute nothing; a Project whose Services,
pods, or controllers cannot be read completely emits no authoritative set, so
prior claims are preserved. A workload no Route reaches (including one scaled
to zero) reports an authoritative empty set. Details and the failure policy
are ratified in ADR-138 Amendment 4.

**Amended by**: ADR-138 Amendment 4.

## Amendment 4 — OpenShift storage mounts and placement (spec 101)

`importer-openshift` reports the two remaining relations under the same
`importObservedTopology` opt-in. The relation set is unchanged.

**`MOUNTS` may target a `STORAGE` PersistentVolumeClaim component.** For an
OpenShift workload aggregate instance, a claim to a PVC component means one of
its live pods currently mounts that claim; `destination` is the container mount
path. Targets are the claims yielded for the same Project in the same run; a
mounted claim that cannot be resolved there makes that workload's set
incomplete, so it is omitted and prior claims are preserved (decision 4).

**`RUNS_ON` may target the `CONTAINER_ORCHESTRATION` Cluster component.** It
means the workload is defined on, and was discovered from, that cluster.
Placement is cluster-level; nodes are not Components. Because it is always
present for a fully-read Project, an authoritative set is never empty.

Both are provider-reported evidence, not dependency, impact, Product
composition or health input, and they reuse the existing Topology tab and Product
Supporting-infrastructure disclosure unchanged. Details and the failure
policy are ratified in ADR-138 Amendment 6.

**Amended by**: ADR-138 Amendment 6.

## Amendments to earlier ADRs

- **ADR-048** — observed topology uses typed per-relation claim tables consistent with the typed-persistence doctrine; it is not a polymorphic edge graph.
- **ADR-057** — `DiscoveredAssetInstance` gains optional presence-sensitive `observedTopology` as factual evidence alongside `bomEntries`, distinct from `relationships[]`.
- **ADR-103** — future topology UX must honestly represent hidden, empty, and unavailable states; the core slice ships no UI.
- **ADR-121** — Docker is the intended first carrier; emission and configuration UX remain outside the core slice.
- **ADR-128** — the typed Component Relationships read does not absorb observed topology; topology has a dedicated instance-scoped read contract.

## Consequences

- Core imports gain a generic provider-neutral seam before any production importer emits topology.
- Hub and remote-agent completion paths must apply identical write semantics.
- Later carrier and UI specs can rely on stable provenance, reconciliation, visibility, and read behavior without re-opening the domain model.

## Amendment 5 — Infrastructure lens (2027-01-02, ADR-143)

Observed topology may also be shown as a separate, read-only lens of the shared
map. Claims, visibility, factual wording and the separation from dependency,
impact and health are unchanged. The evidence table remains the detailed view.

---

**Amended by ADR-143**: see Amendment 5 and [ADR-143](./ADR-143-shared-map-and-potential-exposure.md).
