# OpenShift Importer Research

> **Research tracking**
> - **Status:** `implemented`
> - **Grilling:** `complete`
> - **Decisions:** `ADR-138`
> - **Implementation:** `specs/097-openshift-importer` through `specs/106-openshift-agent-local-targets`
> - **Refreshed by:** none
> - **Superseded by:** none
> - **Next action:** `none`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** The OpenShift importer and its ratified inventory, SBOM/topology, certificate, storage, platform-object, registry-credential, and target-execution follow-ups shipped.

**Purpose:** Assess Red Hat OpenShift Container Platform (OCP) as an importer
source and propose the design for a read-only `openshift` Componode importer
that follows the established importer UX and capabilities.

**Scope:** API surface, Component mapping, identity, security, transport,
grouping, and capability phasing. Research only — no code or schema changes.
Decisions were settled in a grilling session on 2026-12-17 and are ratified in
[ADR-138](./adrs/ADR-138-openshift-importer.md). Where this document and the
ADR differ, the ADR wins. Reviewed 2026-12-17.

## Executive view

OpenShift is Kubernetes plus an OpenShift-specific API layer. A Componode
importer gets the most value from the pieces that map cleanly onto the
Composable Product Model: **Projects** (application boundary), **workloads**
(the things that run), **Routes** (how they are exposed) and **PVCs** (what
they store on). Everything is readable through the cluster's REST API with a
ServiceAccount token, so the importer needs no SDK and no CLI binary.

The existing `importer-kubernetes` package is a **scaffold** (placeholder
component per configured resource type; live calls only for pod-image SBOMs —
see `docs/importers/kubernetes.md`), so there is no live Kubernetes discovery
to extend. The OpenShift importer is therefore a new, self-contained package
that is also the first real Kubernetes-family inventory in the catalog.

## Repository context

| Fact | Source |
| ---- | ------ |
| OpenShift was named a contributor-welcome importer; Project is a `CONTAINER_ORCHESTRATION` component with provider `OPENSHIFT` | ADR-026; `component_taxonomy_research.md` §7.2; ADR-013 |
| `OPENSHIFT` is **not yet** in `component-providers.ts` (only `KUBERNETES`) | `packages/core/src/constants/component-providers.ts` |
| Kubernetes importer is a scaffold; cluster identity was flagged as missing before live discovery | `docs/importers/kubernetes.md`; `docker-importer-research.md` |
| Importers must not import each other; shared code lives in `core` | ADR-065 |
| Docker is the reference for transport (`targetRefKey`, target profile), auto-groups, app groups, SBOM/edge/topology carriers, environment mapping | ADR-116, 121, 122, 129, 133, 136; `docs/importers/docker.md` |
| Docker's transport is fail-closed: no plaintext TCP, no TLS skip-verify | `packages/importer-docker/src/transport.ts`, `context-store.ts` |

## OpenShift API facts used

All claims are from Red Hat documentation; verify field-level details against
the API reference for the exact release before implementing.

