# Implementation Plan: OpenShift Observed Topology — storage mounts and cluster placement

**Branch**: `101-openshift-storage-placement-topology` | **Date**: 2026-12-18 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/101-openshift-storage-placement-topology/spec.md`

## Summary

Extend the existing `importObservedTopology` opt-in of `importer-openshift` so each workload's aggregate instance reports, in one authoritative `observedTopology` set, `ATTACHED_TO` (spec 099), `MOUNTS` to same-run PersistentVolumeClaim components (destination = container mount path) and `RUNS_ON` the same-run Cluster component. Evidence is the pod specs already read for pod-image SBOMs and Route exposure; no new request, permission, config key, backend, frontend or core change. Ratified as ADR-136 Amendment 4 and ADR-138 Amendment 6.

## Technical Context

**Language/Version**: TypeScript (Node 22), pnpm workspaces
**Primary Dependencies**: existing only (`@componode/core` types, Zod). No new dependency.
**Storage**: none new; claims persist in the existing `observed_runs_on_claims` / `observed_mounts_claims` tables (ADR-136), with no migration.
**Testing**: vitest (`importer-openshift`: pure resolver, importer wiring, RBAC coverage, `validateDiscoveredAsset`); Playwright (OpenShift mock gains pods with claim volumes; Topology tab assertions).
**Target Platform**: Hub and Import Agent (shared importer code, identical output)
**Project Type**: monorepo package change + docs/ADRs
**Performance Goals**: in-memory pass over pods already fetched; negligible.
**Constraints**: no new RBAC; nothing on secrets/configmaps; no volume contents, subPaths, or host paths emitted; option-off output unchanged.
**Scale/Scope**: hundreds of workloads, thousands of pods per cluster.

## Constitution Check

| Principle | Result |
|---|---|
| I Single-organization | pass — no tenant concepts |
| II Importer-first | pass — importer reports facts; core reconciles; no DB access |
| III Two-level taxonomy | pass — no new categories |
| IV Environment-as-Instance | pass — subject is the workload instance; targets are logical Components |
| V Factual vs. meaning | pass — provider-reported pod-spec facts only; nothing inferred |
| VI Test-first | pass — tasks put failing tests before each change |
| VII Observability | pass — counts-only log line and capability marker; no paths or names logged |

Re-check after design: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/101-openshift-storage-placement-topology/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── checklists/requirements.md
└── tasks.md
```

No `contracts/`: no endpoint, config key or core contract changes.

### Source Code (repository root)

```text
packages/importer-openshift/
├── src/storage-topology.ts   # NEW: resolveWorkloadStorage(), pure; mounts + placement
├── src/mapping.ts            # WorkloadTopology.entries widened to DiscoveredObservedTopology[]
├── src/importer.ts           # merge exposure + storage + placement; claim set per Project; log counts
├── src/config.ts             # importObservedTopology description only
├── src/manifest.ts           # version 1.3.0 -> 1.4.0
└── test/                     # storage-topology.test.ts (new), observed-topology.test.ts, rbac-coverage.test.ts

playwright/mocks/openshift/server.ts, playwright/tests/importers/openshift-observed-topology.spec.ts, playwright/coverage-matrix.md
docs/importers/openshift.md (+ generated importer docs), docs/roadmap.md, docs/architecture.md (if carriers named)
researches/adrs/ADR-136*, ADR-138*, architecture-decisions.md
.changeset/openshift-storage-placement-topology.md
```

**Structure Decision**: a sibling pure module to `route-exposure.ts`; the importer composes the three evidence sources into one entry list per workload. `importer.ts` contains non-UTF-8 bytes, so it is edited byte-safely (see research R6).

## Design notes

- **Per-Project chain**: pods (shared read) + Services (for Route exposure) + claims (already listed as `res.claims`). Any failed pod/controller/Service read degrades the whole Project (existing spec 099 behavior, now also suppressing placement and mounts).
- **Mounts**: for each live pod resolved to workload W, volumes with `persistentVolumeClaim.claimName` are matched to `containers` and `initContainers` `volumeMounts[].name`; each match gives (claim, `mountPath`). Entries are de-duplicated and sorted for determinism.
- **Claim resolution**: claim externalIds are built from the Project's yielded claim names (`res.claims`). A mounted claim name not in that set, or a mount with an empty/missing `mountPath`, marks W unresolved: W omits `observedTopology` and carries a marker; other workloads are unaffected.
- **Placement**: `RUNS_ON` the Cluster externalId (`buildExternalId(identity, {kind:"Cluster", name:"cluster"})`), added for every workload of a fully-read Project.
- **Marker**: reuse `capabilities.observedTopology`; an unresolved mount reports `UNAVAILABLE` with a count-only message.

## ADR fidelity (AGENTS.md)

- ADR-136 Amendment 4: OpenShift reports `MOUNTS` to PVC components and `RUNS_ON` the Cluster component; relation set unchanged.
- ADR-138 Amendment 6: supersedes Amendment 4 item 2 ("no `RUNS_ON` or `MOUNTS`"); evidence, resolution, failure policy, no new permission, version bump.
- Back-pointers on both ADRs and updated amends lists in `researches/architecture-decisions.md`.

## Post-design Constitution re-check

Pass. Additive, default-off, no principle conflicts.
