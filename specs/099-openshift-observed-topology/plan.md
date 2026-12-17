# Implementation Plan: OpenShift Observed Topology

**Branch**: `099-openshift-observed-topology` | **Date**: 2026-12-17 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/099-openshift-observed-topology/spec.md`

## Summary

`importer-openshift` becomes the second observed-topology carrier (ADR-136) behind a new `importObservedTopology` opt-in. Per selected Project it reads Services (new) plus the pods and controllers already read for pod-image SBOMs (spec 098), resolves each Route's backend Services to live pods by label selector, maps those pods to imported workloads through owner references, and sets `observedTopology: [{ type: "ATTACHED_TO", targetExternalId: <Route> }]` on each workload's aggregate instance — an empty array when nothing reaches it, the field omitted entirely when the chain could not be read completely. Failures degrade with capability markers and never fail the run or retire anything (ADR-138 Amendment 3's enrichment policy). The backend claim pipeline, read API, and both topology UIs are already generic, so the change is importer-side plus docs, ADRs, and tests. Decisions and rejected alternatives: [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript (Node 20+, ESM), pinned per package `package.json`

**Primary Dependencies**: `@componode/core` only (ADR-065); `zod` (present). No new dependencies.

**Storage**: N/A — no migration; claims persisted by the shipped spec-091 pipeline, gated by `scope.importObservedTopology` (read generically by the backend)

**Testing**: Vitest unit tests (importer; `validateDiscoveredAsset` on every emitted asset), a backend integration case proving an OpenShift-shaped declaration lands as claims on both Hub and remote-agent completion paths, Playwright e2e against the extended mock OpenShift cluster

**Target Platform**: Hub process and Import Agent (lockstep importer set, ADR-116)

**Project Type**: pnpm monorepo — importer package + docs + ADRs + Playwright mock/spec

**Performance Goals**: opt-in adds one `services` list per selected Project; pods/ReplicaSets/ReplicationControllers/Jobs are read at most once per Project even when `includePodImageSbom` is also on; route-to-workload resolution is O(routes × services × pods) in memory per Project

**Constraints**: read-only, TLS always verified, no Secrets/ConfigMaps requested, no secrets/bodies in logs/markers/errors, enrichment failures never fail the run or retire data, opt-in OFF ⇒ output and request traffic identical to spec 098

**Scale/Scope**: Projects with up to hundreds of Services and thousands of pods; bounded by the existing client budget (20 000 requests, 100 000 objects per list)

## Constitution Check

*GATE: passes before Phase 0 and re-checked after Phase 1 design.*

| Principle | Assessment |
| --- | --- |
| I. Single-organization | No tenant concepts. Pass |
| II. Importer-first / pull-only | Importer yields `DiscoveredAsset`s from read-only `list` calls, no DB, depends only on core. Pass |
| III. Two-level taxonomy | No new category/provider/resourceType; `CONTAINER` workload and `NETWORK` Route assets unchanged. Pass |
| IV. Environment-as-Instance / lifecycle | No instance or lifecycle change; claims attach to the existing aggregate instance. Pass |
| V. Factual vs. meaning layer | Factual provider-reported evidence only (ADR-136); no product edges, no component edges, no `relationships[]`. Pass |
| VI. Test-first | Tasks order failing tests before implementation; Playwright coverage tasked. Pass |
| VII. Observability | Importer logs counts and marker statuses through the context `Logger`; no tokens, bodies, or selectors-as-values in logs. Pass |

No violations; Complexity Tracking not required.

## Project Structure

### Documentation (this feature)

```text
specs/099-openshift-observed-topology/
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
packages/importer-openshift/
├── src/config.ts            # +importObservedTopology (boolean, default false)
├── src/manifest.ts          # version 1.1.0 → 1.2.0; description unchanged
├── src/pod-images.ts        # extract shared per-Project pod read (readProjectPods); collectProjectPodImages stays as a thin wrapper
├── src/route-exposure.ts    # NEW: Service list, Route backend → Service → pod → workload resolution
├── src/mapping.ts           # workloadAsset accepts optional topology + marker
├── src/importer.ts          # wire per Project; Cluster observedTopology capability marker; version 1.2.0
│                            #   NOTE: file holds one legacy non-UTF-8 byte (comment before testSecrets) — edit byte-safely
└── test/                    # config, route-exposure, mapping, importer (contract), degradation, rbac-coverage, redaction

