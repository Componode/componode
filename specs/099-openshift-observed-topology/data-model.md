# Data Model: OpenShift Observed Topology

No database change. This feature adds one config field and one emitted contract field on existing assets; persistence is the shipped spec-091 claim model.

## Importer configuration

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `importObservedTopology` | boolean | `false` | Strict schema (unknown keys still rejected). Absent ≡ false. Independent of `includePodImageSbom`/`importDeclaredEdges`. |

## Emitted declaration (existing contract, `DiscoveredAssetInstance.observedTopology`)

Subject: the single aggregate instance of a workload asset (`Deployment`, `DeploymentConfig`, `StatefulSet`, `DaemonSet`, `CronJob`).

```ts
observedTopology?: { type: "ATTACHED_TO"; targetExternalId: string }[]
```

- `targetExternalId` = the Route asset's `externalId` (`{identity}::{project}:Route/{name}`), yielded by the same run.
- Presence semantics (ADR-136 item 3): field present (including `[]`) is authoritative for the instance; field absent preserves prior claims.
- Entries are de-duplicated and sorted by `targetExternalId` for deterministic output. No `RUNS_ON`, no `MOUNTS`.
- Option off ⇒ field absent on every instance.

## Resolution inputs (read-only, never emitted)

| Object | Fields used | Notes |
| --- | --- | --- |
| Route (already imported) | `metadata.name`, `spec.to`, `spec.alternateBackends[]` (`kind`, `name`, `weight`) | Weight `0` excluded; absent kind ⇒ Service. |
| Service (new read) | `metadata.name`, `spec.selector`, `spec.type` | Never emitted or stored; empty selector / `ExternalName` ⇒ selects nothing. |
| Pod (shared with spec 098) | `metadata.labels`, `metadata.ownerReferences`, `metadata.deletionTimestamp`, `status.phase` | Labels used only transiently for matching; not stored. |
| ReplicaSet / ReplicationController / Job (shared) | `metadata.name`, `metadata.ownerReferences` | Owner-chain mapping only. |

## Capability markers (existing shape `{ status, message? }`)

| Location | Key | When |
| --- | --- | --- |
| Workload `details.capabilities` | `observedTopology` | Only when the Project's chain could not be read completely; value `FORBIDDEN`/`UNAVAILABLE`/`ERROR` with a status-class-only message. |
| Cluster `details.capabilities` | `observedTopology` | Only when the option is on: `OK` or the worst marker across Projects. |

## State transitions (core-owned, unchanged)

| Run outcome for a workload | Effect on its claims |
| --- | --- |
| Field present, Route set unchanged | refresh last-observed provenance |
| Field present, set differs | replace this instance's claims |
| Field present, `[]` | clear this instance's claims |
| Field absent (option off or chain unreadable) | preserve existing rows (hidden while option off) |
| Run failed/cancelled | nothing written or retired |
