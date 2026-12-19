# Implementation Plan: Hub Target Registry Generalisation

**Branch**: `107-hub-target-consolidation` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/107-hub-target-consolidation/spec.md`

**Ratified in**: [ADR-139](../../researches/adrs/ADR-139-hub-target-registry-generalisation.md)

## Summary

Make the Hub target registry kind-generic. Core gets a **kind registry**
(`HUB_TARGET_KIND_SPECS` + `registerHubTargetKind`); the backend gets one
generic service and one route factory used by a canonical `/hub-targets` API,
a `GET /hub-targets/kinds` metadata endpoint, and the two unchanged per-kind
alias route sets; migration 042 renames `docker_targets` → `hub_targets`; the
frontend gets generic `/targets` pages with a schema-driven profile form (Docker
override kept) and old per-kind paths redirect; the importer form reads the
typed-alternative field from a new manifest field `targetAlternativeKey`; one
generic save-time check replaces the two per-kind checks; both service facades
and the per-kind pages/hooks/forms are deleted. A test-only fixture kind proves
extensibility.

## Technical Context

**Language/Version**: TypeScript (Node 22), React 19 / Vite

**Primary Dependencies**: Zod (incl. `z.toJSONSchema`), Kysely, Fastify, TanStack Query (all existing; no new dependencies)

**Storage**: PostgreSQL; migration 042 `ALTER TABLE docker_targets RENAME TO hub_targets` + constraint/index renames (reversible)

**Testing**: Vitest (core, backend unit/integration, frontend), Playwright

**Target Platform**: Docker Compose Hub

**Project Type**: pnpm monorepo web service

**Constraints**: alias route behavior byte-identical (shapes differ per kind: Docker detail has no `usage`, OpenShift detail has `usage`, test input differs); permissions `importer:target:*` unchanged; audit entity types unchanged for existing kinds; `targetId` unique across kinds; no `sql.raw`

**Scale/Scope**: ~35 source files touched, ~12 deleted, 1 migration, 1 ADR (done)

## Constitution Check

| Principle | Result |
| --- | --- |
| I Single-org | No tenant concepts. Pass. |
| II Importer-first | Importers untouched except optional manifest field. Pass. |
| III–V | No taxonomy/environment/identity change. Pass. |
| VI Test-first | Tasks put failing tests before each change. Pass. |
| VII ADR fidelity | ADR-139 ratified before planning; back-pointers on ADR-122/104/077/138. Pass. |
| Security | RBAC and CSRF unchanged on every route; Zod strict bodies; no raw SQL; non-secret error messages. Pass. |

## Design

### Core (`packages/core`)
- `constants/hub-target-kind.ts`: `HubTargetKindSpec { kind, label, importerName, entityType, urlSlug, testRequiresConfig, capabilities: { probe: boolean } }`; built-in specs for DOCKER, OPENSHIFT; `getHubTargetKindSpecs()`, `getHubTargetKindSpec(kind)`, `isHubTargetKind(v)`, `registerHubTargetKind(spec)` (extension point; idempotent per kind; used by tests and by future kinds that add their entry in this file). `HUB_TARGET_KINDS` stays exported as the built-in tuple for the DB CHECK typing; `HubTargetKind` widens to `string`-branded via `(typeof HUB_TARGET_KINDS)[number] | (string & {})`.
- `schemas/hub-target.ts`: generic `createHubTargetSchema` (`kind` + existing create body, strict), `updateHubTargetSchema`, `testHubTargetSchema` (`configId` optional; the service enforces `testRequiresConfig`), `probeHubTargetSchema` (adds `kind`), list query already exists; kind validated with `isHubTargetKind` refine. Per-kind schemas stay for the alias routes.
- `importer-registry.ts`: `ImporterManifest.targetAlternativeKey?: string`; `targetKind` widens to `string`.
- `importer-target-ref.ts`: helpers read the spec registry (label from registry).

### Backend (`packages/backend`)
- Migration `042_hub_targets_rename.ts`: rename table, unique/check constraints (`docker_targets_target_id_len`, `docker_targets_target_id_unique`, `docker_targets_kind_check`), indexes (`docker_targets_enabled_idx`, `docker_targets_kind_idx`), reversible. `db/types.ts`: `DockerTargetRow`/`DB.docker_targets` → `HubTargetRow`/`DB.hub_targets`.
- `services/hub-target-service.ts`: `KINDS` removed in favor of the core registry; all queries on `hub_targets`; new `assertHubTargetConfig(importerName, scope, credentialIds, executor)` (generic check: kind from manifest `targetKind`, required keys = manifest required `secrets` ∪ profile `*Key` refs); new `probeTarget(kind, input)` (generic probe, capability-gated); `listKinds()` for the metadata endpoint (profile JSON Schema via `z.toJSONSchema`).
- Delete `docker-target-service.ts`, `openshift-target-service.ts`; callers (`import-run-service`, `credential-service`, `importer-config-service`) import from `hub-target-service`.
- `routes/hub-targets.ts`: list (existing), `GET /hub-targets/kinds`, `POST /hub-targets`, `GET|PATCH|DELETE /hub-targets/:id`, `POST /:id/enable|disable|test`, `POST /hub-targets/probe`. Static `/hub-targets/kinds` and `/probe` registered before `/:id`.
- `routes/docker-targets.ts` and `routes/openshift-targets.ts`: rewritten as thin alias registrations over a shared `registerKindAliasRoutes(app, kind, opts)` factory that preserves each kind's schemas, response shapes and permissions.
- `audit-query-service.ts`: name lookup from `hub_targets`; entity-type → table mapping derives from the registry.
- Importer routes expose `targetAlternativeKey` (plain string; nothing to strip).
- OpenAPI: add `/hub-targets` operations + `/hub-targets/kinds`; mark per-kind sets "permanent aliases"; `docs:api` regenerate; contract test must pass.

### Frontend (`packages/frontend`)
- `api/hooks/hub-targets.ts`: kind-generic list/get/create/update/enable/disable/delete/test/probe hooks over `/hub-targets`, plus `useHubTargetKinds()`. Delete `hooks/docker-targets.ts`, `hooks/openshift-targets.ts` (consumers migrate).
- Pages: `ux/app/targets/{index,new,$id}.tsx` generic (kind chooser on `new`, kind filter on list, detail shows usage). Delete `ux/app/docker-targets/*`, `ux/app/openshift-targets/*`; `routes.tsx` redirects `docker-targets*`/`openshift-targets*` → `/targets*`.
- `components/admin/hub-target-form.tsx`: schema-driven from the kind's profile JSON Schema (reusing the importer form's schema field renderer where possible); `target-form-overrides.ts` registry maps a kind to an override component; Docker's transport form becomes the Docker override. Delete `openshift-target-form.tsx` and `target-kind-switch.tsx` if superseded.
- `importer-form.tsx`: replace `TARGET_ALTERNATIVE_KEY` and `targetKind === "OPENSHIFT"` with `manifest.targetAlternativeKey` and registry labels.
- Types: `HubTarget`, `HubTargetKindInfo`; manifest `targetAlternativeKey`.

### Docs & tests
- `docs/importer-development.md` "Adding a target kind"; `docs/importers/docker.md`, `docs/importers/openshift.md`, `docs/credentials-and-access.md`, `docs/architecture.md`, `docs/api.md` (regen), schema docs (regen), sidebar (no new page), `docs/roadmap.md`, changeset.
- Fixture kind (`TEST_FIXTURE`): registered via `registerHubTargetKind` in backend integration + frontend unit tests; its migration step is a test helper that widens the CHECK on the test DB (the production analogue of a real kind's migration).
- Playwright: generic API + pages + redirects + alias behavior.

## Project Structure

```text
specs/107-hub-target-consolidation/{spec,plan,research,data-model,quickstart,tasks}.md, contracts/
packages/core/src/constants/hub-target-kind.ts, schemas/hub-target.ts, importer-registry.ts, importer-target-ref.ts, index.ts
packages/backend/src/db/migrations/042_hub_targets_rename.ts, db/types.ts
packages/backend/src/services/{hub-target-service,audit-query-service,import-run-service,credential-service,importer-config-service}.ts  (+2 facades deleted)
packages/backend/src/routes/{hub-targets,docker-targets,openshift-targets}.ts, app.ts
packages/frontend/src/api/hooks/hub-targets.ts, ux/app/targets/*, ux/components/admin/hub-target-form.tsx, importer-form.tsx, routes.tsx
playwright/tests/, playwright/data/table-coverage.ts
docs/**, researches/adrs/ADR-139 (done)
```

**Structure Decision**: existing monorepo packages; no new package.

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected |
| --- | --- | --- |
| Runtime `registerHubTargetKind` | Test-only fixture kind and future kinds must extend the registry without editing services | A static enum would force service edits per kind (the problem being solved) |
