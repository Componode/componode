# Contract: Importer observedTopology field

## Shape

`DiscoveredAssetInstance` gains:

```ts
observedTopology?: DiscoveredObservedTopology[];
```

`DiscoveredObservedTopology` is a discriminated union:

```ts
{ type: "RUNS_ON"; targetExternalId: string }
{ type: "ATTACHED_TO"; targetExternalId: string }
{ type: "MOUNTS"; targetExternalId: string; destination: string }
```

## Semantics

- The field is optional and presence-sensitive.
- Present, including `[]`: the importer authoritatively collected this instance's complete topology.
- Absent: collection was disabled, not attempted, degraded, or incomplete; prior claims are preserved.
- Only workload-bearing carrier instances may emit it. Provider carrier matrices are defined by later carrier specs.
- `targetExternalId` must identify an asset yielded by the same run and reporting Source. Cross-run and cross-Source references do not resolve.
- `RUNS_ON` means provider-reported compute placement/execution binding.
- `ATTACHED_TO` means provider-reported network attachment, not proven traffic.
- `MOUNTS` means provider-reported volume/storage mount; `destination` is required.
- No confidence score, weak-evidence class, Product edge, or causal dependency is expressible.

## Validation failures and admission

Malformed entries violate `validateDiscoveredAsset`. At runtime the asset is rejected with a run error, but the run itself does not fail solely because of that invalid asset. Valid duplicates collapse. Self-references drop during ingestion. If any genuine target in a subject's otherwise valid set cannot resolve, that subject contributes no partial replacement set.

## Enablement

The core write pass applies insert/refresh/replacement writes only when the run configuration scope contains `importObservedTopology: true`. Disappearance reconciliation still applies when the key is false or absent. This core spec does not add the key to any production importer schema or form.
