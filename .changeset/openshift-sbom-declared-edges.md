---
"@componode/core": minor
"@componode/importer-openshift": minor
"@componode/importer-docker": patch
"@componode/importer-kubernetes": patch
---

OpenShift pod-image SBOMs and declared dependency edges (spec
`098-openshift-sbom-declared-edges`, ADR-138 Amendment 3):

- New opt-in `includePodImageSbom`: reads running pods (mapped to workloads
  through owner references) for the image digests they run and attaches each
  image's CycloneDX/SPDX SBOM attestation to the workload's bill of materials.
  New opt-in `importDeclaredEdges` (requires it) imports the declared
  dependency graph as `DEPENDS_ON` edges onto `LIBRARY` components, marked
  **Added by importer** and hideable.
- SBOM enrichment never fails a run or retires data: a forbidden pod list or a
  failing registry degrades to a capability marker and keeps prior rows and
  edges. Registries are reached anonymously; no pull secret or registry
  credential is ever read from the cluster.
- The documented ClusterRole gains read-only `pods`, `replicationcontrollers`,
  `replicasets` and `jobs` (needed only when `includePodImageSbom` is on) and
  still grants nothing on secrets.
- Core: the shared OCI-referrers resolver now bounds every registry request
  (15 s timeout, 8 MiB response cap), never follows redirects, accepts only
  `https` token realms without userinfo, and sends bearer tokens only to the
  registry that issued the challenge. `fetchImageBom` takes an optional abort
  signal. Applies to the Docker and Kubernetes importers as well.