- **Cluster identity.** `ClusterVersion` (`config.openshift.io/v1`)
  `spec.clusterID` is a required RFC 4122 UUID that "uniquely identifies this
  cluster"
  ([ClusterVersion, OCP 4.19](https://docs.redhat.com/en/documentation/openshift_container_platform/4.19/html/config_apis/clusterversion-config-openshift-io-v1)).
- **Project.** An OpenShift Project is an alternative representation of a
  Kubernetes namespace with added multi-tenancy annotations
  ([Project APIs, OCP 4.21](https://docs.redhat.com/en/documentation/openshift_container_platform/4.21/observability/project_apis/project-apis)).
- **DeploymentConfig.** Deprecated since 4.14; still supported, no removal
  planned at the time of the notice; Deployment objects are the recommended
  replacement
  ([Red Hat KB 7041372](https://access.redhat.com/articles/7041372);
  [OCP 4.21 Deployments](https://docs.redhat.com/en/documentation/openshift_container_platform/4.21/html/building_applications/deployments)).
- **Route.** `route.openshift.io/v1` Route; `spec.host` is immutable after
  creation; `spec.tls.termination` is `edge`, `reencrypt` or `passthrough`
  ([Route API, OCP 4.17](https://docs.redhat.com/en/documentation/openshift_container_platform/4.17/html/network_apis/route-route-openshift-io-v1)).
  Passthrough routes terminate TLS at the backend, so the control plane holds
  no certificate for them.
- **Support lifecycle.** Even-numbered minors are EUS releases. As of this
  review 4.18 is past maintenance and in EUS (to 2027-02-25), and 4.16's
  second EUS term runs to 2027-06-27
  ([Red Hat OpenShift lifecycle](https://access.redhat.com/support/policy/updates/openshift);
  [lifecycle and EUS detail](https://www.redhat.com/en/resources/openshift-product-lifecycles-and-eus-detail)).
  **Correction to the grilling session:** 4.12 is *not* the oldest supported
  release — it is far past standard support. The ADR therefore treats 4.12 as a
  best-effort API-compatibility floor, not a support claim.

## Proposed design (summary of ADR-138)

### Package, access, execution

- New `@componode/importer-openshift`, manifest `openshift`, provider
  `OPENSHIFT`. The Kubernetes scaffold is untouched; a small self-contained
  REST client lives in the new package (ADR-065).
- Raw REST with `fetch` and a bearer token; read-only paginated `list` calls
  (`limit`/`continue`). No `oc`/`kubectl`, no `@kubernetes/client-node`, no
  watches, no writes.
- Hub or Import Agent. The connection is config-carried (`endpoint`, https
  only); the ServiceAccount token and optional CA are credentials (ADR-107).
  ADR-138 Amendment 1 replaced the original `targetRefKey` design after
  planning found Hub-managed targets are Docker-only. Agent execution matters
  because most clusters are not reachable from the Hub.

### Identity

`ImporterSource` identity is `ClusterVersion.spec.clusterID`; fallback is the
canonicalized API URL, then admin `sourceKey` (ADR-120). `externalId`:
`{clusterId}::{project}:{kind}/{name}` (cluster-scoped objects omit the
project segment).

### Inventory (first spec)

| OpenShift object | Component | Category | resourceType |
| ---------------- | --------- | -------- | ------------ |
| Cluster (`ClusterVersion`, `Infrastructure`) | one per source | `CONTAINER_ORCHESTRATION` | `Cluster` |
| Project | one per included Project | `CONTAINER_ORCHESTRATION` | `Project` |
| Deployment, DeploymentConfig, StatefulSet, DaemonSet, CronJob | one per workload | `CONTAINER` | the Kind |
| Route | one per Route | `NETWORK` | `Route` |
| PersistentVolumeClaim | one per PVC, metadata only | `STORAGE` | `PersistentVolumeClaim` |

Not in the first spec: Services, Pods, Jobs, ConfigMaps, Secrets (never read),
ImageStreams, BuildConfigs/Builds, OLM Operators, `ClusterOperator`s.

- **Instances.** One aggregate Instance per workload (Swarm-service shape):
  desired/ready replicas, image references and digests from the pod template,
  strategy, conditions summary. Status: all ready `RUNNING`; scaled to zero
  `STOPPED`; unavailable/failed rollout `ERROR`. Pods are ephemeral and are not
  Instances.
- **Environment.** `environmentLabel` (default `environment`) and
  `environmentMap`, read from workload labels then Project labels; fallback
  `OTHER`. Project names are never parsed. This supersedes the
  "namespace-as-env" wording in ADR-026.
- **Scoping.** `projectInclude`/`projectExclude` globs; `openshift-*`,
  `kube-*` and `default` excluded unless `includeSystemProjects`. The Cluster
  component is always emitted.
- **Version handling.** DeploymentConfig is discovered and flagged
  `deprecated` in `details`. An API group that is not served (404) is empty and
  marked `UNAVAILABLE`; a forbidden (403) inventory kind fails the run, because
  a completed run retires everything it did not report (ADR-138 Amendment 1).
- **Grouping.** `autoGroups: "source"` and `autoAppGroups: true`: one
  source group per cluster; one app group per included Project containing its
  workloads, Routes, PVCs and Project component (ADR-129). Opt-out via
  `autoGroup`.

### Security

TLS verification always on (custom CA supported, no skip-verify). Secrets and
ConfigMap data are never requested; the documented `ClusterRole` grants `list`
only on the resources above and nothing on `secrets`. Tokens never reach logs,
errors or `rawConfig`; HTTP error bodies are not echoed. Applies ADR-084 to
ADR-102.

### Capability phasing

| Spec | Scope | Pattern |
| ---- | ----- | ------- |
| 1 (this importer) | Inventory, Instances, environment, scoping, auto/app groups, Hub/Agent transport, docs, Playwright | Docker inventory |
| 2 | SBOM from pod-template images + `importDeclaredEdges` | 073 / 079 |
| 3 | Observed topology: PVC `MOUNTS`, workload `RUNS_ON` Cluster, Route → Service → workload exposure via exact selector resolution | 091 / 092 |
| 4 | TLS tracking for `edge`/`reencrypt` Route certificates (`CERTIFICATE` Components) | 096 / ADR-137 |
| Later | Operators, ImageStreams, BuildConfigs | — |

## Risks and open points

- **Large clusters.** Pagination plus aggregate Instances keeps volume
  proportional to workloads, not pods; per-kind page-size and a run-wide
  request budget should be set in the plan.
- **Registry access for SBOMs (spec 2).** The internal image registry needs
  authenticated pulls; referrers access is not anonymous by default. Resolve
  in that spec's research.
- **Route → Service → workload resolution (spec 3).** Requires Services in
  the same run; the "exact resolution only" rule from ADR-136 applies.
- **DeploymentConfig removal.** Red Hat has not scheduled removal; revisit if
  that changes.
- **Permissions drift.** The minimal `ClusterRole` must be re-validated
  against each new capability spec.

## Sources

- ClusterVersion API — https://docs.redhat.com/en/documentation/openshift_container_platform/4.19/html/config_apis/clusterversion-config-openshift-io-v1
- Project APIs — https://docs.redhat.com/en/documentation/openshift_container_platform/4.21/observability/project_apis/project-apis
- DeploymentConfig deprecation — https://access.redhat.com/articles/7041372
- Deployments (OCP 4.21) — https://docs.redhat.com/en/documentation/openshift_container_platform/4.21/html/building_applications/deployments
- Route API — https://docs.redhat.com/en/documentation/openshift_container_platform/4.17/html/network_apis/route-route-openshift-io-v1
- OpenShift life cycle — https://access.redhat.com/support/policy/updates/openshift
- Lifecycle and EUS detail — https://www.redhat.com/en/resources/openshift-product-lifecycles-and-eus-detail
