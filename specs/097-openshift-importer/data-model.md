# Data Model: OpenShift importer (inventory)

No new tables. One CHECK rebuild (`components_provider_check`) adds `OPENSHIFT`.

## Components emitted

| Source object | category | provider | resourceType | name | externalId (after `{identity}::`) | Instances |
| --- | --- | --- | --- | --- | --- | --- |
| Cluster | `CONTAINER_ORCHESTRATION` | `OPENSHIFT` | `Cluster` | Source label or `endpoint` host | `Cluster/cluster` | none |
| Project | `CONTAINER_ORCHESTRATION` | `OPENSHIFT` | `Project` | project name | `{project}:Project/{project}` | none |
| Deployment | `CONTAINER` | `OPENSHIFT` | `Deployment` | name | `{project}:Deployment/{name}` | 1 aggregate |
| DeploymentConfig | `CONTAINER` | `OPENSHIFT` | `DeploymentConfig` | name | `{project}:DeploymentConfig/{name}` | 1 aggregate |
| StatefulSet | `CONTAINER` | `OPENSHIFT` | `StatefulSet` | name | `{project}:StatefulSet/{name}` | 1 aggregate |
| DaemonSet | `CONTAINER` | `OPENSHIFT` | `DaemonSet` | name | `{project}:DaemonSet/{name}` | 1 aggregate |
| CronJob | `CONTAINER` | `OPENSHIFT` | `CronJob` | name | `{project}:CronJob/{name}` | 1 aggregate |
| Route | `NETWORK` | `OPENSHIFT` | `Route` | name | `{project}:Route/{name}` | 1 (URL carrier) |
| PersistentVolumeClaim | `STORAGE` | `OPENSHIFT` | `PersistentVolumeClaim` | name | `{project}:PersistentVolumeClaim/{name}` | none |

`Component.name` for namespaced kinds is `{project}/{name}` (names are only
unique within a Project); the Project is also carried in `details.project`
(the app-group key). A DeploymentConfig and a Deployment
of the same name are distinct (kind is part of identity).

## `details` (bounded)

- **All namespaced**: `project`, `kind`, `apiVersion`, `labels` (≤ 20, values ≤ 256 chars), `uid`.
- **Cluster**: `clusterId`, `version`, `channel`, `platform`, `apiServerUrl` (canonical, no credentials), `capabilities` map.
- **Project**: `displayName`, `description` (the two allowlisted annotations only), `phase`.
- **Workloads**: `deprecated: true` on DeploymentConfig; `strategy`, `suspended` (CronJob).
- **Route**: `host`, `path`, `tlsTermination` (`edge`/`reencrypt`/`passthrough`/`null`), `targetService`, `admitted`.
- **PVC**: `storageClass`, `accessModes`, `requestedStorage`, `phase`, `volumeMode` — never volume contents.

`capabilities` entries: `{ status: "UNAVAILABLE" | "FORBIDDEN", message }` keyed by `clusterVersion`, `infrastructure`, `deploymentConfigs`, `routes`; absent when fully available.

## Aggregate Instance

| Field | Value |
| --- | --- |
| `environment` | `environmentMap[label]` from the object's labels, else its Project's labels, else `OTHER` |
| `externalId` | `{componentLocalId}:0` |
| `url` | Route: `https://{host}` (`http://` when no TLS) ; workloads: `null` |
| `status` | table below |
| `version` | `null` |
| `rawConfig` | `replicas {desired, ready, available, updated}`, `images [{container, image}]` (digest kept when the reference pins one), `strategy`, `conditions [{type,status,reason}]` ≤ 10 |

### Status table

| Kind | Desired | Ready | Rule |
| --- | --- | --- | --- |
| Deployment, StatefulSet, DeploymentConfig | `spec.replicas` (default 1) | `status.readyReplicas` | desired 0 → `STOPPED`; ready ≥ desired → `RUNNING`; ready 0 < desired → `ERROR`; 0 < ready < desired → `ERROR` if `Available=False` or `Progressing=False`, else `RUNNING` |
| DaemonSet | `status.desiredNumberScheduled` | `status.numberReady` | same rule |
| CronJob | — | — | `spec.suspend=true` → `STOPPED`, else `RUNNING` |
| Route | — | — | `Admitted=True` on any ingress → `RUNNING`; all `Admitted=False` → `ERROR`; none reported → `null` |

## Groups (backend, no schema change)

| Group | autoGroupKey | slug | members |
| --- | --- | --- | --- |
| Source group | none | `openshift-cluster-{hash}` | components this Source solely reports |
| App group | `project:{name}` | `openshift-app-{name}-{hash}` | components with `details.project = {name}` |

## Run-level state

`capabilities` markers live only on the Cluster Component's `details`. A failed run writes nothing and retires nothing.
