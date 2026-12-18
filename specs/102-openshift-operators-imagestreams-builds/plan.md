# Implementation Plan: OpenShift Operators, ImageStreams and BuildConfigs

**Branch**: `102-openshift-operators-imagestreams-builds` | **Date**: 2026-12-18 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/102-openshift-operators-imagestreams-builds/spec.md`

## Summary

Add a default-off opt-in `importPlatformObjects` to `importer-openshift` that imports OLM Operators (Subscription + installed ClusterServiceVersion), ImageStreams and BuildConfigs as read-only components, and records provider-stated relationships: workload → managing Operator (own ownerReferences), workload → ImageStream (exact pod image digest/internal-registry match), BuildConfig → input and output ImageStreams. Relationships are always recorded in component details; they become catalog `DEPENDS_ON` edges only when the existing `importDeclaredEdges` consent is on. Adds read-only `get`/`list` on three API groups to the documented ClusterRole. No backend, frontend, core or schema change. Ratified as ADR-138 Amendment 7.

## Technical Context

**Language/Version**: TypeScript (Node 22), pnpm workspaces
**Primary Dependencies**: existing only (`@componode/core`, Zod). No new dependency.
**Storage**: none new; assets/edges use existing tables, no migration.
**Testing**: vitest (`importer-openshift`: pure mappers/resolvers, importer wiring, discovery failure policy, RBAC coverage, `validateDiscoveredAsset`); Playwright (OpenShift mock gains OLM/image/build groups; catalog browsing + relationships assertions).
**Target Platform**: Hub and Import Agent (shared importer code)
**Project Type**: monorepo package change + docs/ADRs
**Performance Goals**: three extra list calls per selected Project (ImageStreams, BuildConfigs) plus two cluster-wide OLM lists; in-memory matching.
**Constraints**: no secrets/configmaps; no build runs/logs; Git URL userinfo stripped; option-off output and requests unchanged.
**Scale/Scope**: hundreds of ImageStreams/BuildConfigs, tens of Operators per cluster.

## Constitution Check

| Principle | Result |
|---|---|
| I Single-organization | pass |
| II Importer-first | pass — pull-only generator, no DB access; core reconciles |
| III Two-level taxonomy | pass — existing categories only (see research R1) |
| IV Environment-as-Instance | pass — one aggregate instance per Operator; ImageStream/BuildConfig carry no instance (like Route/claim) |
| V Factual vs. meaning | pass — only cluster-stated references; ambiguity omits |
| VI Test-first | pass — tasks order failing tests first |
| VII Observability | pass — counts-only log line; no names/URLs logged |

Re-check after design: unchanged.

## Project Structure

### Documentation (this feature)

```text
specs/102-openshift-operators-imagestreams-builds/
├── plan.md  research.md  data-model.md  quickstart.md
├── checklists/requirements.md
└── tasks.md
```

No `contracts/`: no endpoint or core contract changes (one importer config key, documented via the generated importer docs).

### Source Code (repository root)

```text
packages/importer-openshift/
├── src/platform-objects.ts   # NEW: pure mappers + resolvers (operator, imagestream, buildconfig, manager/image matching, URL redaction)
├── src/discovery.ts          # list specs: subscriptions, clusterserviceversions (cluster-wide), imagestreams, buildconfigs (per Project)
├── src/importer.ts           # wire opt-in, merge relationships into workload.relationships, log counts (edit byte-safely, R6)
├── src/config.ts             # importPlatformObjects key; importDeclaredEdges refine accepts it
├── src/manifest.ts           # version 1.4.0 -> 1.5.0
└── test/                     # platform-objects.test.ts (new), discovery.test.ts, importer-platform-objects.test.ts (new), rbac-coverage.test.ts, config.test.ts

playwright/mocks/openshift/server.ts, playwright/tests/importers/openshift-platform-objects.spec.ts, playwright/coverage-matrix.md
docs/importers/openshift.md (+ generated importer docs, docs/architecture.md importer label text if it enumerates kinds), docs/roadmap.md
researches/adrs/ADR-138* (Amendment 7), researches/architecture-decisions.md
.changeset/openshift-platform-objects.md
```

**Structure Decision**: sibling pure module to `route-exposure.ts` / `storage-topology.ts`; the importer composes it. Projects are processed sequentially, but ImageStream matching needs all ImageStreams of a Project before its workloads emit, and Operator/CSV data before any workload — so cluster-level OLM lists run once up front and per-Project ImageStreams/BuildConfigs are listed with the Project's resources.

## Design notes

- **Operators**: list Subscriptions and ClusterServiceVersions cluster-wide once (`optionalGroup`, 404 → authoritatively empty + `operators` marker; 403 → run fails). Identity `{identity}::Operator/{packageName}@{subscriptionNamespace}`. Installed CSV is the one named by `Subscription.status.installedCSV`; copies of the same CSV in other namespaces are ignored. Phase → instance status: `Succeeded`→RUNNING, `Failed|Replacing|Deleting|Pending|InstallReady|Installing|Unknown`→ERROR, none installed→STOPPED. Instance environment via existing label/Project mapping.
- **Manager link**: the workload's own `ownerReferences` hitting kind `ClusterServiceVersion` → Operator by CSV name+namespace (copy-aware: CSV copies carry `olm.copiedFrom`; resolve to the original). OLM sets this ownerReference on operator-created Deployments.
- **ImageStreams**: per Project, `status.tags[].items[0].dockerImageReference` + `image` digest + `spec.tags[].from`. Index digest and `image-registry.openshift-image-registry.svc:5000/{project}/{stream}@sha256:…` references. Workload matches when a pod-reported `imageID` digest is found under exactly one stream (across the run's imported streams); ≥2 or 0 → no link.
- **BuildConfigs**: `spec.strategy.type`, `spec.triggers[].type`, `spec.output.to` (kind ImageStreamTag → stream name before `:`), strategy `from` (ImageStreamTag), `spec.source.git.uri` (userinfo stripped, query dropped), `status.lastVersion`. Webhook secrets, `*Secret`, env, `spec.source.sourceSecret`, `triggers[].*.secret(Reference)` are never copied (allowlist mapping).
- **Edges** (only if `importDeclaredEdges`): workload `DEPENDS_ON` Operator / ImageStream; BuildConfig `DEPENDS_ON` its input and output ImageStreams (de-duplicated; self edges dropped by the backend). The workload `relationships` set is present (authoritative) only when pod/SBOM evidence for the workload is complete; otherwise omitted so prior edges survive (R4).
- **Failure policy**: served-group 403/incomplete → run fails; per-Project ImageStream/BuildConfig 404 → empty + marker; unresolvable references omit only that relation.
- **Marker**: `capabilities.platformObjects` OK/UNAVAILABLE with count-only message.

## ADR fidelity (AGENTS.md)

- ADR-138 Amendment 7: new opt-in, three kinds, categories/identities, relationship carrier reuse of ADR-133 (no new relation types), RBAC addition, supersedes decision 7 "Not imported" and Amendment 3 item 6; version `1.5.0`. Back-pointer on ADR-133 (reuse of the carrier by a sixth producer) only if its text enumerates carriers; update `researches/architecture-decisions.md` amends list.

## Post-design Constitution re-check

Pass. Additive, default-off, existing categories and relation types.
