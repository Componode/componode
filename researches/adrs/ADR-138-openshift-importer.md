# ADR-138 — OpenShift importer

> **Status:** Ratified (2026-12-17)
> **Research:** `researches/openshift-importer_research.md`
> **Amends:** ADR-013, ADR-026, ADR-065, ADR-116, ADR-119, ADR-120

## Context

OpenShift was listed as a contributor-welcome importer (ADR-026) and the
taxonomy reserves provider `OPENSHIFT` (ADR-013), but no importer or core
constant exists. The `importer-kubernetes` package is a scaffold with no live
workload discovery, and its identity was flagged as colliding across clusters.
Docker is the reference for transport, grouping and capability carriers.

## Decision

1. **Separate package.** `@componode/importer-openshift`, manifest name
   `openshift`, provider `OPENSHIFT` added to core constants. The Kubernetes
   scaffold is unchanged. A small self-contained REST client lives in the new
   package; no code is shared with another importer (ADR-065).
2. **Access.** Raw REST with a bearer token over `node:https` (a per-request CA
   bundle needs it; global `fetch` cannot take one without a new dependency —
   Amendment 1). Read-only paginated
   `list` calls (`limit`/`continue`); no watches, writes, CLI binaries or new
   dependencies.
3. **Execution and credentials.** Hub or Import Agent. The connection is
   carried in the importer config (`endpoint`, https only); the ServiceAccount
   token and optional CA bundle are credentials (ADR-107). No `targetRefKey`
   and no managed target registry — Amendment 1 supersedes the original
   `targetRefKey` + `targetProfileSchema` wording.
4. **Fail-closed security.** TLS verification is always on; custom CA is
   supported; there is no skip-verify option. `Secret` and `ConfigMap` data are
   never requested. Documentation ships a `list`-only `ClusterRole` over the
   inventoried resources and nothing on `secrets`. Tokens never appear in logs,
   errors or `rawConfig`; HTTP error bodies are not echoed.
5. **Source identity.** `ClusterVersion.spec.clusterID`; fallback canonical API
   URL, then admin `sourceKey` (ADR-120). `externalId` is
   `{clusterId}::{project}:{kind}/{name}`; cluster-scoped objects omit the
   project segment.
6. **Version posture.** Target OCP 4.x. 4.12 is a best-effort API-compatibility
   floor, **not** a support claim: Red Hat's supported range is far newer, and
   documentation and tests claim only currently supported releases.
   `DeploymentConfig` is discovered and flagged `deprecated` in `details`.
   An API group that is not served (404) is authoritatively empty and is
   reported through `capabilities` markers; a forbidden (403) inventory kind
   fails the run (Amendment 1).
7. **Inventory (first spec).** Cluster and Project (`CONTAINER_ORCHESTRATION`,
   resourceTypes `Cluster`, `Project`); Deployment, DeploymentConfig,
   StatefulSet, DaemonSet, CronJob (`CONTAINER`, resourceType = Kind); Route
   (`NETWORK`); PersistentVolumeClaim (`STORAGE`, metadata only). Not imported:
   Services, Pods, Jobs, ConfigMaps, Secrets, ImageStreams, BuildConfigs,
   Operators.
8. **Instances.** One aggregate Instance per workload; Pods are never
   Instances. Status from replica availability: all ready `RUNNING`, scaled to
   zero `STOPPED`, unavailable or failed rollout `ERROR`.
9. **Environment.** Config `environmentLabel` (default `environment`) and
   `environmentMap`, read from workload labels then Project labels; fallback
   `OTHER`. Project names are never parsed.
10. **Scoping.** `projectInclude`/`projectExclude` globs; `openshift-*`,
    `kube-*` and `default` excluded unless `includeSystemProjects` is `true`.
    The Cluster component is always emitted.
11. **Grouping.** Manifest `autoGroups: "source"` and `autoAppGroups: true`
    (ADR-129): one source group per cluster and one app group per included
    Project, with an `autoGroup` opt-out.
12. **Capability phasing.** The first spec ships items 1–11 plus docs and
    Playwright. SBOM and `importDeclaredEdges`, observed topology (ADR-136),
    and Route TLS tracking (ADR-137) are separate follow-up specs, each
    ratifying its own surface.

## Consequences

- Core: `OPENSHIFT` added to `component-providers.ts` and the
  `components_provider_check` CHECK rebuilt by migration (ADR-013 pattern).
- Backend and `packages/agent` depend on the new package by manifest import;
  the lockstep importer set grows from 10 to 11 (ADR-065, ADR-116). AGENTS.md,
  `architecture.md` importer labels and the docs oracle follow.
- New `docs/importers/openshift.md`, sidebar entry, generated contract region
  via `docs:importers`; `docs/roadmap.md` updated.
- The `ClusterRole` in the guide must be re-validated by each capability spec.
- The Kubernetes scaffold keeps its `sourceKey` identity; consolidating it
  with this client is deferred until Kubernetes discovery goes live.

