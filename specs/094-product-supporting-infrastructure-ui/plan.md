# Implementation Plan: Product Supporting Infrastructure UI

**Branch**: `094-product-supporting-infrastructure-ui` | **Date**: 2026-12-04 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/094-product-supporting-infrastructure-ui/spec.md`

## Summary

Add a read-only **Supporting infrastructure** progressive-disclosure surface to the Product detail Components tab. The surface starts from the same reachable Component scope already used by that tab — direct Component dependencies, current ComponentGroup members, and Components inherited through composed child Products — and shows current one-hop observed topology beneath each reachable workload Component. It preserves factual placement/attachment/mount wording, instance attribution, target links, mount destinations, provenance, hidden/empty/gone semantics, and bounded pagination. It never reinterprets observed facts as curated dependency, impact, Product composition, recursive topology, or Product health.

The implementation is a frontend-centered composition with one additive backend aggregate read. Initial rendering uses a new grouped summary endpoint so collapsed rows can show distinct visible-target counts and hidden-count metadata without N+1 topology requests. Expanded rows lazily reuse the canonical forward `GET /components/:id/observed-topology` read, preserving the spec-091/093 persistence, visibility, pagination, corroboration, and provenance semantics. There is no database migration, importer-contract change, production importer behavior change, recursive topology model, or write path.

## Technical Context

**Language/Version**: TypeScript 6 (pnpm workspace)

**Primary Dependencies**: Fastify + Kysely backend; React/Vite + TanStack Query + React Router + Tailwind/shadcn-ui frontend; `@componode/core` contracts

**Storage**: PostgreSQL — **no schema changes**; existing Product edge tables and observed-topology claim tables are read only

**Testing**: Vitest backend integration tests with Testcontainers; frontend Vitest + Testing Library unit tests; targeted Playwright browser/API coverage per AGENTS.md

**Target Platform**: Docker Compose self-hosted web application; desktop-first browser UI usable at 768px width

**Project Type**: web-service + web frontend monorepo feature

**Performance Goals**: initial Product detail adds at most one grouped summary request; expanded detail reads are lazy and server-paginated (default page size 25); no N+1 fan-out or unbounded client accumulation

**Constraints**: authenticated side-effect-free GETs; strict Zod validation; no `sql.raw()`/`sql.fragment()`; no database migration; no recursive traversal; no Product-health effect; standard UX loading/empty/error/forbidden/not-found states; no page-level horizontal overflow at supported widths

**Scale/Scope**: Products with many reachable Components and high-fan-out topology; summary response is aggregate metadata for the already materialized Product scope, while expanded rows remain bounded per Component

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Result | Evidence |
| --- | --- | --- |
| I. Single-Organization, Self-Hosted | Pass | No tenant or organization concept; one authenticated catalog read. |
| II. Importer-First | Pass | Importer behavior and contract are unchanged; feature only reads persisted claims. |
| III. Two-Level Taxonomy | Pass | No taxonomy values or classification semantics change. |
| IV. Environment-as-Instance | Pass | Instance environment/status remain instance-scoped; no environment field or lifecycle conflation is introduced. |
| V. Factual vs. Meaning Layer | Pass | Supporting infrastructure remains provider-reported factual evidence and is not converted into curated Product/Component dependency or composition. |
| VI. Test-First | Pass | tasks.md will require failing backend/frontend/Playwright coverage before implementation. |
| VII. Observability from Day One | Pass | No new runtime write/job path; the read rides existing instrumented authenticated HTTP behavior. |

Post-design re-evaluation: **Pass** — the selected design adds one read-only aggregate endpoint and lazy frontend reads, with no new persistence, importer coupling, tenancy, health semantics, or test exemption.

## Project Structure

### Documentation (this feature)

```text
specs/094-product-supporting-infrastructure-ui/
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output (/speckit-plan command)
├── data-model.md        # Phase 1 output (/speckit-plan command)
├── quickstart.md        # Phase 1 output (/speckit-plan command)
├── contracts/           # Phase 1 output (/speckit-plan command)
│   ├── supporting-infrastructure-api.md
│   └── product-supporting-infrastructure-ui.md
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
packages/
├── core/
│   └── src/
│       ├── contracts/       # Product supporting-infrastructure summary contract types
│       ├── schemas/         # Strict includeGone query schema
│       └── index.ts         # Contract/schema exports
├── backend/
│   └── src/
│       ├── routes/products.ts
│       ├── services/
│       │   ├── product-dep-scope.ts
│       │   ├── product-supporting-infrastructure-service.ts
│       │   └── observed-topology-service.ts (read-only reference/reuse)
│       └── test/integration/
│           └── product-supporting-infrastructure.test.ts
├── frontend/
│   └── src/
│       ├── api/
│       │   ├── hooks/products.ts
│       │   ├── mappers/catalog.ts
│       │   └── types.ts
│       ├── ux/components/products/
│       │   ├── product-detail.tsx
│       │   └── product-supporting-infrastructure.tsx
│       ├── ux/components/catalog/ (shared observed-topology presentation seams)
│       ├── ux/lib/view-types.ts
│       └── test/unit/
│           ├── product-supporting-infrastructure.test.tsx
│           └── ux-mappers.test.ts
└── playwright/
    └── tests/journeys/
        └── product-supporting-infrastructure.spec.ts
