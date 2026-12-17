# Implementation Plan: OpenShift Pod-Image SBOM and Declared-Edge Carrier

**Branch**: `098-openshift-sbom-declared-edges` | **Date**: 2026-12-17 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/098-openshift-sbom-declared-edges/spec.md`

## Summary

`importer-openshift` becomes the fifth declared-edge carrier and the third pod-image-SBOM importer. Two opt-in config switches (`includePodImageSbom`, `importDeclaredEdges` requiring the first) drive a new enrichment pass: per selected Project, read pods plus the intermediate controllers (ReplicaSets, ReplicationControllers, Jobs), map pods to the imported workload via owner references, take each pod's resolved image digest, fetch the image SBOM through the shared OCI-referrers resolver (CycloneDX/SPDX), and attach `bomEntries` (and, with the edge switch, `relationships[]` plus run-wide `LIBRARY` assets) to workload assets. The pass is enrichment-only: any pod/registry failure degrades with a capability marker and omits the fields, so nothing retires (field presence = authority, ADR-057 A1). The shared resolver is hardened (timeout, size cap, no redirects, https-only token realm) because OpenShift image references are workload-author controlled. Everything else — edge pass, provenance, suppression, retirement, flag gating — is inherited with no backend/frontend change (verified by task). Details and rejected alternatives: [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript (Node 20+, ESM), pinned per package `package.json`

**Primary Dependencies**: `@componode/core` only (ADR-065); `zod` (already present). No new dependencies.

**Storage**: N/A — no migration; BOM rows/edges persisted by existing core pipelines

**Testing**: Vitest unit tests (importer + core), Playwright e2e against the extended mock OpenShift cluster and the existing docker-engine registry listener

**Target Platform**: Hub process and Import Agent (lockstep importer set, ADR-116)

**Project Type**: pnpm monorepo — importer package + core utility + docs + Playwright

**Performance Goals**: pod enrichment adds ≤4 list calls per selected Project; each distinct image digest fetched once per run; concurrency 4; ≤500 distinct images/run (research R6)

**Constraints**: read-only, TLS always verified, no Secrets/ConfigMaps requested, no secrets in logs/markers/errors, enrichment failures never fail the run or retire data, opt-ins OFF ⇒ output and traffic identical to 097

**Scale/Scope**: clusters with hundreds of Projects/workloads; bounded by existing client budget (20 000 requests, 100 000 objects/list) and the image cap

## Constitution Check

*GATE: passes before Phase 0 and re-checked after Phase 1 design.*

| Principle | Assessment |
| --- | --- |
| I. Single-organization | No tenant concepts introduced. Pass |
| II. Importer-first / pull-only | Importer yields `DiscoveredAsset`s, reads from cluster/registry over GET only, no DB, depends only on core. Pass |
| III. Two-level taxonomy | No new category/provider (`LIBRARY` and `OPENSHIFT` exist); `CONTAINER` workload carriers untouched. Pass |
| IV. Environment-as-Instance / lifecycle | No change to instances or lifecycle; BOM attaches at component scope. Pass |
| V. Factual vs. meaning layer | Only factual package inventory and component-level `DEPENDS_ON` edges under the ADR-133 opt-in contract; no `COMPOSES`/`CONSUMES_FROM`/`OWNS`. Pass |
| VI. Test-first | Tasks order failing tests before implementation; Playwright coverage tasked. Pass |
| VII. Observability | Importer receives `Logger` from context (no `console.log`, no pino/otel imports); enrichment logs counts and markers only (never tokens, bodies or credentials). Pass |

No violations; Complexity Tracking not required.

## Project Structure

### Documentation (this feature)

```text
specs/098-openshift-sbom-declared-edges/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/importer-config.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks
```

### Source Code (repository root)

```text
packages/core/
├── src/utils/oci-referrers.ts            # hardening: timeout, size cap, no redirects, https realm; optional {signal}
└── test/oci-referrers*.test.ts           # resolver hardening tests (docker/k8s callers unchanged)