## Amendments to earlier ADRs

- **ADR-013**: provider `OPENSHIFT` is added to the core constants and the
  provider CHECK; Project resourceType stays `CONTAINER_ORCHESTRATION`.
- **ADR-026**: OpenShift leaves the contributor-welcome list. The
  "namespace-as-env" wording is superseded in practice by label-based
  environment mapping (item 9), as shipped importers already do.
- **ADR-065 / ADR-116**: `@componode/importer-openshift` joins the hub+agent
  lockstep importer set (11).
- **ADR-119 / ADR-120**: OpenShift identity key is the cluster ID with the
  fallback chain in item 5.

## Rationale

OpenShift's own vocabulary (Project, Route, DeploymentConfig) and its stable
cluster ID do not fit the scaffold's placeholder model, and ADR-065 forbids
sharing code between importers, so a new package is the lowest-risk path.
Cluster identity must survive URL and DNS changes or every `externalId` would
re-key. Aggregate Instances keep catalog churn and run cost proportional to
workloads rather than pods. Fail-closed TLS and never requesting Secrets match
Docker and ADR-084 to ADR-102 structurally rather than by filtering.
Splitting capability carriers into later specs follows how Docker and
Kubernetes shipped.

## Alternatives considered

- **Flavor of the Kubernetes importer** — rejected: no live discovery to
  extend, and OpenShift-native kinds would force an importer-internal
  vocabulary split.
- **`@kubernetes/client-node`** — rejected: adds supply-chain surface for
  read-only `list` calls the codebase already makes with `fetch`.
- **API URL as source identity** — rejected: changes with re-fronting or
  renaming; kept only as fallback.
- **Pod-per-Instance** — rejected: pod names churn every rollout.
- **Parsing environment from Project names** — rejected: convention, not fact.
- **Optional TLS skip-verify** — rejected: Docker is fail-closed; a CA bundle
  covers private PKI.
- **Shipping SBOM, topology and TLS in the first spec** — rejected: each is a
  separate ratified surface and the first spec must stay reviewable.

---

## Amendment 1 — Config-carried connection; inventory kinds fail closed (2026-12-17, spec 097 plan)

Two facts surfaced while planning spec 097 that the original text assumed
otherwise.

1. **Hub-managed targets are Docker-only.** `resolveHubTargetProfile` reads the
   `docker_targets` table and validates against the Docker manifest, and the
   Hub resolves it for *any* manifest declaring `targetRefKey`. An OpenShift
   manifest with `targetRefKey` would fail on the Hub. Generalizing managed
   targets is a separate surface. **Decision:** the OpenShift connection is
   config-carried, Kubernetes-style — `endpoint` (https only) in the importer
   scope, `token` and optional `caCert` as credentials. No `targetRefKey`, no
   `targetProfileSchema`. Safeguards replacing the Agent-side allowlist: https
   only, no userinfo in the URL, redirects never followed, TLS verification
   always on, and the token is sent only to the configured host. Importer
   configs already require the importer-edit permission. A generalized managed
   target registry for OpenShift is a follow-up spec.
   `sourceKey` stays an optional identity pin: the fallback chain is cluster
   ID → `sourceKey` (when set) → canonical `endpoint`.
2. **Retirement is all-or-nothing per completed run.** A COMPLETED run retires
   every membership its Source did not report; the run contract has no
   partial-run signal. Degrading a forbidden inventory kind (skip and carry on)
   would therefore retire every existing Component of that kind. **Decision:**
   - 404 on an API group (not served, e.g. Routes or DeploymentConfigs on a
     non-OpenShift cluster) means *no objects* — emit none and record
     `capabilities.<kind> = UNAVAILABLE`.
   - 403 on a Project, workload, Route or PVC list **fails the run** with a
     non-secret message naming the kind and the missing permission. Prior
     inventory is untouched.
   - 403/404 on enrichment that never gates a Component (`ClusterVersion` for
     identity, `Infrastructure` for cluster facts) degrades via
     `capabilities` markers (`FORBIDDEN`/`UNAVAILABLE`) and identity falls
     back.
   - A list that cannot be completed (expired continue token, truncated page)
     fails the run rather than reporting a partial inventory as complete.
3. **Transport.** `node:https` with the configured `ca`, because the global
   `fetch` cannot accept a per-request CA bundle without `undici` as a new
   dependency. `rejectUnauthorized` is never disabled.

**Amends**: ADR-056 A1 / ADR-116 A5 usage (importer does not declare
`targetRefKey`); ADR-138 items 2, 3, 5, 6.

---

## Amendment 2 — Namespaces are the authoritative Project list (2026-12-17, live-cluster finding)

Against a real cluster, the OpenShift `projects` API returned 1 Project to a
list-only ServiceAccount that could list 87 namespaces and 131 workloads: the
API returns only the Projects the caller can *read*, not every Project the
`list` verb covers. Taking the Project set from `projects` silently dropped
almost the whole inventory.

