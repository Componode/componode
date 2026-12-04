# Implementation Plan: Docker Topology Carrier

**Branch**: `092-docker-topology-carrier` | **Date**: 2026-12-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/092-docker-topology-carrier/spec.md`

## Summary

Make `@componode/importer-docker` the first production Observed Component
Topology carrier behind a per-config `importObservedTopology` boolean
(default `false`). When enabled, concrete container instances emit:

- `RUNS_ON` → the always-emitted same-source `docker-engine` component;
- `ATTACHED_TO` → exact same-run network components for real container
  network attachments;
- `MOUNTS` → exact same-run volume components for Docker `type=volume`
  mounts, destination-qualified.

Swarm service aggregate instances emit only `ATTACHED_TO` entries for
explicit `Spec.Networks` attachments that exactly resolve to same-run
network components. No service/node placement, per-task topology, service
mounts, bind/tmpfs mounts, traffic/ports/labels inference, or sensitive host
layout data is admitted.

The core contract, persistence, reconciliation, visibility, and read API
from spec 091 remain unchanged. The work is therefore concentrated in the
Docker importer, its schema-driven configuration surface, tests, ADR-121,
and user documentation. Hub and Agent share the same importer code path.

Phase-0 design decision: exact network resolution requires the same-run
network inspect inventory. When the opt-in is enabled the importer loads and
caches network list/inspect data before emitting carrier assets, then reuses
that cache for the existing infrastructure-asset phase. When disabled the
existing call and yield ordering remains unchanged.

## Technical Context

- **Language/Version**: TypeScript 6
- **Primary Dependencies**: `dockerode`, Zod, `@componode/core`; backend Fastify/Kysely only for integration verification; React schema-driven importer form already exists
- **Storage**: PostgreSQL — **no schema changes**; spec 091 claim tables and config JSONB scope already exist
- **Testing**: Vitest unit tests in `packages/importer-docker/test/`; backend integration tests with Testcontainers; frontend Testing Library; targeted Playwright API/catalog-data coverage per AGENTS.md
- **Target Platform**: Self-hosted Hub and Import Agent executors running Docker Engine API clients
- **Project Type**: pnpm monorepo importer feature plus docs/ADR
- **Performance Goals**: zero new Docker endpoint families; network list/inspect calls are reused, not duplicated; existing inspect concurrency ≤ 8 preserved
- **Constraints**: ADR-121 minimization and ADR-136 fail-closed admission; no IPAM/endpoint addressing, raw host paths, volume mountpoints/options, env, logs, stats, events, task inspect, secrets, or config contents; disabled behavior unchanged; no OpenAPI endpoint changes
- **Scale/Scope**: Docker importer config/mapping/emission helpers and tests, backend integration regression tests, frontend form tests, docs/ADR/roadmap, targeted Playwright coverage

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I — Single-Organization, Self-Hosted**: Pass — per-source importer configuration only; no tenancy.
- **II — Importer-First**: Pass — importer remains pull-only, core-only dependency, emits validated `DiscoveredAsset` instances; persistence stays in backend core.
- **III — Two-Level Taxonomy**: Pass — uses existing `COMPUTE`, `NETWORK`, `STORAGE`, `CONTAINER`, and `CONTAINER_ORCHESTRATION` categories; no taxonomy change.
- **IV — Environment-as-Instance**: Pass — subjects are existing component instances; no lifecycle/status conflation.
- **V — Factual vs. Meaning Layer**: Pass — observed topology remains provider-reported factual evidence, not dependency/Product hierarchy/health input.
- **VI — Test-First**: Pass — tasks begin with failing config, resolver, emission, validation, backend integration, frontend form, and Playwright tests before implementation.
- **VII — Observability from Day One**: Pass — uses existing `reportPhase` and run-completion logging; no uninstrumented runtime path.

**Post-design gate**: PASS — no violations or complexity exceptions.

## Architecture and Data Flow

1. **Configuration**: `dockerConfigBase` gains strict optional boolean
   `importObservedTopology` defaulting to `false`. Manifest JSON Schema
   generation and the generic importer form expose it automatically; no
   custom widget is required. Guided setup remains minimal and docs explain
   post-create enablement.
2. **Network resolution input**: when enabled, importer loads network list
   + inspect data before yielding Swarm service or container carrier assets.
   It caches the inspect rows and reuses them in the existing infrastructure
   phase. When disabled, current ordering is untouched.
3. **Network reference resolver**: pure helper indexes inspected networks
   by provider ID and by name/scope. Container references prefer the
   attachment object's `NetworkID`, then exact key-as-ID, then key-as-name
   only when exactly one scope matches. Swarm `Spec.Networks[].Target` uses
   the same exact ID/unique-name logic. Ambiguous, missing, or unsupported
   references make that subject omit `observedTopology` entirely.
4. **Container topology builder**: pure helper starts with `RUNS_ON` target
   `sourceIdentity` (the engine asset externalId), adds resolved
   non-`none` network attachments, and adds `MOUNTS` for each `Type=volume`
   mount with non-empty `Name` and non-empty `Destination`. Volume external
   IDs use the ratified `{source}::volume:{name}` format. Missing volume
   assets are left for the core's same-run fail-closed resolution. Bind and
   tmpfs entries are ignored by design.
5. **Swarm topology builder**: after `mapSwarmService`, attach exact
   resolved network entries to the aggregate instance; no networks → `[]`;
   unresolved/ambiguous reference → omit the field for that instance.
6. **Backend/core**: no changes expected. Existing Hub and remote completion
   paths collect presence-sensitive declarations and apply the shared
   topology pass when scope contains `importObservedTopology: true`.
7. **ADR/docs**: ADR-121 gains a carrier amendment; importer guide and
   generated contract table are regenerated/updated; roadmap flips only in
   the ship commit.

## Project Structure

### Documentation (this feature)

```text
specs/092-docker-topology-carrier/
├── plan.md
├── research.md
├── data-model.md
├── contracts/
│   ├── docker-observed-topology.md
│   └── configuration-and-rollout.md
├── quickstart.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/importer-docker/src/
├── config.ts             # importObservedTopology schema field
├── topology.ts           # NEW pure resolution/emission helpers
├── mapping.ts            # minimally widened network attachment typing
├── swarm.ts              # optional topology attachment seam or post-processing type support
└── importer.ts           # gated emission + cached network inspect reuse
packages/importer-docker/test/
├── topology.test.ts      # NEW resolver/builder matrix
├── importer.test.ts      # gated end-to-end emission and ordering
├── swarm.test.ts         # service network topology cases
└── declared-edges.test.ts# config schema assertions
packages/backend/test/integration/
├── docker-import.test.ts # Docker-shaped Hub ingestion/claim assertions
└── remote-run.test.ts    # Docker-shaped remote completion regression
packages/frontend/src/test/unit/
└── importer-form-scope.test.tsx # schema-driven boolean UX coverage
playwright/tests/api/ or tests/data/
└── targeted catalog-data/API integrity coverage
researches/adrs/ADR-121-docker-importer.md
researches/architecture-decisions.md
docs/importers/docker.md
docs/roadmap.md
```

**Structure Decision**: importer-centered feature. No core contract,
database migration, API endpoint, agent protocol, or custom frontend widget
is planned; frontend exposure is the existing schema-driven form.

## Phase breakdown (for /speckit-tasks)

1. **Contract tests first**: config schema default/strictness; pure network
   resolver; container topology matrix; Swarm topology matrix; disabled
   omission; `validateDiscoveredAsset` on every carrier shape.
2. **Importer implementation**: config field, topology helper, mapping type
   widening, cached network inspect path, service/container wiring.
3. **Executor ingestion regressions**: Docker-shaped Hub and remote-agent
   integration tests prove existing spec-091 passes persist/refresh/hide
   claims correctly.
4. **Configuration UX/docs/ADR**: frontend schema-form coverage, ADR-121
   amendment/index, importer guide update + generated docs, any docs-gate
   regeneration.
5. **Playwright and ship preparation**: targeted API/catalog-data coverage,
   roadmap update, verification and documentation checks.
