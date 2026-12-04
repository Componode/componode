# Feature Specification: Docker Topology Carrier — opt-in Docker observed-topology emission

**Feature Branch**: `092-docker-topology-carrier`

**Created**: 2026-12-04

**Status**: Shipped

**Input**: User description: "docker-topology-carrier — Docker becomes the first observed-topology carrier by adding an opt-in `importObservedTopology` configuration and emitting explicit engine placement, real network attachments, named-volume mounts, and limited Swarm service network attachments while excluding inferred or unsupported Docker facts."

## Overview

Componode now has the Observed Component Topology core, but no production importer reports topology into it. Docker is the intended first carrier because the Engine API already returns explicit placement, network attachment, and volume mount facts for the inventory Docker already collects.

This feature makes the Docker importer a topology carrier behind a per-configuration opt-in. When enabled, concrete container instances report their engine placement, their actual Docker network attachments, and their Docker volume mounts. Swarm service aggregate instances report only their explicitly declared service-network attachments. The feature does not infer topology from traffic, ports, labels,Compose membership, network attachment lists, or host paths; does not add unsupported Swarm placement or mount claims; and does not change the core topology model, read API, or topology UI.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Operators opt in per Docker configuration and receive truthful container topology (Priority: P1)

An administrator enables observed topology for one Docker importer configuration. On subsequent completed runs, each concrete container instance contributes current facts showing which Docker engine it is placed on, which Docker networks it is attached to, and which Docker volumes it mounts. Other Docker configurations remain unchanged unless their administrators explicitly enable the same option.

**Why this priority**: This is the primary user value: trustworthy infrastructure topology for real container workloads without forcing the feature on every existing installation.

**Independent Test**: Run representative Docker importer fixtures with the option off and on, covering standalone containers, Compose services, multiple networks, multiple volumes, repeated runs, and disabled configurations. Value delivered: correct topology claims for container instances with safe per-configuration rollout.

**Acceptance Scenarios**:

1. **Given** a new or existing Docker configuration without the opt-in enabled, **When** a completed inventory runs, **Then** container instances omit authoritative topology and the run creates no new observed-topology writes while ordinary Docker inventory behavior remains unchanged.
2. **Given** the opt-in enabled and a container inspected on an engine with one attached network and one volume mounted at a destination, **When** the completed run is processed, **Then** that container instance yields topology entries for engine placement, network attachment, and volume mount with the exact mount destination.
3. **Given** a container attached to several networks and mounting the same volume at two destinations, **When** topology is emitted, **Then** each distinct network attachment and each distinct mount destination remains distinguishable.
4. **Given** an unchanged container reported again by the same Source, **When** a later completed run finishes, **Then** its unchanged topology is re-reported so the core refreshes last-observed provenance without duplicating claims.
5. **Given** an enabled configuration whose container topology changes externally, **When** a later completed run finishes, **Then** the instance reports the new complete topology set so the core replaces only that instance's prior claims.
6. **Given** a configuration disabled after claims already exist, **When** later runs complete, **Then** instances omit authoritative topology again, writes stop, and existing rows follow the core's hidden-but-preserved visibility semantics rather than being erased merely because the option changed.

---

### User Story 2 - Unsupported, ambiguous, sensitive, or inferred Docker evidence never becomes topology (Priority: P1)

An operator inspecting Docker topology can trust that every claim came from explicit provider-reported container or service state and resolved to infrastructure inventory from the same run and Source. Facts Docker does not authoritatively support — or facts whose raw representation is sensitive — are absent rather than guessed.

**Why this priority**: The topology program's credibility depends on fail-closed admission. A small accurate graph is more valuable than a richer graph contaminated by inference or host-layout leakage.

**Independent Test**: Exercise fixtures containing bind mounts, tmpfs mounts, anonymous and named Docker volumes, published ports, container links or aliases, network modes, ambiguous network references, cross-run infrastructure, and Compose labels. Value delivered: only supported explicit facts are emitted, with no raw host paths or inferred relationships.

