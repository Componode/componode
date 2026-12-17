# Contract: OpenShift importer config + emitted assets (spec 098)

No HTTP API changes: `docs/openapi.yaml` is untouched (ADR-104). The contracts are the importer config schema, the manifest, and the emitted `DiscoveredAsset` shape.

## Config (`openshiftConfigSchema`, strict)

```text
includePodImageSbom: boolean = false
importDeclaredEdges: boolean = false   // refine: true requires includePodImageSbom
```

Validation error for `importDeclaredEdges: true` with `includePodImageSbom: false`:
`{ path: ["importDeclaredEdges"], message: "Declared-edge import requires the pod-image SBOM inventory" }`

`importDeclaredEdges` description (verbatim, shared by all carriers):
"Import declared dependencies as catalog edges. Imported dependencies are added to the catalog without review. You can hide any edge later."

## Manifest

`version: "1.1.0"`, `declaredEdgesConfigKey: "importDeclaredEdges"`, `secrets` unchanged (`token`, optional `caCert`), no new secrets.

## Emitted assets

| Asset | New fields | Presence rule |
| --- | --- | --- |
| Workload (`CONTAINER`) | `bomEntries`, `details.capabilities.bomInventory` | `bomEntries` iff ≥1 image resolved; marker whenever `includePodImageSbom` ON and the workload was evaluated |
| Workload | `relationships: [{type:"DEPENDS_ON", targetExternalId}]` | iff `bomEntries` present AND `importDeclaredEdges` ON (may be `[]`) |
| `LIBRARY` | `relationships` (package→package) | one per normalized purl per run, iff `importDeclaredEdges` ON |
| Cluster | `capabilities.podImageSbom` | whenever `includePodImageSbom` ON |

Opt-ins OFF ⇒ byte-identical output to 097.

## Cluster API requests (read-only; mirrors the documented ClusterRole)

Existing (097): `clusterversions`, `infrastructures`, `projects`, `namespaces`, `deployments`, `statefulsets`, `daemonsets`, `deploymentconfigs`, `cronjobs`, `routes`, `persistentvolumeclaims` — `get`/`list`.

New, only when `includePodImageSbom` is ON (per selected Project): `pods`, `replicationcontrollers` (core); `replicasets` (apps); `jobs` (batch) — `list` only. Never: `secrets`, `configmaps`, `serviceaccounts`, `imagestreams`, `buildconfigs`; no write verbs; no `watch`.

## Core resolver (additive)

`fetchImageBom(repoDigest, options?: { signal?: AbortSignal })` — optional second argument; existing callers unchanged. Behavior hardening (all callers): request timeout 15 s, response cap 8 MiB, redirects not followed (3xx = error), token realm must be `https:` without userinfo.
