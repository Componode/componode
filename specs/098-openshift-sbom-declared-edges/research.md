# Research: OpenShift Pod-Image SBOM and Declared-Edge Carrier (spec 098)

All unknowns from the spec's "deferred to plan" list are resolved here. Anchors cited as `Ratified in:` are existing ADRs; the new surface is ratified as ADR-138 Amendment 3 (see plan).

## R1 — How pods are mapped to workloads

**Decision**: Read four read-only, paginated, per-Project lists when `includePodImageSbom` is ON: `pods` (core), `replicasets` (apps/v1), `replicationcontrollers` (core), `jobs` (batch/v1). Build `ownerKind/ownerName` maps from `ownerReferences` and walk at most two hops: Pod → ReplicaSet → Deployment, Pod → ReplicationController → DeploymentConfig, Pod → Job → CronJob, Pod → StatefulSet / DaemonSet directly. A pod's workload key is `{kind}/{name}` within its Project and is matched against the workloads already discovered for that Project; anything that does not match an imported workload is ignored.

**Rationale**: Owner references are factual cluster data; the importer already rejects name-parsing as convention (ADR-138 item 9 for Projects, same spirit here). Listing the intermediate controllers once per Project replaces the Kubernetes importer's per-ReplicaSet GET (N requests) with bounded paginated lists and works for the three intermediate kinds uniformly. All four use the existing `ApiReader.list` (limit/continue, size cap, run-wide request budget, TLS fail-closed).

**Alternatives**: (a) per-controller GET like `k8s-pods.ts` — unbounded request count, rejected; (b) parse names / pod labels (`pod-template-hash`, `deploymentconfig`) — convention not fact, rejected; (c) one cluster-wide list per kind — breaks Project include/exclude scoping and is heavier on large clusters, rejected.

## R2 — Failure policy for the new lists (enrichment, not inventory)

**Decision**: Any failure of the four lists (403, 404, expired continue token, truncated page, request-budget exhaustion, timeout) for a Project makes that Project's pod digests *unknown*: every workload in that Project yields exactly as today with a `podImageSbom` capability marker (`FORBIDDEN` for 403, `UNAVAILABLE` for 404, `ERROR` otherwise) and **no** `bomEntries`/`relationships`. The run does not fail. A 401 or a TLS failure still propagates (it would already have failed the inventory). The run-wide abort signal propagates unchanged.

**Rationale**: ADR-138 A1's fail-closed rule exists because retirement is all-or-nothing and absence of a Component retires it. Pods never gate a Component; field absence is the established "keep prior rows" signal (ADR-057 A1). This is the deliberate, documented exception recorded in Amendment 3.

**Alternatives**: fail the run on 403 pods — rejected, a restricted SA would lose inventory freshness for an opt-in enrichment; treat a partial list as authoritative — rejected, would retire valid rows.

## R3 — Digest source

