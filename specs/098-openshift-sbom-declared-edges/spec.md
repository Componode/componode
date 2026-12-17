# Feature Specification: OpenShift Pod-Image SBOM and Declared-Edge Carrier

**Feature Branch**: `098-openshift-sbom-declared-edges`

**Created**: 2026-12-17

**Status**: Shipped

**Input**: User request — "OpenShift follow-up (ADR-138 item 12): SBOM and declared dependency edges for OpenShift workloads." ADR-138 item 12 deferred SBOM and `importDeclaredEdges` from the first OpenShift spec (097) to a follow-up that "ratifies its own surface". This spec makes `importer-openshift` the **fifth declared-edge carrier** and the third importer (after Docker and Kubernetes) to attach container-image SBOMs to workloads. It is modeled on spec `079-kubernetes-declared-edges` (pod-image SBOM + declared edges) and `078-docker-declared-edges`, on the BOM contract of ADR-131 / ADR-057 Amendments 1–2, and on the declared-edge contract of ADR-133. The shared image-SBOM resolver (`fetchImageBom` over OCI referrers, CycloneDX + SPDX) and the shared LIBRARY helpers already exist in `packages/core`; this feature is expected to be importer-package-only code (verified in the plan). Governing docs: ADR-138 (+ Amendments 1–2: fail-closed inventory, no Secrets, no TLS skip), ADR-131 / ADR-057 A1–A2 (field presence = per-scope completeness), ADR-133 (declared edges, IMPORTER provenance, suppression, source-scoped retirement), ADR-110/112/113 (declared `DEPENDS_ON`, health rollup, never auto-wire *suggestions*), ADR-065 (importer ↔ core boundary), ADR-119 (source-scoped retirement), ADR-090/091/107 (no secrets in logs, credentials in the credential store), ADR-084–102 (security posture).

## Clarifications

### Session 2026-12-17 — settled by precedent; no open markers

Specs 073–080 and ADR-131/133 settled the BOM and declared-edge contracts. This spec records how they apply to a fifth importer and the decisions that are specific to OpenShift. It MUST NOT reopen the inherited rules:

- **Same contract, same safety model** as carriers 1–4: per-config opt-in with the verbatim review-bypass copy, importer-added edges bypass the suggestion queue (ADR-113 governs *server-generated suggestions*; ADR-133 governs importer-declared edges and is unchanged), `IMPORTER` provenance with Source/run attribution, pair-scoped Hide suppression, `ON CONFLICT DO NOTHING` preserving curated edges, source-scoped diff retirement on `COMPLETED` runs only, and the `relationships` field-presence authority gate.
- **`DEPENDS_ON` only**; **LIBRARY-asset emission** through the shared core helpers with identical identity (`externalId` = normalized version-free purl) and `pkg-{type}-{name}` slugs.
- **Flag `bomImporterEdges` / gap G39** already governs the opt-in switch generically. No new flag, no new gap entry.
- **`importDeclaredEdges` requires `includePodImageSbom`** (dependent toggle, carriers 1/3/4 shape): the image SBOM is the only edge source.

Decisions specific to OpenShift, recorded here and in Assumptions:

1. **Workload carriers, one image set per workload.** The carrier kind is the workload asset (`CONTAINER`, resourceType = Deployment / DeploymentConfig / StatefulSet / DaemonSet / CronJob). A workload's `bomEntries` is the union of its running pods' resolved image SBOMs; under the edge opt-in, each resolved image document's `SUBJECT → package` edges land on the workload carrying that image. Project, Cluster, Route and PVC assets never carry BOM data.
2. **Image digests come from running pods, not from templates.** A tag reference cannot query OCI referrers, and OpenShift images are routinely tag- or ImageStream-referenced. Pods' reported `imageID` carries the resolved pullable digest, so the importer reads pods to learn which digests each workload is *actually running*. This adds a read-only `list` on `pods` (core group) to the documented ClusterRole — a new, explicit permission recorded in ADR-138 Amendment 3 — and nothing on `secrets`, `configmaps` or any write verb.
3. **Pods are enrichment, not inventory.** Unlike Project/workload/Route/PVC lists (ADR-138 Amendment 1: 403 or incomplete ⇒ run fails), a forbidden, unserved or incomplete **pod** list never fails the run and never retires anything: it only means no digests are known. Every affected workload yields exactly as today with a capability marker and **no** `bomEntries` / `relationships` field (field absent ⇒ prior rows kept, ADR-057 A1).
4. **Registries are reached anonymously, nothing more.** Image SBOMs are fetched by the shared resolver with anonymous pull access, as Kubernetes does. **No registry credential is ever read from the cluster** (image pull Secrets, `ServiceAccount.imagePullSecrets`, ConfigMaps, `.dockerconfigjson` are never requested) and no new credential field is added in this spec. Private registries therefore degrade to `UNAVAILABLE`/`FORBIDDEN` markers; an explicit, user-supplied registry credential is a recorded follow-up, not part of this spec.
5. **ImageStreams are out of scope as objects, but their *resolved* images are in.** The importer never lists `ImageStream`, `ImageStreamTag`, `BuildConfig` or image-trigger annotations (ADR-138 "not imported" list is unchanged). A workload whose image came through an ImageStream, or that references the internal registry (`image-registry.openshift-image-registry.svc`), is handled purely from its pods' reported digest reference: if that registry host is reachable anonymously and serves referrers, the SBOM resolves; if not (the common case — the internal registry is cluster-internal and authenticated), it degrades like any other registry failure. Nothing in this spec adds ImageStream awareness.
6. **Partial image coverage is authoritative for the resolved set** and **`relationships` presence mirrors `bomEntries` presence** — identical to spec 079.
7. **Target-side `SUBJECT` resolves to `docker-image:{digestRef}` and always drops** under same-run scope (OpenShift emits no image component), kept for parity with carrier 4.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Editor turns on pod-image SBOMs for an OpenShift config (Priority: P1)

An Editor editing an OpenShift importer config sees an opt-in switch (default OFF) to read the SBOM of each container image the cluster's workloads are running. After the next completed run, each workload component carries a bill of materials built from its running images' SBOM attestations, visible in the component's Packages/BOM surfaces like Docker and Kubernetes workloads.

**Why this priority**: The inventory layer is the foundation for declared edges and is independently valuable (package inventory, where-used, product package rollup) with no edge risk.

**Independent Test**: create an OpenShift importer config with `includePodImageSbom` enabled against a mock cluster whose pods report image digests and a mock registry serving CycloneDX/SPDX referrers; run it; verify each workload gains `bomEntries` scoped to the component, with evidence detail naming the image, and that a re-run produces no duplicates.

**Acceptance Scenarios**:

1. **Given** an Editor editing an OpenShift config, **When** the form renders, **Then** an `includePodImageSbom` switch appears, defaults OFF, and its description states it needs the `pods` read permission and anonymous registry pull access.
2. **Given** `includePodImageSbom` ON and a Deployment whose pods report digest-pinned image IDs with a CycloneDX attestation in the registry, **When** the run completes, **Then** the Deployment component carries the SBOM's packages as BOM entries with `evidenceDetail` identifying the pod-spec image.
3. **Given** a CycloneDX and an SPDX attestation for the same package set, **When** each serves a workload's image, **Then** both produce equivalent BOM entry sets (format parity).
4. **Given** workloads of all five kinds (Deployment, DeploymentConfig, StatefulSet, DaemonSet, CronJob), **When** their pods are running, **Then** each kind's pods resolve to the owning workload — including the intermediate ReplicaSet/ReplicationController/Job owners — and the image BOM attaches to that workload and not to an intermediate controller.
5. **Given** a workload running several images (containers and init containers), **When** all resolve, **Then** its BOM is the union, each entry keeping its own image evidence.
6. **Given** one image running in several workloads or replicas, **When** the run executes, **Then** the registry is queried once per digest and every workload carrying it receives the entries.
7. **Given** `includePodImageSbom` OFF (default), **When** a run completes, **Then** output is identical to today — no pod list is requested, no registry is contacted, no `bomEntries`.

---

### User Story 2 - Editor opts into declared-edge import (Priority: P1)

An Editor turns on `importDeclaredEdges` (only available with `includePodImageSbom`), sees the review-bypass copy, and the next completed run turns each image's dependency graph into catalog truth: workload components gain `DEPENDS_ON` edges to `LIBRARY` components, libraries gain edges for their own declared dependencies, and every edge is marked **Added by importer**.

**Why this priority**: This is the roadmap item's named capability (declared dependency edges) and the fifth exercise of the ADR-133 contract.