**Acceptance Scenarios**:

1. **Given** a container with bind or tmpfs mounts, **When** topology is emitted, **Then** no mount claims are created for those entries and no raw host source path is read or emitted for topology.
2. **Given** a container with a Docker volume mount whose volume has a stable provider-reported volume name, **When** the volume is present in the same run's inventory, **Then** a mount claim is emitted regardless of whether the volume name was human-chosen or provider-generated.
3. **Given** published ports, network aliases, Compose labels, or observed traffic-like hints, **When** topology is emitted, **Then** they produce no attachments, dependencies, or other topology claims.
4. **Given** a container using the special `none` network mode or sharing another container's network namespace, **When** topology is emitted, **Then** no network attachment is invented for that unsupported or negative networking state.
5. **Given** a genuine network or volume reference that cannot be resolved exactly to the same run's inventoried target without guessing scope or identity, **When** topology is emitted, **Then** that instance does not contribute a partial authoritative topology set and its prior claims are preserved.
6. **Given** a matching network or volume Component already exists from an earlier run or another Source but is absent from the current run, **When** target references resolve, **Then** it is not used as a topology target.

---

### User Story 3 - Swarm service network attachments are represented within explicit limits (Priority: P2)

An operator using Swarm can see which inventoried networks a logical service is explicitly attached to, while understanding that this is service-spec attachment evidence rather than per-task placement. The importer does not pretend to know which node runs each task and does not create service engine-placement or storage claims that the current inventory cannot support.

**Why this priority**: Swarm network attachments are valuable and explicit, but overclaiming placement or mounts would violate the factual evidence model. This story captures the deliberately limited Swarm slice.

**Independent Test**: Run manager fixtures with services attached to zero, one, and multiple resolvable networks; services whose network references are names or IDs; and services with mounts, secrets, configs, changing task counts, and multiple nodes. Value delivered: correct service-to-network topology without unsupported Swarm claims.

**Acceptance Scenarios**:

1. **Given** the opt-in enabled and a Swarm service whose service specification explicitly attaches to two networks that are inventoried in the same run, **When** the completed run is processed, **Then** the service aggregate instance yields exactly two network-attachment topology entries.
2. **Given** a Swarm service with no explicit network attachments, **When** the opt-in enabled run completes, **Then** its aggregate instance yields an empty authoritative topology set so prior service attachment claims can clear.
3. **Given** any Swarm service, **When** topology is emitted, **Then** it yields no engine-placement claim, no node-placement claim, no per-task claim, and no storage mount claim.
4. **Given** service task counts, nodes, secrets, configs, or published ports change without a change to explicit service network attachments, **When** topology is emitted, **Then** those facts do not create or remove topology claims by inference.
5. **Given** a service network reference expressed as a provider ID or name, **When** it cannot be resolved exactly to one same-run network Component, **Then** the service instance does not contribute a partial authoritative topology set.

---

### User Story 4 - Administrators can understand and control the rollout (Priority: P2)

An administrator can discover the topology option while configuring Docker, understand what will and will not be collected before enabling it, and later disable it without confusing that rollout control with deletion of inventory or topology history. Documentation names the exact supported Docker facts, exclusions, and reconciliation behavior.

**Why this priority**: A hidden or poorly explained opt-in would either go unused or create fear that enabling it collects sensitive host data. Clear rollout control is part of shipping a production carrier.

**Independent Test**: Inspect the Docker configuration experience and user guide as a new administrator, then toggle the option on and off. Value delivered: safe adoption without reading source code or ADRs.

**Acceptance Scenarios**:

1. **Given** an administrator creating or editing a Docker importer configuration through the ordinary configuration experience, **When** collection options are shown, **Then** observed topology appears as an explicit boolean control defaulting to off with accurate plain-language help.
2. **Given** the strict Docker configuration schema, **When** a non-boolean or otherwise invalid topology value is submitted, **Then** validation rejects it rather than silently treating it as enabled.
3. **Given** the Docker importer guide, **When** an administrator reads the topology section, **Then** it states the default, the exact emitted relation kinds, the supported container and Swarm boundaries, the exclusions, and what disabling does.
4. **Given** Hub and Import Agent execution, **When** the same configuration opt-in is enabled, **Then** both execution paths emit equivalent topology because the behavior lives in the shared importer contract rather than an executor-specific path.
5. **Given** the guided Docker setup creates a minimal configuration, **When** the administrator completes it, **Then** the documented path to enable observed topology afterward is clear.

