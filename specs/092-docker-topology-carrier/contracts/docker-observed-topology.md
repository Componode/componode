# Contract: Docker observed-topology emission

Recorded as ADR-121 Amendment 5 by this feature. The provider-neutral field
shape and persistence semantics remain owned by ADR-136/spec 091.

## Config gate

```jsonc
{
  "importObservedTopology": false // optional boolean, default false
}
```

Absent/false: every Docker instance omits `observedTopology`. True: the
carrier matrix below applies. The key has no dependency on `includeImages`,
`includeSbom`, `importDeclaredEdges`, or `autoGroup`.

## Container instance carrier matrix

When enabled and resolution is complete, every concrete container instance
carries `observedTopology` with:

```jsonc
[
  { "type": "RUNS_ON", "targetExternalId": "<sourceIdentity>" },
  {
    "type": "ATTACHED_TO",
    "targetExternalId": "<sourceIdentity>::network:<scope>:<name>"
  },
  {
    "type": "MOUNTS",
    "targetExternalId": "<sourceIdentity>::volume:<volume-name>",
    "destination": "/container/destination"
  }
]
```

- Exactly one `RUNS_ON` entry is emitted for every concrete container,
  including stopped/created/exited containers still present on the engine.
- `ATTACHED_TO` entries come only from actual entries in authoritative
  container network state and resolve through the same-run network inspect
  inventory.
- The special `none` network is skipped because it means no external network
  attachment.
- `MOUNTS` entries come only from actual mount entries where `Type` is
  `volume`, `Name` is non-empty, and `Destination` is non-empty.
- Each mount destination is preserved verbatim as the qualifier.
- Bind mounts, tmpfs mounts, image volume metadata without an actual mount,
  aliases, links, ports, labels, and traffic-like hints emit nothing.
- If any supported genuine network reference is missing, ambiguous, or not
  exactly resolvable, the whole instance omits `observedTopology` rather than
  yielding a partial set. Malformed volume entries that lack a stable name or
  destination have the same fail-closed effect.

## Network reference resolution

Inputs:

- container attachment map key plus optional attachment `NetworkID`;
- Swarm service `Spec.Networks[].Target` (name or provider ID);
- same-run inspected network rows containing provider ID, name, scope, and driver.

Resolution order:

1. exact provider `NetworkID`/target match to inspected network `Id`;
2. exact reference-as-ID match;
3. reference-as-name match only when exactly one inspected network across all
   scopes has that name.

Any zero-result or multi-result resolution is incomplete. The target external
ID is computed with the same name/scope/fallback rules as `mapNetwork`, so it
matches the network asset yielded later in the same run.

Network IDs are used only as in-memory resolution evidence. They are not added
to component details or emitted as topology qualifiers.

## Swarm service carrier matrix

When enabled and resolution is complete, each Swarm service aggregate instance
carries:

- one `ATTACHED_TO` entry per explicitly declared service-spec network that
  resolves exactly to a same-run network component;
- `[]` when the service declares no networks.

Never emitted on Swarm services in this feature: `RUNS_ON`, node or task
placement, per-task network attachment, `MOUNTS`, secret/config topology, or
claims inferred from ports, task counts, node state, labels, or update state.
An unresolved/ambiguous network reference makes the whole service instance
omit `observedTopology`.

## Non-carriers

The Docker engine component, network components, volume components, image
components, Swarm node components, and Swarm secret components never declare
`observedTopology` in this feature.

## Executor parity and minimization

The logic lives entirely in `@componode/importer-docker`, so Hub and Import
Agent execution share it. No task inspect, events, stats, logs, streaming
endpoint, or new endpoint family is introduced. Topology emission never reads
or emits environment variables, raw bind sources, volume mountpoints/options,
network IPAM or endpoint addressing, health output/commands, secret contents,
or config contents.
