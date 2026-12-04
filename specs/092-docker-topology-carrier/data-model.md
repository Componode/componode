# Data Model: Docker Topology Carrier

No database tables, columns, enums, or API payload entities are added. This
feature populates the spec-091 observed-topology model through Docker's
importer contract.

## Configuration scope addition

| Field | Type | Default | Validation | Meaning |
| --- | --- | --- | --- | --- |
| `importObservedTopology` | boolean | `false` | strict Zod boolean; unknown scope keys still rejected | Opts this Docker config into authoritative observed-topology emission and core write/visibility semantics |

Existing configs omit the key and therefore remain topology-off.

## Carrier subjects

| Subject | Emitted when enabled | Never emitted |
| --- | --- | --- |
| Concrete container instance (`CONTAINER` workload) | `RUNS_ON` engine; exact `ATTACHED_TO` networks; exact destination-qualified `MOUNTS` volumes | bind/tmpfs mounts, inferred networking, traffic/ports/labels |
| Swarm service aggregate instance (`CONTAINER_ORCHESTRATION`) | exact `ATTACHED_TO` service-spec networks, or `[]` when none | `RUNS_ON`, node/task placement, `MOUNTS` |
| Engine/network/volume/image/node/secret assets | none | all topology declarations |

## Target identities

| Target | Existing external identity used in `targetExternalId` |
| --- | --- |
| Docker engine component | `{sourceIdentity}` verbatim |
| Docker network component | `{sourceIdentity}::network:{scope}:{name}` |
| Docker volume component | `{sourceIdentity}::volume:{name}` |

Targets remain same-run and same-Source only under ADR-136. The importer
computes target references; the core performs authoritative resolution after
the complete yield set is known.

## Presence semantics

- `observedTopology` absent on a carrier instance: topology collection was
  disabled, unsupported, incomplete, or ambiguous; prior claims are preserved.
- `observedTopology` present: the carrier's complete supported topology for
  that instance. For Swarm services with no networks this may be `[]`.
- Concrete containers normally include at least `RUNS_ON` because the engine
  asset is always emitted in the same run.

## Persistence and visibility (inherited, unchanged)

Spec-091 typed claim tables persist current claims keyed by subject instance,
target component, Source, relation, and mount destination. Claims are visible
only while the Source is active and its currently bound config scope contains
`importObservedTopology: true`. Disabling hides but preserves rows;
disappeared subjects still reconcile away on completed authoritative runs.