---

### User Story 5 - Existing inventory, contracts, and topology surfaces remain stable (Priority: P3)

Operators who never enable the option see no behavioral change. The core observed-topology contract and read API remain the single mechanism for persistence and reads; this feature adds no parallel topology model, no UI surface, no product-health effect, and no new external Docker endpoint family.

**Why this priority**: This compatibility boundary keeps the carrier additive and prevents the first adopter from weakening architectural invariants.

**Independent Test**: Run representative Docker inventory fixtures with the option off, non-Docker importer regression fixtures, and existing catalog/API regression coverage. Value delivered: no regression for current users while the carrier seam is activated.

**Acceptance Scenarios**:

1. **Given** Docker configurations that do not enable the option, **When** imports run, **Then** emitted components, instances, source memberships, BOM behavior, declared-edge behavior, auto-grouping, and reconciliation remain unchanged apart from schema validation accepting the new declared field.
2. **Given** any topology claims emitted by Docker, **When** catalog dependency edges, Product hierarchy, or Product health are evaluated, **Then** those systems do not consume or reinterpret the topology claims.
3. **Given** the feature is complete, **When** a user looks for topology visualization, **Then** no Component-detail topology inspection UI or Product Supporting-infrastructure UI is introduced by this carrier spec.
4. **Given** the feature is complete, **When** Docker API usage is reviewed, **Then** emission uses facts already collected for container inspect, Swarm service inventory, network inventory, and volume inventory rather than adding events, stats, logs, task inspection, or other streaming/high-cardinality collection.

---

### Edge Cases

- A container is stopped, created, or exited but still explicitly exists on the engine; placement remains a factual engine binding even though its operational status is not `RUNNING`.
- A container attaches to no external network through the special `none` networking mode; this is absence of network attachment, not a claim target.
- A container uses host networking; host-network binding may be represented only when it resolves exactly to the inventoried Docker network object without guessing.
- A container shares another container's network namespace; no container-to-container or network topology is inferred in this feature.
- A container has multiple network attachments across local and swarm scopes with similar names; ambiguous references must not be scope-guessed.
- A Docker volume is mounted at multiple destinations or shared by multiple containers; destination-qualified claims remain distinct per subject instance.
- Anonymous Docker volumes receive provider-generated stable names; when reported as volume mounts and inventoried in the same run, they are admissible volume facts even though they are noisy inventory.
- An image declares a volume in its metadata but the container has no actual corresponding mount; image metadata alone creates no mount claim.
- A Swarm service network reference is an ID rather than a display name; resolution must use exact provider-native identity or fail closed.
- A Swarm-scoped network is not visible in the executor's network inventory even though a service references it; the service topology is treated as incomplete rather than partially authoritative.
- A container or service target is absent because infrastructure inventory failed; the run-level fail-closed inventory behavior and core partial-run protections apply.
- Two independent Docker Sources report corroborating topology for the same logical infrastructure; provenance remains Source-independent under the core claim model.
- A configuration is deleted after emitting claims; the Source becomes unmonitored and visibility follows the core's current-binding rules.
- Enabling the option must not cause the importer to read environment variables, bind-mount sources, network IPAM or endpoint addresses, volume mountpoints or driver options, logs, events, stats, task inspect output, secrets, or configs.

## Requirements *(mandatory)*

### Functional Requirements

#### Configuration and rollout