packages/importer-openshift/
├── src/config.ts                         # +includePodImageSbom, +importDeclaredEdges, refine
├── src/manifest.ts                       # version 1.1.0, declaredEdgesConfigKey
├── src/pod-images.ts                     # NEW: owner index, pod→workload, digest extraction, per-Project collection (enrichment failure policy)
├── src/pod-sbom.ts                       # NEW: distinct-digest fetch (cache, bounds), PodImageBom assembly, edge union
├── src/mapping.ts                        # workloadAsset accepts optional bom (bomEntries, relationships, capabilities.bomInventory)
├── src/importer.ts                       # wire enrichment per Project; library drain; Cluster podImageSbom marker
└── test/                                 # pod-images, pod-sbom, config, importer (validateDiscoveredAsset), ClusterRole coverage, security

playwright/
├── mocks/openshift/server.ts             # scenarios: sbom, pods-forbidden; pods + RS/RC/Job owners; imageIDs → docker-engine registry listener
└── tests/importers/openshift-sbom-declared-edges.spec.ts

docs/
├── importers/openshift.md                # fields (generated region), ClusterRole, anonymous registry, ImageStream behavior, egress, hide-later
├── roadmap.md                            # ship entry; trim follow-up list
└── (generated) importer contract region via docs:importers

researches/adrs/ADR-138-openshift-importer.md      # Amendment 3 + back-pointers
researches/adrs/ADR-133-*.md                       # carrier note: fifth carrier
researches/architecture-decisions.md               # index amends lists
```

**Structure Decision**: Two new focused modules in the importer package (`pod-images.ts` for cluster-side reading, `pod-sbom.ts` for registry-side assembly) keep `discovery.ts` (inventory, fail-closed) separate from enrichment (degrade-only), making the differing failure policies structurally obvious. Core receives only resolver hardening; no other shared-code change.

## Design notes

1. **Failure-policy split**: `Discovery` keeps throwing on inventory failures. `pod-images.ts` catches per-Project, converts to a marker, and returns `unknown` digests; it never calls `Discovery.inventoryError`.
2. **Evaluation order per Project**: list inventory (existing) → if opted in, collect pod images for the Project → hold `imagesByWorkload` in a run-level map; after the Project loop (all digests known) fetch distinct digests once with `prefetchOrdered`, then yield workload assets with BOM attached. To keep yields streaming per Project, the plan fetches digests per Project through a run-level cache (`bomByDigest`) — each digest still fetched once per run — and yields that Project's workloads once its images are resolved.
3. **Libraries**: run-level `libraryEntries`/`libraryEdges` maps fed per workload and drained after the last Project, exactly as Kubernetes T013.
4. **Opt-in OFF fast path**: `includePodImageSbom` false ⇒ the enrichment module is never constructed; no pod request, no registry request.
5. **Abort**: every loop checks `context.signal`; registry calls receive the run signal via the new optional `fetchImageBom` option.
6. **ClusterRole coverage test**: a recording `ApiReader` collects `{group, resource, verb}`; the test parses the documented ClusterRole YAML from `docs/importers/openshift.md` and asserts coverage and absence of sensitive resources (SC-005).
7. **Backend/frontend verification task**: grep for any carrier allowlist; none expected (research R9).

## ADR fidelity (AGENTS.md)

- **ADR-138 Amendment 3** (this change): `pods`/`replicasets`/`replicationcontrollers`/`jobs` read permissions; enrichment-not-inventory failure policy (exception to Amendment 1's fail-closed rule, scoped to enrichment); anonymous-only registry access; ImageStream objects out of scope, resolved digests in scope; resolver hardening; follow-up for explicit registry credentials. Add `**Amended by ADR-138 Amendment 3**` pointers where it refines ADR-057 A1 (field-presence use), ADR-133 (carrier list) and ADR-131 (evidence detail naming); update `researches/architecture-decisions.md` amends lists.
- **ADR-133**: carrier note records OpenShift as the fifth carrier.
- No new ADR number needed (refinement of an existing ratified ADR).

## Post-design Constitution re-check

Unchanged — design adds no DB writes, no new dependency, no new credential, no tenant concept. Pass.