**Independent Test**: run an opted-in config against a mock cluster + registry whose SBOMs carry dependency graphs; verify the workload's Relationships tab shows importer-added edges to LIBRARY components, library-to-library edges exist, and a second identical run adds zero duplicates.

**Acceptance Scenarios**:

1. **Given** an Editor editing an OpenShift config with `includePodImageSbom` ON, **When** the form renders, **Then** the declared-edge switch appears, defaults OFF, and shows "Imported dependencies are added to the catalog without review. You can hide any edge later." (UX-EDGE-03); it is hidden while flag `bomImporterEdges` is OFF.
2. **Given** `importDeclaredEdges` ON while `includePodImageSbom` is OFF, **When** the config is saved, **Then** validation rejects it.
3. **Given** an opted-in completed run whose image SBOMs declare `subject → package` edges, **When** the edge pass runs, **Then** every workload carrying that image gains one importer-provenance `DEPENDS_ON` edge per resolvable dependency.
4. **Given** an image SBOM declaring `package A → package B`, **When** the run completes, **Then** a `LIBRARY` component exists per purl-identified package (at most one per normalized purl per run) and the edge materializes between them, merging with curated libraries and other carriers' libraries on the standard dedup triple.
5. **Given** image SBOMs with no dependency graph, **When** the run completes, **Then** `LIBRARY` components are still yielded, carrier workloads carry an authoritatively-empty `relationships` set, and zero edges are written.
6. **Given** a workload with no resolvable SBOMs, **When** an opted-in run completes, **Then** it yields exactly as today with a capability marker, no `bomEntries`, no `relationships` — prior importer edges untouched.
7. **Given** a second identical run, **When** it completes, **Then** zero duplicate components or edges exist.
8. **Given** the edge opt-in OFF with `includePodImageSbom` ON, **When** a run completes, **Then** workloads carry `bomEntries` but no `relationships[]` and no `LIBRARY` assets.
9. **Given** a `package → subject` edge in an SBOM, **When** the run completes, **Then** it drops silently (no image component is emitted).

---

### User Story 3 - SBOM and registry problems never damage the catalog (Priority: P1)

An operator running OpenShift imports against a cluster with private registries, an unreachable internal registry, a restricted ServiceAccount, or scaled-to-zero workloads sees runs complete normally: affected workloads simply have no (new) SBOM data, existing BOM rows and importer edges are preserved, and the importer's capability marker says why.

**Why this priority**: The inventory contract fails closed (ADR-138 A1): a run that retires the wrong things is worse than no feature. This story is the safety proof for the new enrichment path.

**Independent Test**: run once with working SBOMs, then re-run with (a) the pod list forbidden, (b) the registry failing, (c) a workload scaled to zero; verify no BOM rows or importer edges are removed in any case, and the run is not failed by enrichment problems.

**Acceptance Scenarios**:

1. **Given** the ServiceAccount cannot list `pods` (403) or the pod list cannot be completed, **When** an opted-in run completes, **Then** the run succeeds, all inventory is unchanged, no workload carries `bomEntries`/`relationships`, and a capability marker reports `FORBIDDEN`/`ERROR` without the run failing.
2. **Given** an image whose registry requires authentication or has no referrers attestation, **When** the run completes, **Then** that image contributes nothing, the workload's other resolved images still contribute, and the marker reflects the worst failure while staying `OK` if ≥1 image resolved.
3. **Given** an image that resolved last run but fails this run, **When** the run completes, **Then** its BOM rows and importer edges are retired (partial coverage is authoritative for the resolved set) — whereas a workload with **zero** resolved images keeps all prior rows and edges (field absent).
4. **Given** a workload scaled to zero or a CronJob with no pods, **When** an opted-in run completes, **Then** it carries no BOM fields (non-authoritative) and prior rows are preserved.
5. **Given** a `FAILED`, `CANCELLED` or `INTERRUPTED` run, **When** it ends, **Then** no BOM rows or edges are written or removed.
6. **Given** any run, **When** logs, errors, markers, `rawConfig` and run history are inspected, **Then** they contain no token, no registry credential and no HTTP response body.
7. **Given** the cluster contains image pull Secrets, **When** any run executes, **Then** no request for `secrets` or `configmaps` is made and no registry credential is used.
8. **Given** the opt-in is turned OFF after BOM rows/edges exist, **When** later runs complete, **Then** `bomEntries`/`relationships` are no longer emitted and existing rows and importer edges persist (disabling never silently deletes graph data).

