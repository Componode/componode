# Research: Docker Topology Carrier

## Decision 1: Admission matrix

**Decision**: Concrete container instances are topology carriers for exactly
three fact families: engine placement (`RUNS_ON`), actual network attachments
(`ATTACHED_TO`), and actual Docker volume mounts (`MOUNTS`). Swarm service
aggregate instances are carriers only for explicit service-spec network
attachments (`ATTACHED_TO`).

**Rationale**: These are the Docker facts already exposed by authoritative
container inspect and service specification data and already representable as
same-run Components. They match ADR-136's explicit-provider-fact threshold.

**Alternatives considered**: per-task Swarm placement, service `RUNS_ON`,
service `MOUNTS`, node placement, network attachability, ports/traffic, and
container-to-container network namespaces were rejected because current
inventory does not authoritatively support them or they are inference.

## Decision 2: Network exactness

**Decision**: Build a same-run resolver from the already-required network
inspect inventory. Resolve references by provider network ID first, then by
exact key-as-ID, then by name only when exactly one inspected network has
that name. Never guess scope. Any missing or ambiguous genuine reference
makes that subject omit `observedTopology` entirely.

**Rationale**: Network component identity is scope-qualified
(`network:{scope}:{name}`), while container keys and Swarm targets may be
names or IDs. Provider ID matching is exact; unique-name matching is safe
only when unambiguous.

**Alternatives considered**: lexical name mapping (ambiguous across local and
swarm scopes), changing network component identity to IDs (breaks ADR-121
A4 identities), and partial emission (violates ADR-136 fail-closed semantics).

## Decision 3: Network inventory timing

**Decision**: When `importObservedTopology` is enabled, network list and
inspect data are loaded before carrier assets are emitted and cached for the
existing infrastructure phase. When disabled, existing call/yield ordering
remains unchanged.

**Rationale**: Topology declarations must be attached to instances before
yield, while target assets may be yielded later because core resolution uses
the completed run's external-ID map. Caching avoids duplicate Docker calls.

**Alternatives considered**: always reordering inventory for disabled runs
(rejected as unnecessary behavioral change), duplicating network calls
(wasteful), and using network `Containers` reverse attachments as evidence
(not subject-authoritative and potentially stale).

## Decision 4: Special network states

**Decision**: The special `none` network is treated as absence of external
network attachment and never gains a claim. Host/default/user-defined network
attachments may be emitted only when the attachment resolves exactly to a
same-run inventoried network component. Shared container network namespaces
produce no inferred claim.

**Rationale**: `none` is explicitly negative networking state. Other network
modes are admissible only when Docker models them as exact network objects;
otherwise the initial relation model cannot represent them faithfully.

## Decision 5: Volume admission

**Decision**: Emit `MOUNTS` only for actual container mount entries with
`Type === "volume"`, a non-empty provider-reported volume `Name`, and a
non-empty container `Destination`. The target external ID is the existing
`{sourceIdentity}::volume:{name}` identity. Provider-generated anonymous
volume names are admissible because they are stable Docker object identities;
human-named and provider-generated volumes cannot be reliably distinguished
from inspect output.

**Rationale**: This captures persistent Docker-managed storage while keeping
raw host paths and driver internals out of scope.

**Alternatives considered**: attempting to exclude anonymous volumes
(unreliable), including bind/tmpfs mounts (no stable catalog target and host
paths are sensitive), and using volume `RefCount` as evidence (not subject
instance evidence).

## Decision 6: Core/backend surface

**Decision**: No core, migration, API, OpenAPI endpoint, agent protocol, or
topology-pass change is needed. Docker's schema declares the already-ratified
scope key `importObservedTopology`; spec-091 Hub and remote completion paths
already consume it generically.

**Rationale**: The carrier is an adopter of the core contract, not a new
persistence or read model.

## Decision 7: Configuration UX

**Decision**: The schema-driven ordinary importer create/edit form is the
configuration surface. The guided Docker setup remains a minimal connection
wizard; the guide documents enabling topology afterward.

**Rationale**: The existing form renders boolean schema fields with labels
and descriptions automatically. Adding topology to the minimal guided flow
would expand that wizard beyond its established scope without improving
rollout safety.

## Decision 8: Durable decision record

**Decision**: ADR-121 gains a spec-092 amendment recording the opt-in,
admission matrix, resolver exactness, exclusions, minimization, and executor
parity. ADR-136's core model is unchanged.

**Rationale**: Docker emission semantics are a durable importer contract
surface owned by ADR-121; ADR-136 already owns the provider-neutral core.
