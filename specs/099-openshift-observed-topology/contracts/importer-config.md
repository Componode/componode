# Contract: OpenShift importer config + emitted topology (spec 099)

No HTTP API changes: `docs/openapi.yaml` is untouched (ADR-104). No database change. The contracts are the importer config schema, the manifest, the emitted `observedTopology` field, and the cluster read set.

## Config (`openshiftConfigSchema`, strict)

```text
importObservedTopology: boolean = false
```

- Independent of `includePodImageSbom` and `importDeclaredEdges` (no refine).
- Non-boolean values are rejected by the schema; unknown keys remain rejected.
- Description (shown in the schema-driven form and the generated guide table): "Report which Routes currently reach each workload as observed topology. Reads Services, and the pods and controllers needed to map them to workloads (pods, replicasets, replicationcontrollers, jobs). Does not read Secrets or ConfigMaps."

## Manifest

`version: "1.2.0"` (importer class `version` matches); `secrets`, `declaredEdgesConfigKey`, `reportsSourceIdentity`, `autoGroups`, `autoAppGroups` unchanged. No new secrets; no registry or target fields.

## Emitted assets

| Asset | Field | Rule |
| --- | --- | --- |
| Workload instance (`CONTAINER`) | `observedTopology: [{ type: "ATTACHED_TO", targetExternalId }]` | Option ON and the Project's chain fully read: present, sorted, de-duplicated, possibly `[]`. Option OFF or chain unreadable: **absent**. |
| Workload | `details.capabilities.observedTopology` | Only when the Project's chain was unreadable: `{ status: FORBIDDEN \| UNAVAILABLE \| ERROR, message }` (status-class text only). |
| Cluster | `details.capabilities.observedTopology` | Only when option ON: `{ status: OK \| worst marker }`. |

Option OFF ⇒ output and cluster requests byte-identical to spec 098.

`validateDiscoveredAsset` MUST accept every emitted asset (the shipped schema already admits `ATTACHED_TO` entries; no core change).

## Cluster API requests (read-only; mirrors the documented ClusterRole)

Unchanged inventory set from specs 097/098.

New, only when `importObservedTopology` is ON (per selected Project): `services` (core `""` group, `list`). Pod-chain reads (`pods`, `replicationcontrollers`, `replicasets`, `jobs`, `list`) are shared with `includePodImageSbom` and issued once per Project when either option is ON.

Never: `secrets`, `configmaps`, `serviceaccounts`, `imagestreams`, `buildconfigs`; no write verbs; no `watch`.

## Failure semantics

| Condition | Run | Inventory | Workloads in the Project |
| --- | --- | --- | --- |
| Service list or shared pod read 403/404/other non-auth error, or incomplete | succeeds | untouched | omit `observedTopology`, carry marker |
| 401, TLS failure, abort | fails/cancels as today | untouched | n/a |
| Route/inventory list 403 | fails (Amendment 1, unchanged) | untouched | n/a |

## Persisted visibility (unchanged, core-owned)

Claims are visible only while the Source is not retired and its bound config has `importObservedTopology === true`; both Hub and remote-agent completion paths read the same scope key.