---

### User Story 4 - Setup guide and RBAC reflect the new capability (Priority: P2)

A user reading `docs/importers/openshift.md` finds the new fields in the generated config table, the updated least-privilege `ClusterRole` (adds `pods` `list`, still nothing on secrets), what the capability imports, the anonymous-registry limitation and its degradation behavior, how ImageStream/internal-registry images behave, and the review-bypass/hide-later semantics.

**Why this priority**: The importer contract makes the guide part of the deliverable, and ADR-138 requires each capability spec to re-validate the documented `ClusterRole`. No runtime behavior of its own.

**Independent Test**: read the guide; confirm the fields appear in the generated region, the `ClusterRole` includes the new rule and still excludes secrets, and `docs:importers:check` passes.

**Acceptance Scenarios**:

1. **Given** the shipped change, **When** the guide renders, **Then** the config table lists `includePodImageSbom` and `importDeclaredEdges`, and prose covers permissions, anonymous pull, ImageStream behavior, edges, and Hide-later.
2. **Given** the documented `ClusterRole`, **When** compared with every request the importer makes, **Then** each requested resource/verb is granted by it and no unrequested sensitive resource is.
3. **Given** the regenerated contract region, **When** `docs:importers:check` runs, **Then** no drift is reported.

---

### Edge Cases

