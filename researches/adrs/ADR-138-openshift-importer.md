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
