# Implementation Plan: Dashboard evidence, freshness, attention, bounded loading

**Branch**: `119-dashboard-attention-loading` | **Spec**: [spec.md](./spec.md)

## Summary

Derive Source freshness and an attention worklist on read, split the dashboard
into independently loaded panels with list-matching counts, move joins the
browser does today onto the server, and split page code by route.

## Technical Context

TypeScript; Fastify + Kysely; React 19, React Router 7, TanStack Query; Vite.
No new dependency, no migration. Tests: Vitest (core, backend, frontend),
Playwright.

## Constitution Check

Pass before and after design: no tenant layer, importers untouched, lifecycle
and instance status stay separate (freshness is a third, derived value), Kysely
parameterized queries, Zod strict inputs, test-first.

## Structure

- `packages/core`: constants (`ATTENTION_KINDS`, `SOURCE_FRESHNESS_STATES`,
  `RUN_ERROR_TYPES`), contracts and query schemas.
- `packages/backend/src/services`: `freshness-service.ts` (new, pure rule +
  queries), `attention-service.ts` (new), `dashboard-service.ts` (inventory,
  gaps), `role-redaction.ts`, importer config/source, product, agent services.
- `packages/frontend/src`: dashboard page and panels, `ux/app/attention.tsx`
  (new, `/attention`), importer list and card, source pages, sidebar badges,
  product detail, `routes.tsx`, `app.tsx`.
- Docs: `docs/openapi.yaml` (+ generated `api.md`), `using-the-catalog.md`,
  `ux.md`, `roadmap.md`; ADR-142 Amendment 2 and ADR-119 amendment with
  back-pointers; `.changeset/`.

## Design

[research.md](./research.md), [data-model.md](./data-model.md),
[contracts/api.md](./contracts/api.md).

## Complexity Tracking

None.
