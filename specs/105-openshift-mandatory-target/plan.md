# Implementation Plan: OpenShift Mandatory Hub-Managed Target

**Branch**: `105-openshift-mandatory-target` | **Date**: 2026-12-18 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/105-openshift-mandatory-target/spec.md`

## Summary

Add one workspace setting, `requireOpenshiftTarget` (default off), stored with the other typed workspace settings. When on, saving a Hub-run (`agentId` null) OpenShift importer configuration whose *connection changes* must select a registered target (`scope.targetId`); a typed `scope.endpoint` is refused with a new controlled error `TARGET_REQUIRED` (400). Enforcement is on save only (create and update, UI and API alike); runs of existing address-carrying configurations are never blocked, they are flagged as non-compliant. A small admin-only policy read (`GET /settings/importer-policy`) returns the flag plus the computed non-compliant count for the importer form, importer list flag and the settings screen. Toggling is audited with the previous value and the count. Contract changes are ratified as ADR-138 Amendment 10 (amends Amendment 9 item 1), with back-pointers on ADR-071 (new error code).

## Technical Context

**Language/Version**: TypeScript (Node, ESM), React 18/Vite

**Primary Dependencies**: Fastify, Kysely, Zod, TanStack Query, shadcn/ui — no new dependencies

**Storage**: PostgreSQL `app_settings` key/value row (`requireOpenshiftTarget`); **no migration** — the table already stores arbitrary typed keys and the default lives in code

**Testing**: Vitest (core schema, backend integration, frontend), Playwright (`playwright/tests/`)

**Project Type**: pnpm monorepo web service (core + backend + frontend)

**Constraints**: GET routes side-effect-free (ADR-094); strict Zod (ADR-095); no `sql.raw` (ADR-084); error shape `{code,message}` with codes from core (ADR-071); `docs/openapi.yaml` updated with any endpoint (ADR-104); importers untouched (the check is Hub-side)

**Scale/Scope**: one boolean, one read endpoint, one validation function, ~10 files

## Constitution Check

| Principle | Assessment |
|---|---|
| I Single-org | PASS — org-wide setting, no tenancy |
| II Importer-first | PASS — no importer change; policy is a Hub save-time rule |
| III–V | PASS — no entity/edge change; Source identity untouched (spec 104) |
| VI Test-first | PASS — failing tests precede implementation; Playwright planned |
| VII Observability | PASS — setting change audited with actor, old/new value and count |
| Security ADR-084–102 | PASS — admin-only write and read; non-secret value; no new secret surface |

No violations. Post-design re-check: PASS.

## Project Structure

### Documentation (this feature)

```text
specs/105-openshift-mandatory-target/
├── plan.md  research.md  data-model.md  quickstart.md
├── contracts/ settings-and-policy-api.md, importer-config-enforcement.md
└── tasks.md            # produced by /speckit-tasks
```

### Source Code (repository root)

```text
packages/core/src/
├── schemas/settings.ts               # updateSettingsSchema: requireOpenshiftTarget
├── contracts/app-settings.ts         # AppSettings.requireOpenshiftTarget
├── constants/error-codes.ts          # TARGET_REQUIRED
packages/backend/src/
├── services/settings-service.ts      # default, audit prev/new + non-compliant count, getRequireOpenshiftTarget(executor)
├── services/openshift-target-service.ts  # countNonCompliantOpenshiftConfigs, assertOpenshiftTargetPolicy
├── services/importer-config-service.ts   # call policy on create/update (connection-change detection)
├── routes/settings.ts                # GET /settings/importer-policy
packages/frontend/src/
├── api/hooks/settings.ts             # useImporterPolicy
├── ux/app/settings/workspace.tsx     # "Importers" section: switch + non-compliant count
├── ux/components/importers/importer-form.tsx  # hide typed address when policy on
├── ux/app/importers/new.tsx, $id.edit.tsx     # pass policy to the form
├── ux/app/importers/ (list/detail)   # "typed address — not allowed" flag
docs/ openapi.yaml, api.md (generated), importers/openshift.md, credentials-and-access.md, roadmap.md
researches/adrs/ ADR-138 Amendment 10, ADR-071 back-pointer, architecture-decisions.md
playwright/tests/importers/openshift-mandatory-target.spec.ts
```

**Structure Decision**: Extend in place. The policy check lives next to `assertHubOpenshiftConfig` and runs inside the same save transaction, reading the setting row from the transaction (not the process cache) so concurrent toggles are evaluated against committed state.

## Complexity Tracking

None.