```

**Structure Decision**: Follow the existing backend service/route + core contract + frontend mapper/view-component + Playwright journey layout. Shared observed-topology rendering pieces may be extracted from `component-topology.tsx` only where reuse avoids semantic duplication without changing the shipped Component Topology tab.

## Phase 0 Research Outcome

See [research.md](./research.md). Key resolved decisions:

1. Expanded detail rows reuse the canonical forward component observed-topology read rather than a duplicate product-scoped serializer.
2. One aggregate summary endpoint computes distinct visible-target counts and hidden counts across the Product's reachable scope without N+1 requests.
3. The UX is progressive row expansion inside the existing Components tab, not a new tab, Product Map layer, or flattened product-wide graph.
4. Detail rows keep the canonical logical-claim granularity; compact counts use distinct targets, avoiding unbounded nested target aggregation.
5. Existing `DepSource` attribution is surfaced with declared paths preferred over inherited attribution.
6. One surface-level include-gone control applies consistently to summary and detail.
7. The feature ships unflagged with docs and ADR-136 amendment in the same change.

## Phase 1 Design Artifacts

- [data-model.md](./data-model.md) — read-only inputs, derived summary model, visibility/count semantics, and state model.
- [contracts/supporting-infrastructure-api.md](./contracts/supporting-infrastructure-api.md) — endpoint, query, response, errors, count semantics, and documentation obligations.
- [contracts/product-supporting-infrastructure-ui.md](./contracts/product-supporting-infrastructure-ui.md) — placement, expansion, attribution, states, accessibility, and copy boundaries.
- [quickstart.md](./quickstart.md) — focused validation commands and end-to-end proof scenarios.

## Design Details

### Backend contract and service design

Add `GET /products/:slug/supporting-infrastructure/summary` beside the existing product package reads in `productRoutes`. The route authenticates with `verifySession`, strict-validates `includeGone`, delegates to a service, and returns standard `404`/`400` behavior.

The service resolves the Product by slug, computes `productComponentScope(product.id)`, and runs grouped aggregate queries over the three typed claim tables. The aggregate treats the union of claim families as one candidate set but counts `visibleTargetCount` as distinct target Component ids across that union. Visibility exactly mirrors `observed-topology-service`: non-retired Source, bound topology-enabled config, non-retired target, and gone-subject filtering according to `includeGone`. Hidden counts count persisted rows hidden by the Source/config predicate after the same target/gone filtering. The response includes all reachable Components, including zero-count rows, so the UI can distinguish no visible support from missing summary data.

`product-dep-scope.ts` may be additively widened to carry provider/resourceType for the summary Component reference. Existing Product detail consumers remain compatible because this is read-only additional data in the shared helper, not a contract removal.

### Frontend composition

`ProductDetail` receives a lazy summary hook keyed by Product slug and include-gone mode. The Components tab renders a compact factual support summary and adds a Supporting infrastructure expansion control to each row. Row identity copy surfaces the existing `DepSource` labels; direct/group attribution is preferred over inherited attribution when multiple sources exist.

Expansion mounts a `ProductSupportingInfrastructurePanel` for that Component only. The panel calls `useObservedTopology(component.id, { direction: "forward", includeGone, page, pageSize })`, reuses `mapObservedTopology`, and renders a compact forward-only table with the same factual row semantics as Component Topology. Shared provenance/row rendering may be extracted to avoid copying spec-093 semantics. No direction toggle appears.

The surface-level include-gone control invalidates/rekeys detail panels and summary together. Detail pagination resets whenever include-gone changes. All loading/error/empty/hidden states follow the contracts.

### Compatibility boundaries

No changes are made to:

- Product `COMPOSES`/`CONSUMES_FROM`/`DEPENDS_ON` write behavior;
- Product health derivation or attention ranking;
- Product Map relation lanes;
- Component Relationships or Component Topology reads;
- BOM/package roll-up behavior;
- importer manifests, contracts, emitted assets, reconciliation, or Source lifecycle;
- database schema.

### Documentation and durable decision updates

The same implementation change must:

- update `docs/using-the-catalog.md` with the Product Components-tab Supporting infrastructure journey;
- update `docs/ux.md` canonical Product detail behavior/state guidance;
- amend `researches/adrs/ADR-136-observed-component-topology.md` and its index entry for the Product UI follow-on;
- update `docs/openapi.yaml` and regenerate/check generated API documentation for the new endpoint;
- update `docs/roadmap.md` only in the ship commit after implementation and verification.

## Complexity Tracking

No constitution violations require justification.