- **Init containers** are included alongside containers; their reported image IDs resolve the same way.
- **Image ID without a digest** (e.g., a runtime reporting only an image ID hash, or a tag-only reference): that image contributes nothing and the marker records `UNAVAILABLE`.
- **Pods in excluded or system Projects** are never listed or read: the pod read honors `projectInclude`/`projectExclude`/`includeSystemProjects` exactly as the workload inventory does.
- **Pod owned by an unselected or unknown controller** (orphan pod, operator-managed kind not imported): ignored — no BOM attaches to anything.
- **Very large clusters**: pod listing is paginated and bounded like every other list; an incomplete pod list is treated as "no digests" (enrichment failure), never as a partial authoritative set; the number of distinct images fetched and the time spent on registries are bounded per run, and images beyond the bound degrade with a marker rather than failing the run.
- **Digest shared across workloads and Projects**: fetched once, attached to each carrier.
- **Same package in several images**: one `LIBRARY` asset per normalized purl per run with the run-wide union of package→package edges.
- **Purl-less components, self-edges, duplicates**: dropped/collapsed by the shared parsers.
- **Workload RETIRED or Project excluded later**: handled by existing source-scoped reconciliation; BOM rows follow ADR-131 semantics.
- **Internal-registry or private-registry image**: attempted anonymously, degrades; never triggers credential lookup or run failure.
- **Hostile image reference**: registry hosts and repository names come from cluster data, which workload authors control; registry requests go through the same outbound-request protections as the other SBOM-capable importers, https only, TLS verified, redirects not followed to other hosts, response sizes bounded.
- **`bomImporterEdges` flag OFF**: the edge switch is hidden (never disabled); an already-opted-in config still honors its stored value (flag gates visibility, not run behavior).
- **Remote (Import Agent) runs**: behave identically; field presence survives the agent stream (ADR-131 §3). The Agent needs outbound access to the registries, which the guide states.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The OpenShift config MUST expose `includePodImageSbom` (boolean, default OFF) whose description states the `pods` read permission and anonymous registry pull requirement.
- **FR-002**: The OpenShift config MUST expose `importDeclaredEdges` (boolean, default OFF) with the verbatim review-bypass description used by the existing carriers, and the manifest MUST declare `declaredEdgesConfigKey: "importDeclaredEdges"` so the backend edge pass and flagged form switch activate for it.
- **FR-003**: The config MUST reject `importDeclaredEdges: true` unless `includePodImageSbom` is `true`; unknown fields remain rejected and there is still no TLS-skip, registry-credential or target-registry field.
- **FR-004**: When `includePodImageSbom` is ON, the importer MUST read pods (read-only, paginated, bounded) within the same Projects the workload inventory covers and map each pod to its owning workload for all five imported kinds, resolving intermediate controllers (ReplicaSet, ReplicationController, Job) to the workload. When OFF, it MUST NOT list pods or contact any registry.
- **FR-005**: For each pod container and init container, the importer MUST use the pod-reported resolved digest reference (not the template tag) to resolve the image SBOM through the shared image-SBOM resolver (OCI referrers, CycloneDX and SPDX), fetching each distinct digest once per run.
- **FR-006**: A workload asset whose images yielded ≥1 resolved SBOM MUST carry `bomEntries` — the union across resolved images, component-scoped, with evidence detail identifying the source image — and a capability marker; a workload with zero resolved images MUST omit `bomEntries` entirely (field absent ⇒ prior rows kept).
- **FR-007**: Pod-list failures (403, 404, incomplete list, timeout) and registry failures MUST NOT fail the run, MUST NOT cause any retirement, and MUST be reported through a non-secret capability marker (`OK` / `UNAVAILABLE` / `FORBIDDEN` / `ERROR`, worst-wins across images). This is the deliberate exception to ADR-138 A1's fail-closed inventory rule because pods gate only enrichment, never a Component.
- **FR-008**: When `importDeclaredEdges` is ON and a workload asset receives `bomEntries`, the importer MUST attach `relationships[]` of `{ type: "DEPENDS_ON", targetExternalId }` resolving each carried document's `SUBJECT → package` edges onto that workload's own externalId; `relationships` MUST be present (possibly empty) exactly when `bomEntries` is present.
- **FR-009**: When `importDeclaredEdges` is ON, the importer MUST yield at most one `LIBRARY`-category asset per unique normalized version-free purl per run using the shared core helpers, carrying the run-wide union of `package → package` edges; `package → SUBJECT` edges resolve to `docker-image:{digestRef}` and drop under same-run scope.
- **FR-010**: With either opt-in OFF the corresponding output MUST be unchanged: no pod/registry traffic and no `bomEntries` when `includePodImageSbom` is OFF; no `relationships[]` and no `LIBRARY` assets when `importDeclaredEdges` is OFF.
- **FR-011**: The importer MUST NOT request `secrets`, `configmaps`, `serviceaccounts`, `imagestreams`, `buildconfigs` or any write verb; MUST NOT read or use any registry credential from the cluster; and MUST keep TLS verification on for the cluster and for every registry request.
- **FR-012**: No token, registry credential, HTTP response body, or request path with sensitive segments may appear in logs, errors, markers, `rawConfig`, or run history.
- **FR-013**: Registry requests MUST be bounded (distinct images per run, per-request timeout, response size) and protected by the same outbound-request safeguards as other SBOM-capable importers; exceeding a bound degrades the affected images with a marker.
- **FR-014**: Backend gating MUST apply unchanged — relationships are collected only when the manifest declares `declaredEdgesConfigKey` and the config value is `true`; this feature adds no migration, endpoint, or backend/frontend code (to be verified in the plan; if verification fails, the gap is stated and `docs/openapi.yaml` / migrations updated in the same change per ADR-104).
- **FR-015**: `FAILED`, `CANCELLED`, `INTERRUPTED` and degraded-yield runs MUST NOT write or remove BOM rows or edges (inherited run-status gating + field-presence authority).
- **FR-016**: Every importer unit test exercising either opt-in MUST run emitted assets through `validateDiscoveredAsset`.
- **FR-017**: `docs/importers/openshift.md` MUST be updated: generated config table regenerated via `docs:importers`; the `ClusterRole` gains `pods` `list` with an explanation, still grants nothing on `secrets`; prose covers what is imported, anonymous registry access and private/internal-registry degradation, ImageStream behavior (out of scope as objects; resolved digests in scope), Agent egress needs, and review-bypass/hide-later semantics. The manifest version MUST receive an additive bump consistent with prior carrier specs.
- **FR-018**: Ratify the new surface in the same change: ADR-138 gains an amendment recording the `pods` `list` permission, enrichment-not-inventory failure policy, anonymous-only registry access and ImageStream scoping, with `**Amended by**` back-pointers and index entries kept current; ADR-133's carrier note records OpenShift as the fifth carrier.
- **FR-019**: The change MUST ship Playwright coverage against the mock OpenShift cluster (extended with pods reporting image digests and a mock registry serving SBOM referrers): config-form switches (including flag-gated visibility and the dependent-toggle rejection), a run producing workload BOM entries, importer-added edges and LIBRARY components, idempotent re-run, and a degraded run (pods forbidden or registry failing) preserving prior data.
- **FR-020**: `docs/roadmap.md` MUST be updated at ship time: add `098-openshift-sbom-declared-edges` under Shipped and remove SBOM/declared edges from the OpenShift follow-ups entry, leaving the other follow-ups.

