# Data Model: spec 098

**No schema or persisted-entity changes.** No migration, no new table or column. Everything rides existing contracts.

## Existing contracts used unchanged

| Contract | Source | Use here |
| --- | --- | --- |
| `DiscoveredAsset.bomEntries` | ADR-131, ADR-057 A1 | Set on workload assets iff ≥1 image SBOM resolved (component scope; `evidenceDetail = openshift:pod-spec:image:{ref}`) |
| `DiscoveredAsset.relationships[]` | ADR-133 | Set iff `bomEntries` set and `importDeclaredEdges` ON; `{type: DEPENDS_ON, targetExternalId}` |
| `LIBRARY` asset | ADR-133 §7, `buildLibraryAsset` | One per normalized version-free purl per run, carries package→package edges |
| `details.capabilities.bomInventory` | spec 073/079 | Workload-level marker (`OK`/`UNAVAILABLE`/`FORBIDDEN`/`ERROR`) |
| Cluster asset `capabilities` | ADR-138 | Gains `podImageSbom` marker |

## Importer-internal (transient, never persisted)

- **PodImageRef** `{ workloadKey: "{Kind}/{name}", project, image: string (spec ref), digestRef: string | null }`
- **PodImageBom** `{ entries?: DiscoveredBomEntry[]; edges?: SpdxEdge[]; marker }` — same shape as `k8s-pods.ts`; `edges` present ⇔ `entries` present.
- **OwnerIndex** per Project: `Map<"ReplicaSet/{name}" | "ReplicationController/{name}" | "Job/{name}", {kind, name}>` built from `ownerReferences`.

## Config additions (`openshiftConfigSchema`, still `.strict()`)

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `includePodImageSbom` | boolean | `false` | describe(): needs `pods`/controller read + anonymous registry pull |
| `importDeclaredEdges` | boolean | `false` | verbatim review-bypass describe(); refine: requires `includePodImageSbom` (issue path `importDeclaredEdges`) |

Manifest: `version: "1.1.0"`, `declaredEdgesConfigKey: "importDeclaredEdges"`.

## Identity / dedup

- Workload `externalId` unchanged (`{clusterId}::{project}:{kind}/{name}`).
- LIBRARY `externalId` = normalized version-free purl; dedup triple `(LIBRARY, provider, purl)` (ADR-133).
- BOM row key `(componentId, purl, scope, componentInstanceId, parentBomEntryId)` (ADR-131) — unchanged.

## State transitions

Field presence is the authority signal (ADR-057 A1):

| Situation | `bomEntries` | `relationships` | Effect on prior rows/edges |
| --- | --- | --- | --- |
| ≥1 image resolved | present | present iff edges ON (maybe `[]`) | replaced within scope on COMPLETED |
| zero images resolved / no pods / pod list failed | absent | absent | preserved |
| opt-in OFF | absent | absent | preserved |
| non-COMPLETED run | n/a | n/a | nothing written or removed |
