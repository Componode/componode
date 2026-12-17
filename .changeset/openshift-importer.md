---
"@componode/core": minor
"@componode/backend": minor
"@componode/agent": minor
"@componode/frontend": minor
"@componode/importer-openshift": minor
---

New OpenShift importer (spec `097-openshift-importer`, ADR-138):

- Inventories a Red Hat OpenShift cluster over its read-only REST API using a
  ServiceAccount token: the Cluster, Projects, Deployments, DeploymentConfigs
  (flagged deprecated), StatefulSets, DaemonSets, CronJobs, Routes and
  PersistentVolumeClaim metadata, with one aggregate Instance per workload.
  Secrets and ConfigMaps are never requested; TLS is always verified (optional
  private-CA credential), redirects are never followed.
- Cluster identity is the ClusterVersion `clusterID` (falling back to
  `sourceKey`, then the canonical API URL), so changing the endpoint keeps the
  same Source. A forbidden inventory kind fails the run rather than retiring
  components; an unserved API group is treated as authoritatively empty.
- New `OPENSHIFT` provider (migration 040), `projectInclude`/`projectExclude`
  globs, `includeSystemProjects`, `environmentLabel`/`environmentMap`, and
  auto-groups: one source group per cluster and one app group per Project.
- New setup guide `docs/importers/openshift.md`, including a minimal list-only
  ClusterRole.
