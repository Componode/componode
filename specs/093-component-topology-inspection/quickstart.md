# Quickstart Validation: Component Topology Inspection

## Prerequisites

- Repository dependencies installed with `pnpm install`.
- Docker available for Testcontainers-backed backend integration tests.
- Playwright workload dependencies available when running browser coverage.

## Focused validation commands

```bash
pnpm --filter @componode/core typecheck
pnpm --filter @componode/backend test -- observed-topology.test.ts
pnpm --filter @componode/backend typecheck
pnpm --filter @componode/frontend test -- component-topology.test.tsx ux-mappers.test.ts component-observation.test.tsx
pnpm --filter @componode/frontend typecheck
pnpm --filter @componode/backend docs:api:check
pnpm --filter @componode/backend docs:sidebar:check
pnpm --filter @componode/backend docs:oracle:check
```

## Playwright validation

```bash
cd playwright
pnpm e2e -- --grep "component topology|docker observed topology"
```

## Scenarios that must prove true

1. **Forward inspection** — a workload Component with visible placement, attachment, and mount claims shows factual relation wording, instance attribution, target links, exact destinations, freshness, and provenance on `?tab=topology`.
2. **Corroboration** — exact corroborating claims remain one logical row while every independent provenance entry is expandable and readable.
3. **Reverse inspection** — an infrastructure Component's **Observed workloads** direction shows subject instances plus owning-Component identity/links using the additive `subjectComponent` response field.
4. **Pagination** — high-fan-out reverse results expose accurate totals and standard page controls without unbounded fetching or silent truncation.
5. **Hidden state** — disabling topology on the bound config hides rows but discloses the hidden count without exposing hidden evidence.
6. **Empty state** — a Component with no visible rows says no visible observed topology was reported for the active direction and never claims external reality.
7. **Gone state** — gone subjects are absent by default, appear only after explicit inclusion, and remain clearly labeled `GONE`.
8. **Deep link and compatibility** — `?tab=topology` opens directly; Overview, Relationships, Packages, Product detail, curated relationships, BOM behavior, and Product health remain unchanged.
9. **Documentation** — catalog/UX docs and ADR-136 explain the surface and generated API docs match the enriched response contract.
