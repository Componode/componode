# Data Model: OpenShift storage-mount and cluster-placement topology

No schema change. Existing entities (ADR-136, ADR-138):

| Entity | Role | Notes |
|---|---|---|
| Workload aggregate instance (`DiscoveredAssetInstance`) | subject | `observedTopology` present = authoritative; absent = prior claims kept |
| Cluster component (`CONTAINER_ORCHESTRATION`, `Cluster`) | `RUNS_ON` target | `externalId = buildExternalId(identity, {kind:"Cluster", name:"cluster"})` |
| PersistentVolumeClaim component (`STORAGE`) | `MOUNTS` target | `externalId = buildExternalId(identity, {kind:"PersistentVolumeClaim", name, project})` |
| Route component (`NETWORK`) | `ATTACHED_TO` target | unchanged (spec 099) |

## Emitted entry shapes (`DiscoveredObservedTopology`)

- `{ type: "RUNS_ON", targetExternalId }` — exactly one per workload
- `{ type: "MOUNTS", targetExternalId, destination }` — one per (claim, mountPath)
- `{ type: "ATTACHED_TO", targetExternalId }` — unchanged

## Rules

- Set is de-duplicated by (type, target, destination) and sorted for stable output.
- `destination` is a non-empty container `mountPath`; empty or missing makes the workload unresolved.
- No volume names, subPaths, host paths, or claim spec details enter the entry.
- Unresolved mount → `observedTopology` omitted for that workload; `details.capabilities.observedTopology` carries an `UNAVAILABLE` marker.
