# Implementation Plan: TLS certificate tracking in Web/API importers

**Branch**: `096-tls-certificate-tracking` | **Date**: 2026-12-17 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/096-tls-certificate-tracking/spec.md`. Design ratified in [ADR-137](../../researches/adrs/ADR-137-tls-certificate-tracking.md).

## Summary

`web-url` and `api-url` gain a per-instance `trackTlsCertificate` flag (default on for `https://`). For each tracked instance the importer reports the leaf certificate through a new core helper; it yields one extra `CERTIFICATE` asset per instance (identity = `instanceKey`) and the profile asset declares a `DEPENDS_ON` edge to it (ADR-133). Core's `processAsset` special-cases `tls:certificate` assets: it compares fingerprints, skips the write when equal, otherwise merges details, stamps `changedAt`/`previous`, and writes a classified `entity_changes` row. The dashboard derives a `CERTIFICATE_CHANGED` attention item while `changedAt > acknowledgedAt`; a new `POST /components/{id}/certificate/acknowledge` clears it. No new table, no new dependency.

## Technical Context

**Language/Version**: TypeScript (Node, pnpm workspaces + Turborepo)

**Primary Dependencies**: Fastify, Kysely, Zod, React/Vite/TanStack Query — all existing. Node built-ins `node:tls` and `node:crypto` (`X509Certificate`) — no new packages.

**Storage**: PostgreSQL. Certificate state in `components.details` (JSONB); history in `entity_changes`. **No migration.**

**Testing**: Vitest (core, backend, frontend, importers), Playwright (`playwright/tests/`)

**Target Platform**: Hub (backend) and Import Agent (`packages/agent`) both execute importers — helper must run identically in both.

**Project Type**: pnpm monorepo web service

**Performance Goals**: one TLS handshake per tracked instance per run, bounded by the existing 15 s discovery timeout; no per-run extra write when unchanged.

**Constraints**: importers pull-only, depend only on `core` (ADR-065); no `sql.raw` (ADR-084); SSRF guard on the handshake; GET routes side-effect-free (ADR-094); certificate fields are not secrets.

**Scale/Scope**: up to one certificate Component per configured instance (tens to low hundreds per collection).

## Constitution Check

| Principle | Result |
|---|---|
| I Single-org, self-hosted | Pass — no tenancy |
| II Importer-first | Pass — discovered via importers; pull-only; core owns upsert/reconcile |
| III Taxonomy | Pass — existing `CERTIFICATE` category |
| IV Environment-as-instance | Pass — Certificate Component identity is the endpoint instance; certificate has no `ComponentInstance` rows |
| V Factual vs meaning | Pass — certificate facts are factual; the `DEPENDS_ON` is importer-declared with provenance and human veto (ADR-133) |
| VI Test-first | Pass — tasks order tests before code |
| VII Observability | Pass — change recorded in `entity_changes`; run metrics unchanged |
| Scope guardrails | Pass — no notification delivery, no security scanning (no vulnerability assessment of the certificate) |

Post-design re-check: pass; one ADR-133 refinement (default-on edge gate) is ratified in ADR-137 (see research R4).

## Project Structure

### Documentation (this feature)

```text
specs/096-tls-certificate-tracking/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── certificate-asset.md      # importer → core contract
│   └── api.md                    # attention kind + acknowledge endpoint
└── tasks.md                      # /speckit-tasks
```

### Source Code (repository root)

```text
packages/core/src/
├── monitoring/tls-certificate.ts          # NEW fetch + parse + classify helper
├── schemas/importer-config.ts             # trackTlsCertificate on managedInstanceDefinitionSchema
├── constants/                             # CERTIFICATE_CHANGE_CLASSIFICATIONS, resourceType const
└── importer-registry.ts                   # ImporterManifest.declaredEdgesDefault
packages/importer-web-url/src/importer.ts   # yield CERTIFICATE assets + relationships
packages/importer-api-url/src/importer.ts   # same
packages/backend/src/
├── services/import-run-service.ts          # processAsset certificate merge/compare; edge gate default
├── services/certificate-service.ts         # NEW acknowledge + helpers
├── services/dashboard-service.ts           # CERTIFICATE_CHANGED attention kind
└── routes/components.ts                    # POST /components/:id/certificate/acknowledge
packages/frontend/src/
├── api/types.ts, api/mappers/dashboard.ts  # kind + tone
├── ux/components/dashboard/attention-list.tsx (copy only if needed)
├── ux/... component detail                 # Certificate panel + Acknowledge
└── importer form (web/api profile builder) # trackTlsCertificate checkbox
playwright/tests/importers/                 # rotate-cert journey
docs/ (openapi.yaml, importers/web-url.md, importers/api-url.md, using-the-catalog.md, url-checks.md, roadmap.md)
.changeset/                                 # minor changeset; manifests NOT bumped
```

**Structure Decision**: extend existing packages in place; the only new files are the core TLS helper, a small backend certificate service, and spec artifacts.

## Complexity Tracking

| Item | Why needed | Simpler alternative rejected |
|---|---|---|
| Manifest `declaredEdgesDefault` (ADR-133 refinement) | Gate reads raw stored `scope[key] === true`; legacy web/api scopes lack the key and the schema is `.strict()` | Requiring users to set a new scope key defeats "default on, no migration" |
