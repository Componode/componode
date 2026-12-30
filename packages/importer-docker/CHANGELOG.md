# @componode/importer-docker

## 1.0.2

### Patch Changes

- cb86eb5: OpenShift pod-image SBOMs and declared dependency edges (spec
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

- Updated dependencies [21ba7da]
- Updated dependencies [60b31e6]
- Updated dependencies [af9cdf0]
- Updated dependencies [e617918]
- Updated dependencies [816b892]
- Updated dependencies [971af8d]
- Updated dependencies [b8559e9]
- Updated dependencies [cb86eb5]
- Updated dependencies [f985d7e]
  - @componode/core@1.2.0

## 1.0.1

### Patch Changes

- 539a2b6: Docs automation: importer config schemas carry `.describe()` annotations
  surfaced through `GET /importers/{name}/schema`; importer docs
  (`index.md` table + per-page contract blocks) are generated from
  manifests via `docs:importers` and drift-checked in CI along with a
  sidebar-coverage check.
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [5fc108c]
- Updated dependencies [5fc108c]
- Updated dependencies [f3ef2f2]
- Updated dependencies [dc07ca0]
- Updated dependencies [174ab5e]
- Updated dependencies [973dae2]
- Updated dependencies [b3c6eea]
- Updated dependencies [5fc108c]
- Updated dependencies [87879bf]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [7c96dc4]
- Updated dependencies [dc07ca0]
- Updated dependencies [dc07ca0]
- Updated dependencies [a33d4f0]
  - @componode/core@1.1.0