1. The importer lists `namespaces` as the authoritative set and overlays the
   OpenShift Project object (richer metadata) wherever it is readable. A 404
   on the `projects` API still means a non-OpenShift cluster.
2. `namespaces` `list` is therefore required, not a fallback; a forbidden or
   incomplete namespace list fails the run (inventory fails closed, Amendment 1).
3. The documented ClusterRole is unchanged (it already granted `namespaces`
   `list`); the guide now states it is required and must be bound with a
   `ClusterRoleBinding`.

**Amends**: ADR-138 item 10 (Project discovery).

---

## Amendment 3 - Pod-image SBOM and declared-edge carrier (2026-12-17, spec 098)

Item 12 deferred SBOM and `importDeclaredEdges` to a follow-up that ratifies its
own surface. This amendment ratifies it. Spec 098 makes `importer-openshift`
the fifth declared-edge carrier (ADR-133) and the third importer, after Docker
and Kubernetes, to attach container-image SBOMs to workloads (ADR-131).

1. **Opt-in config.** `includePodImageSbom` (default `false`) and
   `importDeclaredEdges` (default `false`, requires `includePodImageSbom`).
   The manifest declares `declaredEdgesConfigKey: "importDeclaredEdges"`; the
   manifest version moves to `1.1.0`. No new secret, no registry-credential
   field and no TLS-skip option.
