# Data Model: Observed Topology Core

## Importer contract model

`DiscoveredAssetInstance` gains optional `observedTopology?: DiscoveredObservedTopology[]`.

```ts
type DiscoveredObservedTopology =
  | { type: "RUNS_ON"; targetExternalId: string }
  | { type: "ATTACHED_TO"; targetExternalId: string }
  | { type: "MOUNTS"; targetExternalId: string; destination: string };
```

Validation rules:

- `type` is one of the three controlled values.
- `targetExternalId` is a non-empty string.
- `destination` is required and non-empty only for `MOUNTS`; it is rejected for the other relations.
- Presence, including `[]`, is authoritative for that instance; absence carries no replacement authority.
- Malformed entries make the asset invalid under `validateDiscoveredAssetDetailed`; the run records the asset validation failure and continues, as with other contract violations.

## Persistence model

All ids are UUID v7 supplied by application code. Timestamps are ISO/timestamptz values following existing backend row conventions.

### `observed_runs_on_claims`

| Column | Purpose |
| --- | --- |
| `id` | primary key |
| `subjectInstanceId` | FK → `component_instances.id`, cascade |
| `targetComponentId` | FK → `components.id`, cascade |
| `sourceId` | FK → `importer_sources.id`, cascade; part of claim identity |
| `importRunId` | latest observing run, FK → `import_runs.id`, set null |
| `createdAt` | first row creation time |
| `lastObservedAt` | latest authoritative observation time |
| `updatedAt` | row maintenance timestamp |

Unique: `(subjectInstanceId, targetComponentId, sourceId)`.

### `observed_attached_to_claims`

Same columns and unique key as `observed_runs_on_claims`.

### `observed_mounts_claims`

Same columns plus:

| Column | Purpose |
| --- | --- |
| `destination` | non-empty provider-reported mount destination |

Unique: `(subjectInstanceId, targetComponentId, sourceId, destination)`.

### Indexes

Every table indexes `subjectInstanceId`, `targetComponentId`, and `sourceId`. Forward reads use subject→component instance parent joins; reverse reads use target.

## Write state machine

For a completed, source-attributed run:

1. Existing rows whose subject no longer has an active current Source→instance membership for the run are deleted for that Source.
2. If the run config does not enable `importObservedTopology`, no insert/refresh/replacement writes occur.
3. For each yielded subject with `observedTopology` present:
   - duplicate entries collapse;
   - self-references are dropped;
   - unresolved targets make the whole subject set non-authoritative;
   - otherwise each current entry upserts by its typed unique key, refreshing `importRunId`/`lastObservedAt` while preserving `createdAt`;
   - prior rows for that subject+Source absent from the current key set are deleted.
4. Empty authoritative sets delete all prior rows for that subject+Source.
5. Failed, cancelled, interrupted, and non-completed confirmations never invoke the pass.

## Read model

`ObservedTopologyClaimItem` groups exact visible corroboration:

- `relation`: `RUNS_ON`/`ATTACHED_TO`/`MOUNTS`
- `subjectInstance`: id, parent component id, slug/name context, externalId, environment/effective environment where available, status
- `targetComponent`: id, name, slug, category, provider, resourceType, lifecycle
- `destination`: string for `MOUNTS`, otherwise null
- `provenance[]`: visible observations with `sourceId`, source label/identity/importerName, `configId` when currently bound, `importRunId`, `createdAt`, `lastObservedAt`

Visibility rule: a row is visible only when its Source is not `RETIRED`, the Source's currently bound config exists, and that config's scope contains boolean `importObservedTopology: true`.

Default exclusions: `RETIRED` targets and `GONE` subjects. `includeGone=true` includes gone subjects but marks their status in the payload; retired targets remain excluded in v1.

Pagination: 1-based `page`, `pageSize` 1–100, response metadata `{page,pageSize,total,pageCount,hasNext}`. Ordering is deterministic: relation, target name/id, subject instance id, destination.
