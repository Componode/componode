# Implementation Plan: Hub-Managed OpenShift Targets

**Branch**: `104-openshift-hub-targets` | **Date**: 2026-12-18 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/104-openshift-hub-targets/spec.md`

## Summary

Generalize the Hub-managed target registry (ADR-122, `docker_targets`) with a `kind` discriminator so administrators can register OpenShift targets — a non-secret profile `{ endpoint }` — and so an OpenShift importer configuration can select one with `scope.targetId` instead of carrying `scope.endpoint`. The Docker precedent is mirrored almost line for line: same table, same permissions, same error codes, same enable/disable/cancel/test/delete semantics, a parallel `/api/v1/openshift-targets` API, a kind-aware targets admin UI, and a target picker in the importer form. Docker routes, rows and behavior stay byte-identical. The target is **optional** for OpenShift (the manifest gains an optional-target flag), so address-carrying and Agent-bound configurations are untouched. Contract changes are ratified as ADR-122 Amendment 2 and ADR-138 Amendment 9.

## Technical Context

**Language/Version**: TypeScript (Node, ESM), React 18/Vite

**Primary Dependencies**: Fastify, Kysely, Zod, TanStack Query, shadcn/ui — no new dependencies

**Storage**: PostgreSQL — migration 041 adds `docker_targets.kind` (CHECK, default `DOCKER`); no new table

**Testing**: Vitest (core, backend unit/integration, importer-openshift, frontend), Playwright (`playwright/tests/`)

**Target Platform**: Docker Compose self-hosted Hub; Agent unchanged

**Project Type**: pnpm monorepo web service (backend + frontend + importer package + core)

**Performance Goals**: none beyond existing list contract (ADR-130); target probe bounded by the existing 15 s `GET /version` timeout

**Constraints**: GET routes side-effect-free (ADR-094); strict Zod at the boundary (ADR-095); no `sql.raw` (ADR-084); secrets never in profile/audit/logs (ADR-090/091/107); Docker contract unchanged

**Scale/Scope**: tens of targets; one importer, one table, ~12 files backend/frontend

## Constitution Check

| Principle | Assessment |
|---|---|
| I Single-org, self-hosted | PASS — registry is org-wide, no tenancy |
| II Importer-first | PASS — importer stays pull-only, never touches the DB; resolves route through `context.resolveTarget()`; depends only on core |
| III–V Taxonomy / environment / factual layer | PASS — no entity or edge change; Source identity (cluster ID) unchanged |
| VI Test-first | PASS — tasks order failing tests before implementation; Playwright coverage planned |
| VII Observability | PASS — audit entries per action (`openshift_target`), sanitized probe results |
| Security ADR-084–102 | PASS — admin-only permissions, no secrets in profile/audit, HTTPS-only/no-redirect/verified TLS retained |

No violations; Complexity Tracking not required. Post-design re-check: PASS (see research R1–R3 for the single reuse-vs-new-table decision).

## Project Structure

### Documentation (this feature)

```text
specs/104-openshift-hub-targets/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── openshift-targets-api.md
│   └── importer-config.md
└── tasks.md            # produced by /speckit-tasks
```

### Source Code (repository root)

```text
packages/core/src/
├── schemas/docker-target.ts          # shared kind constants; new openshift-target.ts schemas
├── schemas/openshift-target.ts       # create/update/test/list schemas, kind enum
├── importer-registry.ts              # ImporterManifest: targetRefOptional, targetKind
├── contracts/…                       # AuditEntityType 'openshift_target'
packages/importer-openshift/src/
├── config.ts                         # endpoint optional, targetId optional, exactly-one refine
├── target-profile.ts                 # NEW strict { endpoint } profile schema
├── manifest.ts                       # targetRefKey 'targetId', targetRefOptional, targetKind, targetProfileSchema, version 1.7.0
├── importer.ts                       # endpoint = config.endpoint ?? resolveTarget(targetId).endpoint; testSecrets accepts resolved profile
packages/backend/src/
├── db/migrations/041_hub_targets_kind.ts
├── db/types.ts                       # DockerTargetRow.kind
├── services/hub-target-service.ts    # kind-parameterised core extracted from docker-target-service.ts
├── services/docker-target-service.ts # thin Docker-kind wrapper (behavior unchanged)
├── services/openshift-target-service.ts
├── routes/openshift-targets.ts       # /api/v1/openshift-targets
├── services/import-run-service.ts    # optional target resolution by manifest.targetKind; disable cancel by kind
├── services/importer-config-service.ts # assertHubOpenshiftConfig, exclusive endpoint/targetId, agent-bound reject
├── services/credential-service.ts    # test path honors optional target
├── services/audit-query-service.ts   # entity type label
packages/frontend/src/
├── api/hooks/openshift-targets.ts
├── ux/app/targets/…                  # kind switch on existing docker-targets list/detail/new
├── ux/components/importers/importer-form.tsx  # OpenShift target picker + address alternative
docs/  openapi.yaml, api.md (generated), importers/openshift.md, credentials-and-access.md, roadmap.md
researches/adrs/ ADR-122 Amendment 2, ADR-138 Amendment 9, architecture-decisions.md
playwright/tests/ openshift-targets.spec.ts
```

**Structure Decision**: Extend in place — one table with a `kind` discriminator, one shared service core, per-kind route modules. Docker route file and Docker service exports keep their signatures so existing tests and clients are unaffected.

## Complexity Tracking

None.
