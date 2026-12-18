---
"@componode/importer-openshift": minor
---

OpenShift storage-mount and cluster-placement topology (spec
`101-openshift-storage-placement-topology`, ADR-136 Amendment 4, ADR-138
Amendment 6):

- The existing `importObservedTopology` option now also reports, for each
  workload, the PersistentVolumeClaims its running pods mount (with the
  container mount path) and the cluster it runs on, alongside the Routes that
  reach it. Existing Topology tabs and the Product Supporting-infrastructure
  disclosure show them unchanged.
- **No new permission**: mounts and placement come from the pods and claims the
  importer already reads. Ephemeral, ConfigMap, Secret, projected and host-path
  volumes are never reported.
- A mounted claim the run did not import leaves only that workload without an
  update (prior facts kept) with an `observedTopology` marker; a failed read
  never fails a run or retires data.
