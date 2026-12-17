---
"@componode/importer-openshift": minor
---

OpenShift observed topology (spec `099-openshift-observed-topology`,
ADR-136 Amendment 3, ADR-138 Amendment 4):

- New opt-in `importObservedTopology` (default off): each workload's instance
  reports the Routes that currently reach it as observed `ATTACHED_TO` facts,
  resolved as the cluster defines it — Route backends (primary and alternate,
  weight `0` ignored) to Service label selectors to running pods to the owning
  workload through owner references. Nothing is inferred from names, hosts,
  annotations, ports or traffic, and a workload scaled to zero reports no
  attachment. The Component Topology tab and Product Supporting infrastructure
  render the facts unchanged.
- Services are read for resolution only and are never imported as components.
  The documented ClusterRole gains read-only `list` on `services` (needed only
  when `importObservedTopology` is on) and still grants nothing on secrets or
  configmaps.
- Enrichment never fails a run or retires data: a Services, pod or controller
  read that cannot complete leaves that Project's workloads without a topology
  update (prior facts are kept) and records an `observedTopology` capability
  marker. Pods and controllers are read once per Project when pod-image SBOMs
  are also enabled.
