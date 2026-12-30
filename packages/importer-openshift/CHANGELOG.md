# @componode/importer-openshift

## 1.2.0

### Minor Changes

- 21ba7da: Hub target registry generalisation (spec `107-hub-target-consolidation`,
  ADR-139):

  - A core target-kind registry now drives the stored-kind check, the API, the
    admin UI and the importer form, so adding a kind (Proxmox, VMware, …) is a
    registry entry, an importer manifest and a migration. See "Adding a target
    kind" in `docs/importer-development.md`.
  - New canonical `/api/v1/hub-targets` management API for every kind (create with
    `kind`, read, edit, enable, disable, test, delete, `POST /hub-targets/probe`
    for kinds that support it) plus `GET /hub-targets/kinds`. `/docker-targets*`
    and `/openshift-targets*` are unchanged, permanent aliases.
  - Migration 042 renames `docker_targets` to `hub_targets` (constraints and
    indexes included; reversible). Existing audit entity types are unchanged.
  - The admin UI has one Targets list, create flow (kind chooser, form generated
    from the importer's profile schema) and detail page. The old Docker targets
    and OpenShift targets page addresses redirect to it.
  - The OpenShift manifest declares `targetAlternativeKey: "endpoint"`; the
    importer form no longer special-cases importers. No new permission, no
    wire-protocol change.

- 60b31e6: Agent-local OpenShift target registry (spec `106-openshift-agent-local-targets`,
  ADR-138 Amendment 11, ADR-116 Amendment 10):

  - An Agent-run OpenShift importer configuration can select a target ID
    (`scope.targetId`) instead of typing a cluster address. The Agent resolves it
    from its own read-only `${SECRETS_DIR}/openshift-targets.json` allowlist
    (`{ "version": 1, "targets": { "<id>": { "endpoint": "https://…" } } }`); the
    Hub validates only the ID's shape and never sees the address. An unknown ID or
    a missing or malformed registry fails the run or credential test with
    `TARGET_RESOLUTION_FAILED`.
  - The mandatory-target workspace policy no longer exempts Agent-run
    configurations: a typed address is refused with `TARGET_REQUIRED`, existing
    Agent-run typed-address configurations keep running and are flagged and counted
    with the Hub-run ones, and a Hub/Agent switch carrying a typed address is a new
    connection.
  - The OpenShift importer is version 1.8.0, so an Agent built before this change
    is refused at handshake; upgrade the Agent image. No wire-protocol change, no
    migration, no new endpoint or permission.

- af9cdf0: Hub-managed OpenShift targets (spec `104-openshift-hub-targets`, ADR-122
  Amendment 2, ADR-138 Amendment 9):

  - Administrators register OpenShift cluster API addresses under
    **Administration → OpenShift targets** (`/api/v1/openshift-targets`: list,
    create, view, edit label/description, enable, disable, test, delete). The
    Hub-managed registry gains a `kind` discriminator (`docker_targets.kind`,
    migration 041); Docker targets and their API are unchanged apart from an
    additive `kind` field.
  - An OpenShift importer configuration can select a target (`scope.targetId`)
    instead of carrying an `endpoint`; exactly one of the two is required.
    Existing configurations keep working with no migration, and Source identity
    is unchanged when a configuration moves between a typed address and a target.
  - The importer form gains a Hub-managed target picker; Agent-run OpenShift
    configurations keep their own endpoint and never use the Hub registry.
  - Manifest fields `targetKind` and `targetRefOptional` (core); importer-openshift
    1.7.0.

- e617918: New OpenShift importer (spec `097-openshift-importer`, ADR-138):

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

- 1110d6d: OpenShift observed topology (spec `099-openshift-observed-topology`,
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

- b4ab696: OpenShift importer: opt-in `importPlatformObjects` (spec `102-openshift-operators-imagestreams-builds`, ADR-138 Amendment 7) imports Operators (one per OLM Subscription, with installed version and phase), ImageStreams and BuildConfigs, and records which Operator manages a workload and which ImageStream its image came from (catalog dependency edges with `importDeclaredEdges`). Needs three extra read-only ClusterRole rules (`operators.coreos.com`, `image.openshift.io`, `build.openshift.io`); Secrets, build logs and individual Builds are never read.
- 971af8d: OpenShift pod-image SBOMs can read private registries (spec
  `103-openshift-registry-credential`, ADR-138 Amendment 8):

  - New optional credential secrets `registryUsername` / `registryPassword` and
    config `registryCredentialHosts` (up to 20 exact `host[:port]` entries). The
    credential is presented only to the listed registries (and the https token
    service they name), never read from the cluster, never sent together with the
    ServiceAccount token, and never forwarded across redirects. An incomplete
    configuration or a rejected credential degrades with a marker; runs still
    complete.
  - `@componode/core`'s OCI resolver gains an optional `credential` option plus
    `normalizeRegistryHost` / `credentialAppliesTo`; behaviour without it is
    unchanged.
  - The setup guide explains how to create a dedicated read-only ServiceAccount for
    the OpenShift internal registry. Importer version 1.6.0.

- b8559e9: OpenShift Route TLS certificate tracking (spec
  `100-openshift-route-tls-certificates`, ADR-137 Amendment 1, ADR-138
  Amendment 5):

  - New opt-in `trackRouteCertificates` (default off): each Route that declares
    its own certificate becomes a Certificate Component with the same stored
    fields, change detection, Needs-attention item and acknowledge flow as Web/API
    certificate tracking. The certificate is read only from the public
    certificate declared in the Route resource already listed — no private key,
    no Secret, no connection to the Route's host, and **no new permission**.
    Routes using the router's default certificate or passthrough have none to
    track and are shown as such; trust is recorded as "not assessed".
  - A Route that stops declaring a certificate is classified
    `CERTIFICATE_NOT_DECLARED` ("Certificate no longer declared"), distinct from
    "TLS removed", and the Component is kept.
  - An unreadable certificate never fails a run or changes a prior record; a
    `routeCertificates` capability marker reports it.
  - `importDeclaredEdges` is now allowed with `trackRouteCertificates` alone; the
    Route's dependency on its certificate uses it.
  - Core: `summarizeDeclaredCertificate`, nullable certificate `trusted`,
    `NOT_DECLARED` observation, and report-only `CERTIFICATE` assets
    (`DiscoveredAsset.reportOnly`). Backend and agent runs skip report-only
    certificate assets that have nothing to record. The certificate panel renders
    "Trust not assessed".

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

- b24e028: OpenShift storage-mount and cluster-placement topology (spec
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

### Patch Changes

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