- **FR-001**: Docker importer configuration MUST include an optional `importObservedTopology` boolean defaulting to `false`, accepted by the strict schema without weakening rejection of unknown fields.
- **FR-002**: When `importObservedTopology` is absent or false, Docker carrier instances MUST omit `observedTopology` entirely and MUST NOT create, refresh, replace, or retire topology through new writes; core disappearance reconciliation remains governed by the existing core contract.
- **FR-003**: When `importObservedTopology` is true, supported carrier instances MUST emit `observedTopology` as an authoritative complete set whenever all supported facts for that instance can be resolved exactly; if resolution is incomplete or ambiguous, that instance MUST omit `observedTopology` entirely rather than emit a partial authoritative set.
- **FR-004**: Existing configurations MUST remain valid without migration or administrator intervention, and their default behavior MUST remain topology-off.
- **FR-005**: The ordinary Docker configuration create/edit experience MUST expose the opt-in as a boolean control with accurate copy, defaulting to off.
- **FR-006**: Hub and Import Agent execution MUST use the same emission rules and produce equivalent topology for equivalent engine state.

#### Container topology emission

- **FR-007**: Every concrete container instance emitted while the option is enabled MUST report a `RUNS_ON` entry targeting the same-run Docker engine Component for the reporting Source, including stopped or otherwise non-running containers that still exist on that engine.
- **FR-008**: Every concrete container instance MUST report `ATTACHED_TO` entries only for actual network attachments explicitly present in authoritative container state and exactly resolvable to network Components inventoried by the same run and Source.
- **FR-009**: The special Docker `none` networking state MUST NOT produce an attachment claim. Container-shared network namespaces and other unsupported network modes MUST NOT produce inferred attachments.
- **FR-010**: Host networking or default/user-defined bridge/network attachments MAY be reported only when they are explicit container attachments and resolve exactly to same-run network Components; name-only guessing across scopes is forbidden.
- **FR-011**: Every concrete container instance MUST report a `MOUNTS` entry for each actual mount of Docker type `volume` with a stable provider-reported volume name that resolves exactly to a volume Component inventoried by the same run and Source.
- **FR-012**: Every mount entry MUST carry the container destination exactly as the topology qualifier. Mounting one volume at two destinations MUST produce two distinguishable entries.
- **FR-013**: Bind mounts, tmpfs mounts, image metadata without an actual container mount, and volume references not present in the same run MUST NOT produce mount claims.
- **FR-014**: Topology emission MUST NOT read or emit raw bind source paths, volume mountpoints, driver options, network IPAM data, endpoint addressing, environment variables, health-check output, logs, events, stats, secrets, or config contents.

#### Swarm service topology emission

- **FR-015**: Each Swarm service aggregate instance emitted while the option is enabled MUST report `ATTACHED_TO` entries for network attachments explicitly declared in the service specification when those references resolve exactly to network Components inventoried by the same run and Source.
- **FR-016**: A Swarm service aggregate instance with no explicit service-network attachments MUST emit an empty authoritative `observedTopology` set when the option is enabled and resolution is otherwise complete.
- **FR-017**: Swarm service instances MUST NOT emit `RUNS_ON` claims to engines or nodes, per-task placement claims, or `MOUNTS` claims in this feature.
- **FR-018**: Swarm nodes, Swarm secrets, Docker engine assets, networks, volumes, images, and other non-workload-carrier assets MUST NOT declare observed topology in this feature.
- **FR-019**: Swarm task counts, task state, node identity, published ports, secrets, configs, labels, or service update state MUST NOT be used to infer topology entries.

#### Resolution, minimization, and compatibility

