# Implementation Plan: Observed Topology Core

**Branch**: `091-observed-topology-core` | **Date**: 2026-12-04 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/091-observed-topology-core/spec.md`

## Summary

Implement the core slice of Observed Component Topology: a presence-sensitive optional `observedTopology` field on `DiscoveredAssetInstance`; typed current-state claim tables for `RUNS_ON`, `ATTACHED_TO`, and `MOUNTS`; completed-run-only ingestion and per-subject reconciliation in both hub and remote-agent execution paths; visibility gated by the reporting Source's currently bound `importObservedTopology` configuration; and a dedicated authenticated, paginated Component read API for forward and reverse one-hop claims.

The implementation deliberately excludes Docker emission, importer configuration UI, Component-detail topology UI, Product Supporting-infrastructure UI, topology history, suppression, recursive traversal, alerts, and Product-health effects. ADR-136 and the required ADR back-pointers are re-recorded in this branch because the prior monolithic draft was discarded.

## Technical Context

**Language/Version**: TypeScript 6 (pnpm workspace)

**Primary Dependencies**: `@componode/core` contracts/Zod, Fastify routes, Kysely/PostgreSQL persistence, existing importer-run services, existing testcontainers/Vitest infrastructure

**Storage**: PostgreSQL; three typed claim tables with UUID v7 ids and CHECK constraints/constants where applicable

**Testing**: Core unit tests, backend integration tests with testcontainers, backend API contract tests, generated-doc checks, and targeted Playwright catalog-data integrity coverage where the workload can exercise the API surface

**Target Platform**: Self-hosted Linux/Docker Compose backend; Windows-compatible development shell

**Project Type**: Web-service backend/core contract feature

**Performance Goals**: Reads are server-paginated (default 25, maximum 100); no unbounded reverse fan-out; claim writes are batched per completed run and indexed by subject, target, and Source

**Constraints**: No `sql.raw()`/`sql.fragment()`; Zod validation at route boundary; authenticated side-effect-free GET; controlled error shape; no secrets in logs; no polymorphic edge table; no activity-feed writes from importer reconciliation; no behavior change for non-adopting importers

**Scale/Scope**: Initial vocabulary exactly three relations; same-run/same-Source resolution only; current-state rows rather than history; one-hop reads only

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I. Single-organization**: Pass — no tenant/organization concept.
- **II. Importer-first**: Pass — importers only yield optional facts; core owns validation, persistence, reconciliation, and reads.
- **III. Two-level taxonomy**: Pass — no category/provider changes.
- **IV. Environment-as-instance**: Pass — subjects are existing `ComponentInstance` rows; no lifecycle/status conflation.
- **V. Factual vs. meaning layer**: Pass — observed topology is factual placement/attachment/mount evidence, explicitly not curated dependency, Product hierarchy, or Product health.
- **VI. Test-first**: Pass — tasks begin with contract/persistence/API failing tests before implementation; integration coverage uses testcontainers.
- **VII. Observability**: Pass — completion pass returns structured counts and is logged through existing run logging; no `console.log` or secret exposure.

No violations require Complexity Tracking.

## Phase 0 Research Outcome

Research is consolidated in [research.md](./research.md). Key decisions:

1. Use exactly three typed tables rather than a polymorphic table or existing edge junctions.
2. Stage declarations in memory while assets stream; apply them in one completed-run pass so failed/cancelled/interrupted runs write and retire nothing.
3. Implement the pass once as a service shared by in-process and remote-agent completion paths.
4. Use fixed standard scope key `importObservedTopology` for ingestion enablement and read visibility; carrier-specific schema/UI lands later.
5. Treat unresolved targets as subject-level incomplete authority: no partial replacement for that instance.
6. Expose `GET /api/v1/components/{id}/observed-topology` with `direction=forward|reverse`, `includeGone`, `page`, and `pageSize`.

## Phase 1 Design

- Data model: [data-model.md](./data-model.md)
- Contracts:
  - [importer-contract.md](./contracts/importer-contract.md)
  - [observed-topology-api.md](./contracts/observed-topology-api.md)
  - [persistence-and-reconciliation.md](./contracts/persistence-and-reconciliation.md)
- Validation guide: [quickstart.md](./quickstart.md)

## Project Structure

### Documentation (this feature)

```text
specs/091-observed-topology-core/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── importer-contract.md
│   ├── observed-topology-api.md
│   └── persistence-and-reconciliation.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/
├── constants/observed-topology.ts          # relation vocabulary
├── contracts/discovered-asset.ts           # instance field + entry type
├── contracts/observed-topology.ts          # API read types
├── schemas/components.ts                   # query schema
├── validation/discovered-asset.ts          # contract validation
└── index.ts                                # exports

packages/backend/src/
├── db/migrations/039_observed_topology_claims.ts
├── db/types.ts                             # row types + DB mapping
├── services/observed-topology-pass.ts      # completed-run write/reconcile pass
├── services/observed-topology-service.ts   # bounded forward/reverse reads
├── services/import-run-service.ts          # declaration staging + hub completion hook
├── services/remote-run-service.ts          # declaration staging + remote completion hook
└── routes/components.ts                    # dedicated GET endpoint

packages/backend/test/
├── unit/                                   # validation/API docs/service tests
└── integration/                            # ingestion/reconciliation/visibility/read tests

playwright/tests/api/                       # targeted catalog-data integrity coverage

docs/
├── openapi.yaml                            # ADR-104 endpoint contract
└── api.md                                  # regenerated endpoint tables

researches/adrs/
├── ADR-136-observed-component-topology.md  # ratified architecture record
└── targeted back-pointers in ADR-048/057/103/121/128 + index

CONTEXT.md                                  # canonical topology vocabulary
docs/roadmap.md                             # shipped/next status at ship time
```

**Structure Decision**: Core contract types live in leaf `packages/core`; all write/read persistence lives in `packages/backend`; no importer package or frontend package is modified in this slice. The endpoint is added to the existing component route module because it is a Component-scoped read.

## Constitution Check — Post-Design

The design remains compliant. The only new cross-boundary contract is factual instance data in the importer payload; importers still cannot write the database or declare Product meaning. Typed claim tables preserve ADR-048's relational doctrine. The completed-run-only pass strengthens ADR-057's presence-sensitive doctrine without changing BOM or declared-edge behavior.

## Complexity Tracking

No constitutional violations.
