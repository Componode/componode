# Quickstart Validation: Product Supporting Infrastructure UI

## Prerequisites

- Repository dependencies installed with `pnpm install`.
- Docker available for Testcontainers-backed backend integration tests.
- Playwright workload dependencies available when running browser coverage.

## Focused validation commands

```bash
pnpm --filter @componode/core typecheck
pnpm --filter @componode/backend test -- product-supporting-infrastructure.test.ts observed-topology.test.ts
pnpm --filter @componode/backend typecheck
pnpm --filter @componode/frontend test -- product-supporting-infrastructure.test.tsx ux-mappers.test.ts component-topology.test.tsx
pnpm --filter @componode/frontend typecheck
pnpm --filter @componode/backend docs:api:check
pnpm --filter @componode/backend docs:sidebar:check
pnpm --filter @componode/backend docs:oracle:check
```

## Playwright validation

```bash
cd playwright
pnpm e2e -- --grep "product supporting infrastructure|component topology"
```

## Scenarios that must prove true

1. **Expansion content** — a Product Component with visible placement, attachment, and mount claims expands in the Product Components tab and shows factual relation wording, target links, exact destinations, instance attribution, freshness, and provenance.
2. **Product scope attribution** — direct, group-mediated, and composed-child-inherited Components appear once with correct attribution; a consumed platform's internals are not cloned into the consumer surface.
3. **Distinct-target counts** — collapsed affordances count distinct visible target Components rather than claims, destinations, instances, or provenance rows.
4. **Scope summary** — the summary accurately distinguishes Components with visible support from Components with no visible reported support and discloses hidden claims count-only.
5. **Hidden state** — disabling topology on a bound config hides rows but preserves factual hidden-count disclosure without exposing hidden evidence.
6. **Empty state** — a reachable Component with no visible rows says no visible supporting infrastructure was reported and never claims external reality.
7. **Gone state** — gone subject instances are absent by default, appear only after the surface-level explicit inclusion control, and remain clearly labeled `GONE`.
8. **Bounded fan-out** — a Component with more claims than one page exposes accurate totals and standard continuation without unbounded fetching or silent truncation.
9. **Compatibility** — Overview, Map, Packages, Dependencies, Activity, Product health, dependency authoring, and Component Topology behavior remain unchanged.
10. **Documentation and contract** — catalog/UX docs and ADR-136 explain the surface, and generated API docs match the summary endpoint contract.