2. **New read-only permissions, only when `includePodImageSbom` is on.** `list`
   on `pods` and `replicationcontrollers` (core), `replicasets` (apps) and
   `jobs` (batch). Nothing on `secrets`, `configmaps`, `serviceaccounts`,
   `imagestreams` or `buildconfigs`, and no write or `watch` verb. The guide's
   `ClusterRole` carries them and a unit test checks every request the importer
   makes against it (re-validation required by this ADR's Consequences).
3. **Digests come from running pods.** Pods map to the imported workload through
   `ownerReferences` only (Pod to ReplicaSet to Deployment, Pod to
   ReplicationController to DeploymentConfig, Pod to Job to CronJob, direct for
   StatefulSet and DaemonSet), never through names. The pod-reported `imageID`
   is the resolved digest; a tag-only reference cannot query OCI referrers.
4. **Failure policy: enrichment is not inventory.** This is a scoped exception to
   Amendment 1. Amendment 1 fails the run on a forbidden or incomplete
   *inventory* list because retirement is all-or-nothing and an absent
   Component is retired. Pods, controllers and registries never gate a
   Component, so a forbidden, unserved, incomplete or failing pod/controller
   list or registry fetch **does not fail the run** and does not retire
   anything: the affected workloads carry a `bomInventory` capability marker
   (and the Cluster a `podImageSbom` marker) and omit `bomEntries` and
   `relationships`, which is the established keep-prior-rows signal (ADR-057
   Amendment 1). 401 and TLS failures still fail the run. When a workload
   resolves at least one image, the resolved set is authoritative for it (a
   sibling image that no longer resolves retires its rows and edges), matching
   specs 073 and 079.
5. **Registries are reached anonymously.** SBOMs are read through the shared
   core OCI-referrers resolver with anonymous pull. No credential is ever read
   from the cluster (pull Secrets, ServiceAccount `imagePullSecrets`) and the
   ServiceAccount token is never sent to a registry. Private registries,
   including the OpenShift internal registry in most clusters, degrade with a
   marker. An explicit, user-supplied registry credential is a recorded
   follow-up with its own credential schema (ratified by Amendment 8).
6. **ImageStreams.** ImageStream, ImageStreamTag and BuildConfig objects remain
   not imported (item 7 unchanged). Images that came through an ImageStream are
   in scope only through the digest their pods report.
7. **Resolver hardening.** Registry hosts and token realms originate from image
   references a workload author controls, so the shared resolver in
   `packages/core` gains a per-request timeout (15 s), a response size cap
   (8 MiB), no redirect following, an `https`-only token realm without userinfo,
   and bearer tokens sent only to the registry host that issued the challenge.
   `fetchImageBom` accepts an optional abort signal. The change is additive and
   applies to the Docker and Kubernetes importers as well. A private-address
   blocklist is deliberately not added: in-cluster registries live on private
   addresses, and DNS rebinding/egress remain the deployer-side residual
   documented in ADR-106.
8. **Bounds.** At most 500 distinct images per run (first-seen order), fetch
   concurrency 4, each digest fetched once per run, and the pod-image pass reads
   only the Projects the workload inventory already selected.
9. **Emission.** Workload assets carry `bomEntries` (evidence detail
   `openshift:pod-spec:image:<image>`); with the edge opt-in they carry
   `relationships[]` present exactly when `bomEntries` is, and the run yields one
   `LIBRARY` asset per normalized purl with the run-wide `package -> package`
   edge union. `package -> SUBJECT` edges resolve to `docker-image:{digestRef}`,
   which no OpenShift run yields, so they drop under same-run resolution.

10. **Accepted risk: registry egress.** Registry hosts come from workload image
    references and token realms from registry challenges, both
    workload-author-controlled, and the internal registry
    (`image-registry.openshift-image-registry.svc`) must stay reachable, so no
    blanket private-address block is applied. Exposure is bounded instead:
    opt-in only, anonymous `GET`s, https-only token realms without userinfo,
    no redirects, a 15 s timeout covering headers and body, an 8 MiB cap, the
    cluster token never sent, and run-wide image and concurrency limits. An
    egress allowlist is a possible later hardening.

**Amends**: ADR-138 items 4, 7 and 12 (and Amendment 1 item 2, scoped to
enrichment). **Refines**: ADR-057 Amendment 1 (field presence used as the
authority signal for a fifth importer), ADR-131 (evidence-detail naming for a
third pod-image carrier), ADR-133 (carrier list).

---

## Amendment 4 - Observed-topology carrier (2026-12-17, spec 099)

Item 12 deferred observed topology (ADR-136) to a follow-up that ratifies its
own surface. This amendment ratifies it. Spec 099 makes `importer-openshift`
the second observed-topology carrier, after Docker.

1. **Opt-in config.** `importObservedTopology` (default `false`, independent of
   `includePodImageSbom` and `importDeclaredEdges`). The key name is the one the
   backend already reads for topology write gating and visibility, so no
   backend or frontend change is needed. Manifest and importer version move to
   `1.2.0`. No new secret.
2. **Relation and direction.** Only `ATTACHED_TO`, from a workload's aggregate
   instance to the Route component that currently reaches it (ADR-136
   Amendment 3). No `RUNS_ON` or `MOUNTS` is emitted; storage-mount and
   placement topology remain follow-ups.
3. **Evidence basis: live pods.** The importer matches each backend Service's
   label selector against the labels of **running pods** and maps pods to
   workloads through owner references (the spec 098 mapping, shared). It does
   not match the selector against declared pod-template labels, which miss
   labels the cluster injects at runtime (for example DeploymentConfig pod
   labels) and would silently drop real attachments. Consequence: a workload
   scaled to zero reports an authoritative empty set.
4. **Resolution rules.** Route backends are `spec.to` plus
   `spec.alternateBackends`; backend `kind` must be `Service` or absent; weight
   `0` is excluded. A Service qualifies only with a non-empty all-string
   selector and a type other than `ExternalName`. Pods that are `Succeeded`,
   `Failed`, or being deleted do not count; readiness does not gate the fact.
   Targets are limited to Routes yielded in the same run. Nothing is inferred
   from names, hosts, annotations, ports, or traffic.
5. **Services are read, not imported.** They never become components,
   instances, memberships, or group members; item 7's "Not imported: Services"
   stands. Service addresses, endpoints, and selectors are never stored,
   emitted, or logged.
6. **New read-only permission.** `list` on `services` (core group), requested
   only when `importObservedTopology` is on. Pods, ReplicaSets,
   ReplicationControllers, and Jobs (Amendment 3 item 2) are now used when
   either `includePodImageSbom` or `importObservedTopology` is on and are read
   **once per Project** when both are. Nothing on `secrets` or `configmaps`; no
   write or `watch` verb. The guide's `ClusterRole` carries the rule and the
   coverage test checks every request against it.
7. **Failure policy: enrichment is not inventory** (scoped extension of
   Amendment 3 item 4). A forbidden, unserved, incomplete, or failing Services
   or shared pod read does not fail the run or retire anything: that Project's
   workloads omit `observedTopology` (ADR-136 presence semantics preserve prior
   claims) and carry `details.capabilities.observedTopology`; the Cluster
   carries the worst marker. 401, TLS, and abort still fail the run, and
   Route/inventory lists keep Amendment 1 behavior.
8. **Opt-off is inert.** With the option off no Services request is made and
   output is identical to spec 098.

**Amends**: ADR-138 items 7 and 12 (Services remain unimported; topology
carrier delivered) and Amendment 3 item 2 (shared pod read). **Refines**:
ADR-136 (carrier list and the meaning of `ATTACHED_TO` to a Route; see
ADR-136 Amendment 3).

---

## Amendment 5 - Route TLS certificate carrier (2026-12-18, spec 100)

Item 12 listed Route TLS tracking (ADR-137) as a follow-up. This amendment
ratifies it for `importer-openshift`.

1. **Opt-in config.** `trackRouteCertificates` (default `false`). Manifest and
   importer version move to `1.3.0`; existing scopes parse unchanged.
2. **Evidence and limits.** Only the public certificate declared in the Route
   resource the importer already lists (`tls.certificate`). The importer never
   reads `tls.key`, any Secret or ConfigMap, the Route's CA certificates, and
   never connects to the Route's host. Routes using the router's default
   certificate, passthrough termination, or a Secret-held certificate have none
   to track and are reported as having none; they are never guessed.
3. **No new RBAC.** The documented ClusterRole is unchanged; a Route-certificate
   run makes no request beyond a plain run (asserted in `rbac-coverage`).
4. **One Certificate Component per declaring Route**, identity `<route
   externalId>:tls`, provider `OPENSHIFT`, resource type `tls:certificate`,
   health-neutral. Assets are `reportOnly` (ADR-137 Amendment 1) so Routes that
   never declared a certificate create nothing.
5. **Degradation.** An unreadable certificate never fails or retires anything:
   the Route is imported, the prior certificate record is left untouched, the
   Route's dependency edge is kept (still declared; see item 6), and `details.capabilities.routeCertificates`
   records `UNAVAILABLE` on the Route and the Cluster with a fixed, content-free
   message. Failures that already fail a run (401, TLS to the cluster, abort,
   Route/inventory 403) are unchanged.
6. **Declared-edge gate.** The Route's `DEPENDS_ON` edge to its certificate uses
   the existing `importDeclaredEdges` key (ADR-133). Its validity refine becomes
   "requires `includePodImageSbom` or `trackRouteCertificates`". `relationships`
   is present for every inspected Route: the dependency while a certificate is
   declared or unreadable, an empty set when not declared. An unreadable
   certificate keeps declaring the edge because the edge pass is run-wide; the
   target resolves only when the Certificate Component already exists.
7. **Surfaces.** The Certificate Component, change history, Needs-attention item
   and acknowledge flow are the ADR-137 ones; no backend endpoint, OpenAPI or
   schema change.

**Amends**: ADR-138 item 12 (Route TLS tracking delivered) and Amendment 3
(`importDeclaredEdges` validity). **Refines**: ADR-137 (see its Amendment 1).

---

**Amended by**: Amendment 6 below.

## Amendment 6 - Storage-mount and cluster-placement topology (2026-12-18, spec 101)

Amendment 4 item 2 deferred `RUNS_ON` and `MOUNTS`. This amendment ratifies
them under the same `importObservedTopology` switch.

1. **Option and version.** No new config key: the existing
   `importObservedTopology` now reports three relations. Manifest and importer
   version move to `1.4.0`; existing scopes parse unchanged. The option
   description names all three.
2. **`RUNS_ON`.** One per workload aggregate instance, targeting the Cluster
   component the same run yields (`Cluster/cluster`). Nodes are not imported, so
   placement is cluster-level only. It is reported for every workload of a
   fully-read Project, including one scaled to zero, because placement
   describes where the workload is defined.
3. **`MOUNTS`.** From **live pods** owned by the workload (the spec 098 owner
   mapping): a pod's `persistentVolumeClaim` volumes joined by volume name to
   the `volumeMounts` of its `containers` and `initContainers`. The destination
   is the container `mountPath`. Entries are unique per (claim, path); a
   StatefulSet reports the union of its pods' claims. Targets resolve only to
   PersistentVolumeClaim components yielded for the same Project in the same
   run.
4. **Not reported.** emptyDir, ConfigMap, Secret, projected, downward API,
   host-path and generic ephemeral volumes; claim volumes no container mounts;
   sub-paths; volume names. Finished, terminating and unowned pods contribute
   nothing.
5. **Failure granularity** (extends Amendment 4 item 7). A failed or incomplete
   pod, controller or Service read still omits `observedTopology` for the whole
   Project's workloads, now including placement and mounts, so one
   authoritative set is never partly replaced. A mounted claim that is not
   among the Project's yielded claims, or a mount without a path, makes **only
   that workload** omit the field (prior claims preserved) and carry an
   `UNAVAILABLE` `observedTopology` marker whose message names the Project but
   never the claim; the Cluster carries the worst marker. A mount path longer
   than 1024 characters is treated the same way (it is stored in a unique
   index with the claim identity, and is never truncated).
6. **No new RBAC or surface.** Pods and claims are already read; the ClusterRole
   in the guide is unchanged and nothing is requested on secrets or configmaps.
   No backend, frontend, endpoint or schema change.
7. **Log.** The counts-only line gains `placedWorkloads`, `mountedClaims` and
   `unresolvedWorkloads`.

**Amends**: Amendment 4 item 2 (no `RUNS_ON`/`MOUNTS`). **Refines**: ADR-136
(see its Amendment 4).

---

## Amendment 7 - Operators, ImageStreams and BuildConfigs (2026-12-18, spec 102)

Decision 7 ("Not imported: ... ImageStreams, BuildConfigs, Operators") and
Amendment 3 item 6 deferred these kinds. This amendment ratifies them behind a
new opt-in.

1. **Option and version.** New config key `importPlatformObjects` (default
   `false`); with it off, requests and output are unchanged. Manifest and
   importer version move to `1.5.0`. The `importDeclaredEdges` refinement now
   also accepts `importPlatformObjects` as an edge source (a sixth producer of
   the ADR-133 carrier; no new relation type).
2. **Inventory.** Operator (`CONTAINER_ORCHESTRATION`, resourceType `Operator`,
   one per OLM Subscription, externalId `Operator/{package}@{namespace}`, one
   aggregate Instance whose status derives from the installed
   ClusterServiceVersion phase: `Succeeded` `RUNNING`, other phases `ERROR`, no
   installed version `STOPPED`); ImageStream (`PACKAGE_REGISTRY`, resourceType
   `ImageStream`, per Project); BuildConfig (`JOB`, resourceType
   `BuildConfig`, per Project). ImageStreams and BuildConfigs carry no Instance.
   No new category or provider.
3. **Scope.** ImageStreams and BuildConfigs follow the Project filters.
   Subscriptions are cluster-scoped reads and are exempt from the default
   system-Project exclusion (OLM installs into `openshift-operators`); explicit
   `projectInclude`/`projectExclude` still apply to their namespace.
4. **Reads.** Subscriptions are listed once cluster-wide; each installed
   ClusterServiceVersion is read by name (`get`), never listed, so per-namespace
   copies are not fetched. ImageStreams and BuildConfigs are listed per
   Project. Individual Builds, ImageStreamTags, CatalogSources, OperatorGroups,
   InstallPlans, Secrets and ConfigMaps are never requested.
5. **Failure policy** (extends Amendment 1). All three API groups are optional
   groups: 404 is authoritatively empty and sets `capabilities.operators` /
   `imageStreams` / `buildConfigs` plus a Cluster-level `platformObjects`
   marker; 403 or an incomplete list fails the run and retires nothing.
6. **Relationships.** Facts always appear in details (`catalogSourceHealthy`, `managedBy`,
   `imageStreams`, `inputImageStream`, `outputImageStream`, `gitSource`);
   `DEPENDS_ON` edges are declared only when `importDeclaredEdges` is on:
   workload to Operator (workload `ownerReferences` to a ClusterServiceVersion
   in the Subscription's namespace), workload to ImageStream (a live pod's image
   digest recorded by exactly one same-Project ImageStream; ambiguity links
   nothing), BuildConfig to the ImageStreams it builds from and into. The edge pass is run-wide,
   so an edge whose evidence is not found in a run (for example pods unreadable)
   is retired by that completed run, and a pod read that does not complete sets
   the Cluster `platformObjects` marker to `UNAVAILABLE`. No `SOURCES_FROM` is declared: this
   importer yields no repository component, so the Git source URL (userinfo,
   query and fragment removed) is a detail only.
7. **Allowlist.** Webhook secrets, `sourceSecret`, `pullSecret`, `pushSecret`,
   strategy `env`, annotations and build logs are never copied.
8. **RBAC.** The guide's ClusterRole gains `list` on `subscriptions`, `get` on
   `clusterserviceversions`, `list` on `imagestreams` and `buildconfigs`
   (groups `operators.coreos.com`, `image.openshift.io`, `build.openshift.io`),
   documented as needed only with the option; the pod and controller rules are
   now also used by it (workload-to-ImageStream matching). Still no `secrets`,
   `configmaps`, `builds`, write or `watch` access.
9. **Log.** A counts-only line reports `operators`, `imageStreams`,
   `buildConfigs`, `managedWorkloads` and `imageLinkedWorkloads`.

**Amends**: decision 7 (not-imported list) and Amendment 3 item 6. **Refines**:
ADR-133 (sixth declared-edge producer, no new relation type).

## Amendment 8 - Explicit registry credential (2026-12-18, spec 103)

Amendment 3 items 1 and 5 kept registries anonymous and recorded an explicit,
user-supplied registry credential as a follow-up with its own credential
schema. This amendment ratifies it. Everything else in Amendment 3 stands.

1. **Surface and version.** Two optional integration secrets, `registryUsername`
   and `registryPassword` (both or neither), and one config key
   `registryCredentialHosts` (array of `host` or `host:port`, at most 20, each
   at most 253 characters, no scheme, path, userinfo or wildcard; default `[]`).
   Manifest and importer version move to `1.6.0`. The credential is used only
   when `includePodImageSbom` is on. It is a user-supplied integration secret
   (ADR-107): encrypted in the `credentials` table, write-only over the API,
   never read from the cluster, never logged or copied to assets or markers.
   Amendment 3 item 1's "no registry-credential field" now reads: no field other
   than these.
2. **Where it may be sent.** A registry host is credentialed only when it
   exactly matches (case-insensitive, canonical `host[:port]`, default port
   dropped, no wildcards) a listed host. For a `Bearer` challenge the credential
   is presented as `Basic` authorization to the token realm the listed
   registry named, and only when that realm is `https` and carries no userinfo;
   the issued token is then sent to the registry host only. For a `Basic`
   challenge from a listed registry it is presented to that registry over
   `https`. Redirects are never followed, so it cannot be forwarded. Docker
   Hub's hard-coded token realm is credentialed only when Docker Hub is listed
   (`registry-1.docker.io`, with `docker.io` and `index.docker.io` accepted as
   aliases of that host). Residual risk: a listed registry chooses its own https
   token service, so a compromised listed registry can direct the credential to
   that service; list only registries you trust with it. The importer's own ServiceAccount token is still never sent to a
   registry (Amendment 3 item 5 stands for it).
3. **Shared resolver (extends Amendment 3 item 7).** `RegistryFetchOptions` in
   `packages/core` gains an optional `credential` (`{ username, secret, hosts }`)
   and core exports `normalizeRegistryHost` and `credentialAppliesTo`. Without a
   credential, requests are byte-for-byte as before; the Docker and Kubernetes
   importers pass none.
4. **Failure policy.** A rejected credential (401/403 after it was presented)
   is an authentication failure surfaced as `FORBIDDEN` with the message
   `registry authentication failed for {registry}`; it follows Amendment 3 item
   4 (enrichment only - the run completes and nothing is retired). An incomplete
   configuration (one secret, secrets without hosts, hosts without secrets)
   leaves registries anonymous and sets the Cluster `podImageSbom` marker to
   `UNAVAILABLE` with `registry credential configuration is incomplete`.
   `testSecrets` rejects exactly one of the two secrets and never contacts a
   registry.
5. **Not changed.** No new RBAC, no new endpoint, no schema change, one
   credential per configuration, no per-host credentials and no credential
   discovery from `imagePullSecrets`. Hub-managed OpenShift targets remain a
   separate follow-up.

## Amendment 9 — Optional Hub-managed target (spec 104)

Amendment 1 item 1 made the connection config-carried because the Hub
registry was Docker-only and said "a generalized managed target registry for
OpenShift is a follow-up spec". ADR-122 Amendment 2 generalizes it; this
amendment lets an OpenShift configuration use it.

1. **Either/or connection.** The OpenShift config carries **exactly one** of
   `endpoint` (as before) or `targetId` (new, 1–200 chars) selecting an enabled
   `OPENSHIFT` Hub target. `endpoint` becomes optional; a refinement rejects
   both and neither. Existing configurations are valid unchanged; there is no
   migration, and a typed `endpoint` remains supported (making targets
   mandatory is a possible later hardening).
2. **Manifest.** `targetRefKey: "targetId"`, `targetKind: "OPENSHIFT"`,
   `targetRefOptional: true`, `targetProfileSchema` = strict `{ endpoint }`.
   `targetRefOptional` means the reference may be absent: the Hub skips
   resolution and an Agent never requires it. This supersedes Amendment 1's
   "no `targetRefKey`, no `targetProfileSchema`" for the Hub path only;
   Agent-bound configs may not carry `targetId` (`400 VALIDATION_FAILED`) and
   keep the config-carried endpoint, since an Agent never reads the Hub
   registry (switching executor clears the selection and credentials).
3. **Resolution.** The importer reads `context.resolveTarget(targetId)` — the
   Hub's registry profile — and validates it again with the same schema before
   any network use. All Amendment 1 safeguards (https only, no userinfo,
   redirects never followed, verified TLS, token sent only to that host) apply
   to the resolved address exactly as to a typed one. `testSecrets` takes the
   endpoint from the config or the resolved profile.
4. **Identity unchanged.** Source identity is still cluster ID → `sourceKey` →
   canonical resolved endpoint, so moving a configuration between a typed
   address and a target for the same cluster keeps its Source, memberships and
   history.
5. **Save/run checks.** Save-time: the target exists, is enabled and is of kind
   `OPENSHIFT` (`TARGET_NOT_FOUND` / `TARGET_DISABLED`), and the linked
   `STORED` credentials cover `token` (`CREDENTIAL_MISSING_KEY`). Dispatch:
   a target disabled or deleted after save fails the run with
   `TARGET_DISABLED` / `TARGET_NOT_FOUND`; disabling cancels active runs
   (`cancelReason TARGET_DISABLED`). The dispatch gate is now manifest-driven
   instead of keyed on the importer name `docker`.
6. **Not changed.** No new RBAC or cluster permission, no new importer
   capability, one target per configuration, no multi-cluster discovery, and
   no stateless `probe` endpoint for OpenShift.

**Amends**: Amendment 1 item 1; ADR-056 A1 / ADR-116 A5 usage (an optional
`targetRefKey` is now declared by OpenShift).

**Amended by ADR-138 Amendment 11**: Agent-bound configs may now carry `targetId`, resolved from the Agent-local registry (spec 106).

**Amended by ADR-139**: the importer form's typed-alternative key (`endpoint`) is manifest-declared via `targetAlternativeKey` (spec 107).


## Amendment 10 — Workspace policy: mandatory Hub-managed target (spec 105)

Amendment 9 item 1 kept the typed `endpoint` as an equal alternative to a
selected target. Organisations that treat the target registry as an allowlist
need to close that door, so this amendment adds an opt-in workspace policy.

1. **Setting.** `requireOpenshiftTarget` (boolean, default `false`) joins the
   typed workspace settings (`app_settings`, no migration, no env override). It
   is written through `PATCH /settings` and read through `GET /settings`, both
   `settings:update` (ADMIN). `GET /settings/importer-policy` (same permission,
   side-effect free) returns `{ policy: { requireOpenshiftTarget,
   nonCompliantConfigCount } }`; the count is derived (never stored) and is 0
   while the setting is off.
2. **Save-time enforcement only.** With the setting on, creating or updating a
   Hub-run (`agentId` null) OpenShift configuration is refused with
   `400 TARGET_REQUIRED` unless it selects a target. A typed endpoint is
   accepted solely on an update that leaves an existing Hub-run config's
   `scope.endpoint` unchanged (so label, schedule, pause and filter edits still
   save). Agent-bound configs and every other importer are exempt; an
   Agent to Hub switch with a typed address is refused. The check runs inside
   the save transaction and reads the setting from it, so concurrent toggles
   are evaluated against committed state. It extends, and does not replace, the
   either/or rule of Amendment 9 item 1.
3. **Runs are never gated.** Existing address-carrying configurations keep
   running; they are flagged "typed address - not allowed by workspace policy"
   in the importer list/detail and counted next to the setting. Converting one
   to a target keeps its Source (identity is the cluster ID, Amendment 9 item 4).
4. **Error code.** `TARGET_REQUIRED` (400) is added to the core error-code set.
5. **Audit.** The existing `settings`/`updated` entry gains
   `requireOpenshiftTargetPrevious` and `nonCompliantOpenshiftConfigs` when the
   setting is in the patch.
6. **Not changed.** No new permission, config endpoint, importer capability or
   schema; the Agent-local registry and target consolidation are separate
   follow-ups.

**Amends**: Amendment 9 item 1; refines ADR-071 (error-code set).

**Amended by ADR-138 Amendment 11** (below): the policy now also covers Agent-run configurations (spec 106).

## Amendment 11 — Agent-local OpenShift target registry (spec 106)

Amendment 9 item 2 kept Agent-run configurations on a typed `endpoint` because an
Agent never reads the Hub registry, and Amendment 10 item 2 exempted them from the
workspace policy. This amendment gives Agents the allowlist model Docker already
has (ADR-116 A5), so both exemptions end.

1. **Agent registry.** An Agent resolves OpenShift target IDs from
   `${SECRETS_DIR}/openshift-targets.json` — `{ "version": 1, "targets": { "<id>":
   { "endpoint": "https://…" } } }` — read-only, read fresh per job and per
   credential test; its keys are the complete allowlist. The profile is the same
   strict `{ endpoint }` as a Hub OpenShift target (Amendment 9 item 2); the
   importer re-validates it with the same schema and Amendment 1 safeguards before
   any network use. The Hub never stores, receives or logs these addresses.
2. **Agent-bound `targetId`.** The "Agent-bound configs may not carry `targetId`"
   rule of Amendment 9 item 2 is removed. An Agent-bound config carries exactly one
   of `endpoint` or `targetId`; for `targetId` the Hub validates the shape only
   (trimmed, 1–200 chars) and never consults the Hub registry. Hub-run checks
   (exists, enabled, kind) are unchanged.
3. **Scope-aware Agent resolution.** An *optional* manifest target reference
   (`targetRefOptional`) is resolved on the Agent iff the config scope carries it;
   an address-carrying Agent config resolves nothing. A required reference
   (Docker) is unchanged. A present-but-blank value, a missing/unreadable/
   malformed file and an unknown ID all fail with `TARGET_RESOLUTION_FAILED`
   (job NACK and credential-test reply), non-secret, without taking the Agent
   down. The Hub dispatch gate mirrors the blank-value check before enqueue.
4. **No protocol change.** `AGENT_PROTOCOL_VERSION` stays 5; the manifest version
   becomes 1.8.0, so the lockstep handshake refuses an Agent that predates this
   behavior instead of letting it ignore the ID.
5. **Policy covers both executors.** With `requireOpenshiftTarget` on, saving an
   Agent-run config with a typed endpoint is refused `400 TARGET_REQUIRED`; a
   typed endpoint is accepted only when an existing config keeps the **same
   executor kind and the same endpoint** (so Hub↔Agent switches are new
   connections). The derived non-compliant count, the importer list/detail flag
   and the audit field `nonCompliantOpenshiftConfigs` now include Agent-run
   configs. Existing Agent-run typed configs keep running (grandfathered).
6. **Not changed.** No new permission, endpoint, schema or migration; target
   consolidation and multi-cluster discovery remain separate follow-ups.

**Amends**: Amendment 9 item 2; Amendment 10 items 2 and 6; refines ADR-116 A5
(profile envelope — see ADR-116 Amendment 10).
---

**Amended by ADR-122 Amendment 2**: OpenShift targets share the Hub registry through a `kind` discriminator.

**Amended by ADR-138 Amendment 10** (above): the typed endpoint can be made unavailable by workspace policy (spec 105).