- **FR-020**: All topology targets MUST resolve only against assets yielded by the same run and reporting Source. Cross-run, cross-Source, catalog-existing-but-not-yielded, and manually created targets MUST NOT be used.
- **FR-021**: The importer MUST resolve network identity without guessing scope when names collide or when a reference is provider-native ID rather than display name. Exact resolution MUST use provider-native identifiers already available from authoritative inventory; ambiguous or unsupported references MUST make the instance non-authoritative rather than produce a best-effort claim.
- **FR-022**: Exact duplicate entries MUST collapse through the core contract, and self-references MUST remain impossible or harmless; the importer MUST NOT rely on duplicates to convey meaning.
- **FR-023**: The feature MUST NOT change the observed-topology persistence model, visibility rules, read endpoint, Component relationship payload, Product hierarchy, Product health, BOM behavior, declared-edge behavior, source lifecycle, auto-grouping, or reconciliation semantics.
- **FR-024**: The feature MUST NOT add a topology visualization UI, per-claim suppression control, topology history, recursive traversal, alerts, or security scanning.
- **FR-025**: Docker topology emission MUST use facts already collected by existing container inspect, Swarm service inventory, network inventory, and volume inventory paths; it MUST NOT add task inspection, events, stats, logs, or streaming collection.
- **FR-026**: The durable Docker importer decision record MUST be amended in the same change so the opt-in, exact emission set, exclusions, and executor parity do not live only in the spec.
- **FR-027**: Docker user documentation MUST be updated in the same change with the configuration default, exact emitted facts, exclusions, resolution/reconciliation expectations, and common operator guidance.
- **FR-028**: Tests MUST exercise the enforceable importer contract for every topology-carrying emitted asset and MUST cover both Hub and remote-agent ingestion paths where shared behavior could diverge.

### Key Entities *(include if feature involves data)*

- **Docker Importer Configuration**: The per-source execution configuration that carries the `importObservedTopology` opt-in. It controls emission and visibility without being itself a topology entity.
- **ComponentInstance**: The topology subject. Concrete containers and Swarm service aggregate instances are the only Docker carrier subjects in this feature.
- **Docker Engine Component**: The same-run compute target for concrete container placement.
- **Docker Network Component**: The same-run network target for explicit container attachments and limited Swarm service attachments.
- **Docker Volume Component**: The same-run storage target for explicit container volume mounts.
- **Topology claim**: The core-persisted current observed fact created from a valid carrier declaration; this feature emits declarations but does not alter the claim model.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In representative enabled runs, 100% of emitted container placement, network attachment, and volume mount entries trace to explicit provider-reported configuration or state and resolve to same-run inventory; zero entries are sourced from ports, traffic, labels, raw host paths, or inference.
- **SC-002**: In representative disabled runs, 100% of Docker instances omit authoritative topology and produce no new topology writes, while existing Docker inventory outcomes remain unchanged.
- **SC-003**: In fixtures containing unsupported bind/tmpfs mounts, special network modes, ambiguous network references, cross-run targets, and unsupported Swarm facts, zero unsupported claims are emitted and no instance contributes a partial authoritative topology set.
- **SC-004**: In representative Swarm manager runs, 100% of explicitly declared service-network attachments that exactly resolve to same-run networks are emitted, and zero service engine-placement, node-placement, per-task, or storage claims are emitted.
- **SC-005**: An administrator can locate the topology control and its collection boundaries in the Docker configuration experience and guide on the first attempt, without inspecting source code.
- **SC-006**: Hub and Import Agent executions of equivalent enabled fixtures produce equivalent topology declaration sets in 100% of tested cases.
- **SC-007**: The feature adds zero new Docker streaming, task-inspection, stats, logs, or events collection paths.

## Assumptions

- "Named-volume mounts" means actual Docker mount entries of type `volume` with stable provider-reported volume names. Provider-generated names for anonymous volumes are still stable Docker volume identities and are admissible when the corresponding volume is inventoried in the same run.
- The existing Docker network and volume infrastructure inventory remains always-on; this feature does not make infrastructure inventory optional.
- The guided Docker setup may remain a minimal connection-oriented flow as long as the ordinary create/edit configuration experience exposes the option and the guide explains how to enable it afterward.
- No new API endpoint or database migration is expected; the shipped core observed-topology contract and read API already provide the required seams.
- Exact network references may be names or provider IDs depending on the Docker object and API surface. Resolution must use authoritative inventory evidence rather than lexical guessing.
- Docker's special `none` network represents absence of external network attachment and is not a meaningful topology target, even if the Engine represents it as a network object in some contexts.
