# Implementation Plan: UX Role Gating and Catalog Read Defects

**Branch**: `bugfix/116-ux-role-gating` | **Date**: 2027-01-02 | **Spec**: [spec.md](spec.md)

## Summary

Five independent minimal fixes, each test-first. No schema migration, no new
dependency, no new error code.

## Technical Context

TypeScript; Fastify + Kysely backend, React + TanStack Query frontend, Zod in
`packages/core`. Tests: Vitest (core, backend unit/integration with
Testcontainers, frontend jsdom) and Playwright.

## Constitution Check

Test-first (VI), lifecycle vs. status separation (IV) and ADR-094/095/104 hold.
Pass; no violations.

## Design

| # | Change | Files |
| --- | --- | --- |
| 1 | `useCredentials({enabled})`; importer list passes ADMIN; pending/error checks only count the query when ADMIN; card omits the credential line when the label is `null` | `api/hooks/credentials.ts`, `ux/app/importers/index.tsx`, `api/mappers/operations.ts`, `ux/lib/view-types.ts`, `importer-card.tsx` |
| 2 | `useActivityFeed(query, {enabled})`; dashboard renders the card for ADMIN only; `RecentActivity` gets an error state with retry | `api/hooks/audit.ts`, `ux/app/index.tsx`, `recent-activity.tsx` |
| 3 | `getDashboardSummary(role)`; non-ADMIN skips the credential and offline-agent queries, so items and `importerIssues` exclude them before the cut | `routes/dashboard.ts`, `dashboard-service.ts` |
| 4 | `productId` (uuid, optional) on `listSuggestionsQuerySchema`, refused with `kind=dependency`; applied in `filtered()`; product page sweeps all pages of its own product | `core/src/schemas/suggestions.ts`, `edge-suggestion-service.ts`, `api/hooks/suggestions.ts`, `ux/app/products/$slug.tsx`, `docs/openapi.yaml` |
| 5 | select `environmentOverride`; group by `environmentOverride ?? environment` | `product-health-service.ts` |

See [research.md](research.md). No `data-model.md` (no entity change); the API
contract change lives in `docs/openapi.yaml`.

## Validation

Unit/integration per package, then `pnpm e2e` in `playwright/`, then the
documentation checks.