packages/backend/test/integration/    # one OpenShift-shaped case through Hub + remote completion (no src change expected)

playwright/
├── mocks/openshift/server.ts                          # scenarios: topology, services-forbidden; Services + labelled pods
└── tests/importers/openshift-observed-topology.spec.ts

docs/
├── importers/openshift.md   # option, resolution chain, exclusions, markers, ClusterRole `services` rule (generated field table via docs:importers)
└── roadmap.md               # ship entry; trim the Next list

researches/adrs/
├── ADR-136-observed-component-topology.md   # Amendment 3: OpenShift carrier, ATTACHED_TO to Route
├── ADR-138-openshift-importer.md            # Amendment 4: opt-in, chain, failure policy, services permission
researches/architecture-decisions.md         # amends lists + back-pointers
```

**Structure Decision**: One new focused module (`route-exposure.ts`) keeps the pure resolution logic (selector matching, backend weights, pod liveness) unit-testable without a cluster, and a small refactor of `pod-images.ts` lets the SBOM and topology passes share one pod/controller read per Project (FR-020) instead of duplicating owner-reference logic (research R2).

## Design notes

1. **Opt-in OFF fast path**: `importObservedTopology` false ⇒ no `services` request, no shared pod read unless `includePodImageSbom` needs it, and `workloadAsset` receives no topology argument ⇒ output identical to 098.
2. **Evaluation order per Project**: list inventory (existing, fail-closed) → if either opt-in is on, one shared pod/controller read → SBOM pass consumes images (unchanged semantics) → topology pass lists Services, then resolves exposure → yield workloads with `observedTopology`, then Routes, then claims, as today. Routes are yielded in the same Project loop, so every target `externalId` is yielded in the same run.
3. **Resolution** (pure function): for each Route, backends = `spec.to` + `spec.alternateBackends`, kind `Service` (absent kind = Service), weight ≠ 0 (absent = 100); each backend name → Service in the Route's Project with a non-empty string selector and `type ≠ ExternalName`; live pods = phase not `Succeeded`/`Failed` and no `deletionTimestamp`, all selector pairs equal to pod labels; pod → workload key via the shared owner resolution; result map `workloadKey → Set<Route externalId>`.
4. **Emission**: every workload of a fully-read Project gets `observedTopology` = sorted, de-duplicated `ATTACHED_TO` entries (possibly `[]`); if the pod read or Service list for the Project did not complete, the field is omitted and `details.capabilities.observedTopology` carries the marker. The Cluster asset gains `capabilities.observedTopology` (worst marker across Projects) only when the option is on.
5. **Failure policy**: 401, TLS, and abort propagate (existing `mustPropagate`); every other failure on the Service list or the shared pod read maps to an `OK/FORBIDDEN/UNAVAILABLE/ERROR` outcome with a status-class-only message (existing `outcomeFor` shape). Inventory lists keep Amendment 1 behavior.
6. **Backend**: `import-run-service.ts` and `remote-run-service.ts` read `scope.importObservedTopology` generically and the visibility SQL does the same; verified by task, no source change planned.
7. **Frontend**: the importer form is schema-driven (spec 037) so the boolean renders from the manifest; Topology and Product disclosure are provider-agnostic. A task verifies the copy ("network attachments") reads acceptably for Route targets; any copy change is out of scope unless wrong.
8. **ClusterRole coverage test** (098) is extended to run with the topology option on and assert `services` is granted and nothing sensitive is.

## ADR fidelity (AGENTS.md)

- **ADR-136 Amendment 3**: OpenShift as second carrier; `ATTACHED_TO` to a Route component (a `NETWORK` component with its own instance) means "this workload instance is currently reached through that Route"; relation set unchanged (still exactly three).
- **ADR-138 Amendment 4**: option, resolution chain, live-pod evidence basis, scaled-to-zero ⇒ empty set, `services` permission, Services not imported as components, enrichment failure policy (scoped extension of Amendment 3 item 4), no new secrets.
- Back-pointers: `**Amended by**` on ADR-136 and ADR-138; update the amends lists in `researches/architecture-decisions.md`.

## Post-design Constitution re-check

Unchanged — design adds no DB writes, no dependency, no credential, no tenant concept, no importer-declared edge. Pass.