### Key Entities *(include if feature involves data)*

- **Workload carrier**: the existing OpenShift workload `CONTAINER` asset; gains optional `bomEntries`, `relationships[]` and a capability marker. No new asset kinds besides shared `LIBRARY` assets.
- **Pod image reference**: a (workload, container, resolved digest reference) triple derived from running pods; transient, never persisted as an entity.
- **BomEntry** (ADR-131) and **DiscoveredAssetRelationship** (ADR-133): existing contract types, unchanged.
- **LIBRARY component** (existing): deduplicated on `(LIBRARY, provider, normalized version-free purl)`.
- **Capability marker**: existing non-secret status record (`OK`/`UNAVAILABLE`/`FORBIDDEN`/`ERROR` + message) used for pod-list and registry outcomes.
- **No new persisted entities.**

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With the opt-ins on, one completed run attaches 100% of each resolvable running image's SBOM packages to every workload running that image, for both CycloneDX and SPDX attestations, across all five workload kinds.
- **SC-002**: With edges on, 100% of resolvable declared dependency edges materialize as importer-provenance `DEPENDS_ON` edges with zero manual review; a repeat run over unchanged SBOMs produces 0 duplicate components, rows or edges; removing one dependency from an SBOM retires exactly that one edge on the next completed run.
- **SC-003**: In every degraded scenario (pods forbidden, registry failing, private/internal registry, scaled-to-zero workload, non-completed run), 0 existing BOM rows and 0 importer edges are removed (the one defined exception: a workload that still resolves at least one image drops the rows and edges of a sibling image that no longer resolves, per User Story 3 scenario 3), and 0 runs fail because of enrichment problems.
- **SC-004**: With both opt-ins OFF, run output and outbound traffic are identical to the current release: 0 pod requests, 0 registry requests, 0 `LIBRARY` assets, 0 `relationships[]` entries.
- **SC-005**: Across all runs, requests for `secrets`/`configmaps` and occurrences of tokens or credentials in logs, errors, markers and run history are 0, and the documented `ClusterRole` covers 100% of requested resources while granting no unrequested sensitive ones.
- **SC-006**: The change adds no migration, API surface, or backend/frontend source change beyond the OpenShift importer package, docs and tests (verified by the diff).

## Assumptions

- Specs 073–080 and 097 are shipped and stable: BOM tables and counters, the edge pass, provenance, suppression, field-presence gate, shared `fetchImageBom`/`ImageBomResult.edges`, core LIBRARY helpers, the `bomImporterEdges` flag (ON, G39 resolved), and the OpenShift importer's discovery, mapping and capability-marker mechanisms exist unchanged.
- Anonymous registry pull is sufficient for the initial capability; explicit registry credentials (e.g., a stored credential per config or per registry host) are a recorded follow-up. Registries requiring authentication degrade by design.
- Pod `imageID` is the authoritative resolved digest; images without a digest reference are unresolvable and degrade.
- Intermediate-controller resolution (ReplicaSet → Deployment, ReplicationController → DeploymentConfig, Job → CronJob, direct owners for StatefulSet/DaemonSet) uses owner references and, where needed, additional read-only lists under the same least-privilege rule; the plan fixes the exact mechanism and the resulting `ClusterRole` rules, which MUST remain list/get-only.
- Whether pods are listed per Project or cluster-wide, and concurrency/bound values, are plan-level details; the behavioral contract (scope parity with workload inventory, bounded, paginated, enrichment-only failure policy) is fixed by FRs 004, 007 and 013.
- The importer's own egress to registries uses whatever outbound safeguards the shared SBOM resolver already applies; if the plan finds the resolver lacks a safeguard required by FR-013 for cluster-derived hosts, adding it in core is in scope for this change and is recorded in the plan.
- Playwright extends the existing mock OpenShift cluster; a mock registry/referrers service exists or is added alongside it under the repo's mock infrastructure, without touching `packages/**` for test-only reasons.
- Out of scope: observed topology (ADR-136), Route TLS tracking (ADR-137), Operators/ImageStreams/BuildConfigs, Hub-managed OpenShift targets, explicit registry credentials, and SBOM generation (Syft fallback) — only attestations already published in the registry are read.
