# Implementation Plan: Remaining Role Gaps

**Spec**: [spec.md](./spec.md) — TypeScript, Fastify + Kysely, React + TanStack Query. No schema change, no new dependency.

**Constitution check**: pass (test-first; no new entities; server-side authorization).

## Design

1. `packages/backend/src/services/role-redaction.ts` (new, small): `failureReason(errorType)`, `redactRun(run)` (errorMessage → reason only when non-null; errorStack → null; agentName → null when present) and `redactRunError(row)`. Routes pass `req.user?.role === "ADMIN"`; redaction is applied at the route boundary, services for runs unchanged. Dashboard uses `failureReason` under the existing `includeAdminItems` flag.
2. Mapping: `CREDENTIAL_*`, `SECRET_*` → "Credential problem"; `AGENT_*` → "Import Agent problem"; `TARGET_*` → "Target problem"; `VALIDATION_FAILED`, `CONTRACT_VIOLATION`, `ASSET_TOO_LARGE` → "Invalid data from the importer"; `CONFLICT` → "Record conflict"; `CONFIG_DELETED` → "Importer configuration removed"; `SKIPPED` → "Asset skipped"; anything else or null → "Import failed".
3. Agent omission: importer config list/detail → `agent: null`; monitoring setup and URL check reads → `agentName: null`. The revoked-agent error from monitoring-setup upsert drops the name for non-admins.
4. Frontend: gate `useCredentials` with `enabled: isAdmin`; route-guard `importers/new` and `importers/:id/edit` with ADMIN (as `new/docker` already is); gate actions with `canAccess`; show "Import agent" when `agentId` is set and the agent is omitted.
5. ADR: append Amendment 1 to ADR-142 (general failure reason, agent omission on all reads); update the index line. Ratified in: ADR-142 decision 5.

## Docs

`docs/openapi.yaml` (descriptions and nullability), regenerate `docs/api.md`; `docs/using-the-catalog.md`, `docs/credentials-and-access.md`, `docs/roadmap.md`; changeset for `"componode"` (patch).
