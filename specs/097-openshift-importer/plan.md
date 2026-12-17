# Implementation Plan: OpenShift importer (inventory)

**Branch**: `097-openshift-importer` | **Date**: 2026-12-17 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/097-openshift-importer/spec.md`

## Summary

Add a new, self-contained `@componode/importer-openshift` package that lists an
OpenShift cluster's Cluster, Projects, workloads, Routes and PVCs through the
cluster REST API (read-only, paginated, `node:https`, bearer token) and yields
them as `DiscoveredAsset`s. The connection is config-carried (`endpoint` plus
`token`/`caCert` credentials) so the importer runs on the Hub and on Import
Agents with no target registry (ADR-138 Amendment 1). Source identity is the
cluster ID; each workload gets one aggregate Instance. The backend gains an
`openshift` source-group strategy (source group + one app group per Project);
core gains the `OPENSHIFT` provider and a CHECK-rebuild migration; both
executors register the package. Docs, a mock-cluster Playwright suite and a
changeset complete the work. SBOM/edges, topology and Route TLS are follow-ups.

## Technical Context

**Language/Version**: TypeScript (ESM, `"type": "module"`), Node ≥ the repo's
pinned engine; versions pinned per package (`typescript ^6`, `vitest ^5`, `zod ^4`).

**Primary Dependencies**: `@componode/core` (workspace) and `zod` only — same
set as `importer-kubernetes`. No new dependency: TLS with a custom CA uses
`node:https`; glob matching is a small in-package function.

**Storage**: PostgreSQL via core/back-end only. The importer never touches the
DB (ADR-065). One migration (`040`) rebuilds `components_provider_check` from
`COMPONENT_PROVIDERS` (the 015/036 pattern).

**Testing**: vitest unit tests in the package (every importer test exercises
`validateDiscoveredAsset`); backend unit + integration tests for the group
strategy and provider migration; frontend unit tests for the mappers; Playwright
against a new `mock-openshift` server (ADR-029 A1).

**Target Platform**: Hub (Fastify in Docker Compose) and the Import Agent
container; both import the manifest/impl from the same package (lockstep set 10→11).

**Project Type**: pnpm monorepo — new importer package plus small edits to
core, backend, agent, frontend, docs, Dockerfiles and Playwright.

**Performance Goals**: Bounded cost proportional to workloads, not pods:
`limit=500` pages, at most 4 concurrent per-Project list streams, 30 s per
request, run-wide request budget (default 20 000) after which the run fails.
No SLO beyond "a 100-Project / 5 000-workload cluster completes in a single
scheduled interval".

**Constraints**: Read-only; TLS verify always on; no redirects; no Secret or
ConfigMap request; no annotations collected except two allowlisted OpenShift
display keys; tokens and response bodies never logged; a forbidden inventory
kind fails the run (ADR-138 A1).

**Scale/Scope**: One cluster per config (one Source). Up to a few hundred
Projects and a few thousand workloads per cluster.

## Constitution Check

*GATE: passed before Phase 0; re-checked after Phase 1 — no violations.*

| Principle | Result |
| --------- | ------ |
| I. Single-organization, self-hosted | Pass — no tenant layer; one Source per cluster. |
| II. Importer-first | Pass — pull-only `AsyncGenerator<DiscoveredAsset>`, reports source identity before the first yield, depends only on `core` (ADR-056/057/065/119). |
| III. Two-level taxonomy | Pass — category + provider + free `resourceType`; `OPENSHIFT` added through the ADR-013 pattern. |
| IV. Environment-as-Instance | Pass — environment lives on the Instance; `Component.lifecycle` vs `Instance.status` kept apart; GONE/RETIRED defaults unchanged. |
| V. Factual vs. meaning layer | Pass — importer emits facts only; no Digital Products, no auto-wired edges; Project is a Component and a group, not a Product. |
| VI. Test-first | Pass — tasks order failing tests before each implementation unit. |
| VII. Observability | Pass — run phases via `reportPhase`, structured logger counts only, capability markers on the Cluster Component. |
| Security (ADR-084–102, 107) | Pass — parameterized-only; creds in `credentials` table; no secrets in logs; fail-closed TLS. |
| ADR fidelity | ADR-138 + Amendment 1 ratify the surface; amended ADRs carry back-pointers. |
| Documentation gate | Planned: importer guide, sidebar, generated regions, roadmap, AGENTS.md count, `docs:*:check`. |

## Project Structure

### Documentation (this feature)

```text
specs/097-openshift-importer/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── importer-contract.md      # asset shapes, identity, status table
│   └── configuration.md          # config schema, secrets, RBAC, errors
├── checklists/requirements.md
└── tasks.md                      # /speckit-tasks
```

### Source Code (repository root)

```text
packages/importer-openshift/            # NEW
├── package.json  tsconfig.json
├── src/
│   ├── index.ts  manifest.ts  config.ts  importer.ts
│   ├── client.ts        # node:https REST client: auth, CA, pagination, budget, redaction
│   ├── discovery.ts     # per-kind list calls, 404/403 policy, capability markers
│   ├── identity.ts      # cluster ID → sourceKey → endpoint; externalId builder
│   ├── mapping.ts       # kind → DiscoveredAsset; status table; bounded details
│   ├── filter.ts        # glob include/exclude + system-Project rule
│   └── environment.ts   # label → Environment via map, workload→Project→OTHER
└── test/                # client, discovery, identity, mapping, filter, importer, config, redaction