**Decision**: Per pod container and init container, use `status.containerStatuses[].imageID` (and `initContainerStatuses`), normalized with the same `pullableDigest` rule as Kubernetes (`scheme://repo@sha256:…` → `repo@sha256:…`), and fall back to `spec.containers[].image` only when it is already digest-pinned. CRI-O (OpenShift's runtime) reports `registry/repo@sha256:…` directly or `quay.io/…@sha256:…`; both parse via core `parseRepoDigest`. A status with no parseable digest degrades that image with `UNAVAILABLE`.

**Rationale**: Tag refs cannot query referrers; `imageID` is the resolved digest and already reflects ImageStream tag resolution, which is how ImageStream-sourced images are handled without reading ImageStream objects (spec Clarification 5).

**Alternatives**: read ImageStreamTags to resolve digests — rejected, out of scope (ADR-138 "not imported", would need a new permission).

## R4 — Registry access and credentials

**Decision**: Anonymous pull only through the shared `fetchImageBom` (OCI referrers → CycloneDX/SPDX). No credential is read from the cluster and no config field is added. Authenticated registries (including the OpenShift internal registry) surface as `FORBIDDEN`/`UNAVAILABLE` markers on the affected image.

**Rationale**: Taking pull secrets from the cluster would require `secrets` read, directly contradicting ADR-138 item 4. A user-supplied registry credential needs its own credential schema and ADR; recorded as a follow-up in the roadmap entry and Amendment 3.

**Alternatives**: SA token as bearer for the internal registry — rejected: it would send the cluster token to a registry host taken from cluster data (credential exfiltration vector).

## R5 — Hardening of the shared resolver (FR-013)

**Finding**: `makeRegistryClient` in `packages/core/src/utils/oci-referrers.ts` uses plain `fetch` with no timeout, no response size cap, default redirect-following, and takes the token **realm URL from the registry's `WWW-Authenticate` header** (an attacker-chosen URL when the registry host comes from workload-author-controlled image references). Docker and Kubernetes already inherit this, but OpenShift multi-tenant clusters make image references more adversarial than a single host's own containers.

**Decision**: Harden in `core`, backward-compatibly, for every caller: per-request timeout (`REGISTRY_TIMEOUT_MS`, 15 s) combined with the caller's abort signal; response size cap (`REGISTRY_MAX_BYTES`, 8 MiB, enforced while streaming); `redirect: "manual"` with any 3xx treated as an error; token realm must be `https:` without userinfo; the token is sent only to the registry host that issued the challenge. `fetchImageBom` gains an optional second parameter `{ signal?: AbortSignal }` (additive). OpenShift passes the run signal and adds importer-level bounds (R6). No private-IP blocklist is added: the in-cluster registries and the Playwright mocks live on private addresses, and ADR-106 already documents DNS-rebinding/egress as a deployer-side residual; the guide states Hub/Agent egress expectations.

**Rationale**: Keeps ADR-065 (importer depends only on core), fixes the gap once, and is covered by unit tests in core for all three callers.

**Alternatives**: wrap `fetch` inside the OpenShift package — rejected, would fork the registry client (violates one-resolver reuse) and leave docker/k8s unhardened.

## R6 — Run bounds

**Decision**: Constants in the importer: `MAX_DISTINCT_IMAGES = 500` per run (images beyond the cap degrade with `UNAVAILABLE: image budget exhausted`, deterministic order = first seen), image fetch concurrency 4 (reusing `prefetchOrdered`), per-image deadline from the core timeout. Cluster list requests continue to draw on the existing client request budget; budget exhaustion on pod lists follows R2. A digest is fetched once per run (`bomByDigest`).

**Alternatives**: unbounded images — rejected; per-Project caps — rejected, global cap is simpler to reason about and document.

## R7 — Where the enrichment runs in the generator

**Decision**: Inside the existing per-Project loop in `importer.ts`, after `listProjectResources`, call a new `podImages` module (`collectProjectPodImages`) that returns, per workload key, the image→digest map. A run-level collector then fetches distinct digests once (cache) and builds per-workload `PodImageBom` exactly as `k8s-pods.ts`. The `Cluster` asset is yielded last (existing), so its `capabilities` record the `podImageSbom` marker, mirroring the `bomInventory` marker on workload `details.capabilities`. Library assets drain after the last Project (Kubernetes T013 shape) and before the Cluster asset, so each carries the run-wide edge union; yield order is otherwise irrelevant to the backend.

**Rationale**: Per-Project processing keeps memory bounded and preserves Project include/exclude scoping and system-Project exclusion for free.

## R8 — Evidence detail and marker naming

**Decision**: `evidenceDetail = "openshift:pod-spec:image:{spec image}"` (Kubernetes uses `k8s:pod-spec:image:`); capability key `podImageSbom` on the Cluster asset and `bomInventory` on each workload's `details.capabilities` (same key as Kubernetes so the existing UI/read surfaces render it). Marker semantics identical to `k8s-pods.ts`: `OK` when ≥1 image resolved, otherwise worst reason.

## R9 — Backend / frontend / contract impact (verification of FR-014)

**Finding**: The backend edge pass activates from `manifest.declaredEdgesConfigKey` plus the config's value; the schema-driven form renders new booleans from the Zod `describe()`; `docs:importers` generates the config table from the manifest. Kubernetes spec 079 shipped with zero backend/frontend changes on this exact basis. Expected diff outside the importer package: core resolver hardening (R5), docs, ADRs, Playwright mock + specs, roadmap, generated docs.

**Residual to verify during implementation**: that no backend allowlist enumerates declared-edge carrier importer names (grep `declaredEdgesConfigKey`/`"kubernetes"` in backend). The task list contains an explicit verification task; if it finds an enumeration, the gap is fixed in the same change.

## R10 — ClusterRole

**Decision**: Add to the documented least-privilege `ClusterRole` (all `get`/`list`, no `watch`, no write): `pods` and `replicationcontrollers` in the core group, `replicasets` in `apps`, `jobs` in `batch`. `secrets`, `configmaps`, `serviceaccounts`, `imagestreams`, `buildconfigs` stay absent. The guide marks these four as required only when `includePodImageSbom` is ON and states what happens without them (R2). Re-validated against every request the importer makes (SC-005) by a unit test that records requested paths and checks each is covered by the documented rules.

## R11 — Manifest version

**Decision**: additive bump `1.0.0` → `1.1.0` for the OpenShift manifest (new optional config fields, `declaredEdgesConfigKey`). The pending web/api 2.1.0 bump in memory is unrelated and untouched.

## R12 — Playwright

**Decision**: Extend `playwright/mocks/openshift/server.ts` with scenarios `sbom` (pods + owner controllers for the baseline workloads, imageIDs pointing at the docker-engine mock registry's SBOM image, as the Kubernetes mock does) and `pods-forbidden` (pod list 403). Reuse the existing registry companion listener; add no new service. New spec `playwright/tests/importers/openshift-sbom-declared-edges.spec.ts` modeled on `kubernetes-declared-edges.spec.ts`, covering the form switches, dependent-toggle rejection, BOM entries, importer-added edges, idempotent re-run, and degradation preserving data.

## R9 verification result (T009, 2026-12-17)

`grep declaredEdgesConfigKey packages/{backend,frontend,agent}/src` finds only generic consumers: `importer-edge-pass.ts` and `remote-run-service.ts` (backend, keyed on the manifest value + config scope) and `importer-form.tsx` / `api/types.ts` (frontend, hides the field while flag `bomImporterEdges` is OFF). No allowlist names a carrier importer, so OpenShift activates with zero backend/frontend/agent change.
