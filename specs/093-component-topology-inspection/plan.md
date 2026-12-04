# Implementation Plan: Component Topology Inspection

**Branch**: `093-component-topology-inspection` | **Date**: 2026-12-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/093-component-topology-inspection/spec.md`

## Summary

Add a read-only **Topology** tab to Component detail so users can inspect current one-hop Observed Component Topology without using the API directly. The tab uses the existing authenticated observed-topology read, extended additively so every claim carries an explicit `subjectComponent` reference. Forward mode shows topology reported by the focused Component's instances; reverse mode shows workload instances targeting the focused Component. Rows preserve instance attribution, factual relation wording, mount destination, target/subject Component navigation, freshness, and per-Source provenance. Hidden, empty, gone, error, and high-fan-out states remain explicit.

The implementation is a frontend-centered feature with one bounded backend read enrichment. It adds no database migration, importer behavior change, topology write-path change, recursive traversal, suppression, Product Supporting-infrastructure aggregation, or Product-health effect. UX uses a dense paginated table rather than a graph canvas: the data is one-hop, provenance-heavy evidence, and the repository's data-heavy table/state patterns provide clearer semantics and accessibility than a visual graph.

## Technical Context

- **Language/Version**: TypeScript 6 (pnpm workspace)
- **Primary Dependencies**: Fastify + Kysely backend; React/Vite + TanStack Query + React Router + Tailwind/shadcn-ui frontend; `@componode/core` contracts
- **Storage**: PostgreSQL — **no schema changes**; existing typed observed-topology claim tables are read only
- **Testing**: Vitest backend integration tests with Testcontainers; frontend Vitest + Testing Library unit tests; targeted Playwright browser/API coverage per AGENTS.md
- **Target Platform**: Self-hosted Componode web application and API
- **Project Type**: pnpm monorepo web-service feature touching `core`, `backend`, `frontend`, docs, ADR, and Playwright
- **Performance Goals**: server-paginated reads only (default page size 25, maximum 100); no per-row owning-Component lookups or unbounded client accumulation; topology data loads when the Topology tab is opened
- **Constraints**: authenticated side-effect-free read; factual one-hop evidence only; no causal/impact/health wording; hidden rows never exposed; gone subjects default-excluded; WCAG keyboard/screen-reader operation; no horizontal page overflow at supported desktop widths
- **Scale/Scope**: one additive API response field, one backend query enrichment, one frontend query hook/mapper/view module/panel integration, documentation/ADR updates, unit/integration/browser coverage

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I — Single-Organization, Self-Hosted**: Pass — all behavior remains deployment-local and uses existing RBAC/session authentication; no tenant concept.
- **II — Importer-First**: Pass — importers and topology write ingestion are unchanged; this feature only reads already-persisted claims.
- **III — Two-Level Taxonomy**: Pass — renders existing category/provider/resourceType metadata; no taxonomy additions.
- **IV — Environment-as-Instance**: Pass — instance operational status and environment remain distinct from Component lifecycle; gone inclusion is explicit and labeled.
- **V — Factual vs. Meaning Layer**: Pass — observed topology remains factual evidence and is not converted into dependency, composition, impact, or health meaning.
- **VI — Test-First**: Pass — tasks begin with failing backend contract, frontend panel/mapper, and Playwright specifications before implementation.
- **VII — Observability from Day One**: Pass — no new runtime write path or importer path; existing API request instrumentation covers the bounded read.

**Post-design gate**: PASS — no violations or complexity exceptions.

## Architecture and Data Flow

1. **Observed-topology read enrichment**: `ObservedTopologyClaimItem` gains a required `subjectComponent` object using the existing Component reference shape (`id`, `name`, `slug`, `category`, `provider`, `resourceType`, `lifecycle`). The backend read joins the subject instance's owning Component once in the same bounded query and populates the object for both directions. This is additive; no endpoint path, query parameter, permission, persistence, or migration changes.
2. **API documentation**: `docs/openapi.yaml` documents `subjectComponent`; `docs/api.md` is regenerated through the owning docs script. Existing backend contract tests continue enforcing route/security documentation alignment.
3. **Frontend query seam**: `useObservedTopology(componentId, {direction, includeGone, page, pageSize})` lives in `packages/frontend/src/api/hooks/components.ts` and keys queries by all parameters. `mapObservedTopology` in `packages/frontend/src/api/mappers/catalog.ts` is the sole conversion seam into view types.
4. **Component detail integration**: `Topology` is inserted as a canonical validated tab (`overview`, `relationships`, `bom`, `topology` ordering may place it after Relationships) with `?tab=topology` deep-linking. The panel lazy-loads only when its tab content mounts.
5. **Inspection panel**: a query-owning `ComponentTopologyPanel` renders controls, hidden-count notice, table, expansion, and pagination. Direction choices are user-labeled **Instance topology** (forward) and **Observed workloads** (reverse), with explanatory copy beneath. Forward is the deterministic initial direction because it is the focused Component's own instance evidence; empty copy explicitly points users to the reverse choice when inspecting shared infrastructure.
6. **Row semantics**: one table row per grouped logical claim. Columns show factual relation phrase, subject instance context, the relevant Component link (target in forward mode; owning subject Component in reverse mode), mount destination, latest observed time, and provenance count. Expanding a row reveals every provenance entry with readable Source/importer identity plus Source and import-run links when IDs are present.
7. **State semantics**: hidden claims show an informational count notice; visible rows remain unaffected. Zero visible rows render an honest direction-specific empty state. Gone subjects are default-excluded; an explicit **Include gone** control resets pagination and labels included rows. Errors use the standard inline error/retry states.
8. **Pagination**: the existing `ListPagination` pattern owns visible totals/ranges and page-size controls. Direction and include-gone changes reset page to 1 and clear expanded rows.
9. **Documentation/decisions**: `docs/using-the-catalog.md` replaces the API-only topology paragraph with the inspection surface; `docs/ux.md` canonical Component tabs include `topology`; ADR-136 gains a spec-093 UI amendment and the ADR index is updated.

## Project Structure

### Documentation (this feature)

```text
specs/093-component-topology-inspection/
├── plan.md
├── research.md
├── data-model.md
├── contracts/
│   ├── observed-topology-read.md
│   └── component-topology-ui.md
├── quickstart.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/core/src/contracts/observed-topology.ts     # additive subjectComponent contract type
packages/backend/src/services/observed-topology-service.ts
packages/backend/test/integration/observed-topology.test.ts
packages/frontend/src/api/hooks/components.ts        # useObservedTopology
packages/frontend/src/api/mappers/catalog.ts         # mapObservedTopology
packages/frontend/src/ux/lib/view-types.ts           # topology view types
packages/frontend/src/ux/components/catalog/
├── component-detail.tsx                             # Topology tab integration
└── component-topology.tsx                           # NEW query-owning panel + table
packages/frontend/src/test/unit/
├── component-topology.test.tsx                      # NEW panel behavior matrix
└── ux-mappers.test.ts                               # mapper coverage
playwright/tests/
├── api/observed-topology.spec.ts                    # positive API/UI regression updates
└── journeys/component-topology.spec.ts              # NEW browser journeys
docs/openapi.yaml
docs/api.md                                          # generated region refresh
docs/using-the-catalog.md
docs/ux.md
researches/adrs/ADR-136-observed-component-topology.md
researches/architecture-decisions.md
```

**Structure Decision**: existing package seams are preserved. Core owns the shared response type; backend owns query composition; frontend API hooks/mappers own transport and conversion; the UX module owns presentation. No importer package changes.

## Phase breakdown (for /speckit-tasks)

1. **Contract tests first**: extend backend integration and OpenAPI expectations for `subjectComponent`; add frontend mapper/panel test fixtures and Playwright browser expectations before implementation.
2. **Backend read enrichment**: core response type, service join/group mapping, OpenAPI/docs regeneration.
3. **Frontend topology panel**: query hook, mapper/view types, table/expansion/provenance/state/pagination behavior, Component detail tab wiring.
4. **Browser/data integrity coverage**: update the spec-092 negative UI assertion into positive coverage and add focused forward/reverse/hidden/gone/deep-link journeys.
5. **Docs/ADR/ship preparation**: user docs, UX canonical tabs, ADR-136 amendment/index, documentation gates, roadmap ship edit in the final commit.