packages/core/src/constants/component-providers.ts   # + OPENSHIFT (platforms, meta)
packages/core/src/importer-registry.ts               # + "@componode/importer-openshift"
packages/backend/src/db/migrations/040_openshift_provider.ts
packages/backend/src/services/source-group-service.ts # + `openshift` strategy
packages/backend/package.json  packages/agent/package.json   # + workspace dep
Dockerfile  Dockerfile.agent                          # + COPY package.json line
packages/frontend/src/ux/lib/domain.ts                # Provider union, label, IMPORTER_NAMES
packages/frontend/src/api/mappers/operations.ts       # importer → provider
packages/frontend/src/ux/components/importers/importer-form.tsx  # ADVANCED_SCOPE_KEYS.openshift

docs/importers/openshift.md  docs/importers/index.md (generated rows)
docs-site/.vitepress/config.ts  docs/architecture.md  docs/roadmap.md  AGENTS.md
.changeset/openshift-importer.md

playwright/mocks/openshift/server.ts  playwright/compose.test.yml
playwright/tests/importers/openshift-inventory.spec.ts  openshift-failures.spec.ts
playwright/tests/importers/registry-coverage.spec.ts  playwright/coverage-matrix.md
```

**Structure Decision**: One new importer package mirroring `importer-kubernetes`
(manifest/config/importer/index) with the HTTP and mapping concerns split into
small modules so each is unit-testable without a cluster. All cross-package
edits are registration-sized; no existing importer changes.

## Key Design Decisions

1. **Connection (A1)**: `endpoint` in scope, `token`/`caCert` credentials, no
   `targetRefKey`. Manifest: `reportsSourceIdentity`, `autoGroups: "source"`,
   `autoAppGroups: true`, no `declaredEdgesConfigKey`, `secrets: [token (required), caCert]`.
2. **Listing**: Projects via `project.openshift.io/v1/projects` (falls back to
   `core/v1/namespaces` on 404); workloads/Routes/PVCs listed **per included
   Project** so exclusion filters cut requests and namespace-scoped RBAC works.
3. **Failure policy** (A1): 404 on an API group → empty + `UNAVAILABLE` marker;
   403 or incomplete list on Project/workload/Route/PVC → fail run, nothing yielded
   after identity; `ClusterVersion`/`Infrastructure` degrade with markers.
4. **Yield order**: Cluster → per Project: Project, workloads, Routes, PVCs. A
   run that fails mid-way yields nothing the core can mistake for a complete
   inventory because the failure aborts the run (no COMPLETED reconciliation).
5. **Groups**: backend `openshift` strategy — source group `openshift-cluster-{hash}`
   named from the Source label, then the Cluster Component name; app kind
   `project` keyed by `details.project`, slug `openshift-app-{key}-{hash}`.
6. **Instances**: one per workload (aggregate) and one per Route (URL carrier);
   Cluster, Project and PVC Components carry `instances: []`.

## Complexity Tracking

No constitution violations. Two deliberate deviations from the ratified ADR text
are recorded in ADR-138 Amendment 1 (config-carried connection; fail-closed
forbidden inventory kinds) — both discovered from the code, not preferences.
