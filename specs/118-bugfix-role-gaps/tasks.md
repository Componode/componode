# Tasks: Remaining Role Gaps

Paths are repo-relative. Read spec.md and plan.md first.

## Phase 1: Failing regression tests

- [X] T001 Add `packages/backend/test/integration/role-redaction.test.ts` (model on `dashboard.test.ts`: testcontainers, `buildApp`, sessions per role via `test/helpers/api.ts`). Seed an import agent with a distinctive name, a credential with a distinctive label, an agent-bound importer config, a FAILED run (errorType `CREDENTIAL_REVOKED`, errorMessage and errorStack quoting both names, agentId, sourceId with an importer_sources row), an import_run_errors row quoting both, and a component with an AGENT monitoring setup and one URL check. For VIEWER and EDITOR assert every read in the spec table contains neither name and returns the expected reason/nulls; for ADMIN assert the full text and names are present. Include the PUT monitoring-setup revoked-agent error. Run it and confirm it FAILS for the expected reasons before any source change.
- [X] T002 Add `playwright/tests/journeys/role-gaps.spec.ts` (model on `ux-role-gating.spec.ts`): per role, importers list, detail, run page (trigger or seed a run via API as ADMIN; a github config with a fake token fails on its own), `/importers/new`, `/importers/:id/edit`, `/importers/new/docker`: `/api/v1/credentials` requested only by ADMIN; actions visible exactly per the spec table; non-admin run API response holds no credential label.

## Phase 2: Server (US1)

- [X] T003 Create `packages/backend/src/services/role-redaction.ts` per plan design 1-2, plus a unit test in `packages/backend/test/unit/`.
- [X] T004 Apply in `routes/importers.ts` (config list/detail agent, run list, run detail, run errors, run changes `errors`) and `routes/importer-sources.ts` (source runs).
- [X] T005 `services/dashboard-service.ts`: FAILED_RUN detail is `failureReason(errorType)` when `includeAdminItems` is false.
- [X] T006 `routes/url-checks.ts` + `services/monitoring-setup-service.ts`: null `agentName` for non-admins on setup GET/PUT, checks list, detail, metrics; omit the name from the revoked-agent error for non-admins.

## Phase 3: Client (US2, US3)

- [X] T007 `ux/app/importers/$id.tsx` and `$id.runs.$runId.tsx`: `useCredentials({ enabled: isAdmin })`; pass `null` credentials to `mapImporterConfig` for non-admins; no credential error/pending blocks non-admins.
- [X] T008 `routes.tsx`: ADMIN guard on `importers/new` and `importers/:id/edit`. Confirm the Docker setup route guard already prevents the credential request.
- [X] T009 `ux/app/importers/index.tsx` and `ux/components/importers/importer-card.tsx`: Add importer ADMIN; switch ADMIN (otherwise a "Paused" badge when disabled); Run now EDITOR. `ux/components/app/command-menu.tsx`: "Add importer" ADMIN only.
- [X] T010 `ux/components/importers/importer-detail.tsx`: Configure and Convert secrets ADMIN; Run now EDITOR; Credential row and "Rotate the credential" advice only when a label is known (other roles: ask an administrator); agent shown as "Import agent" with no link when `agentId` is set and `agent` is null (add `agentId` to the view type and mapper if absent).
- [X] T011 `ux/components/importers/run-detail.tsx`: Cancel run EDITOR; non-admins see "Import agent" without link or id when `agentName` is null. Check `source-detail.tsx` and URL check views render correctly with null names.
- [X] T012 Frontend unit tests for the gating where the package already tests these components/mappers.

- [X] T017 `routes/audit.ts`: entity history of `import_agent` and `credential` needs `agent:read` / `credential:read`; failing tests first in `role-redaction.test.ts`; document the 403 in `docs/openapi.yaml` and ADR-142 Amendment 1.

## Phase 5: Review

- [X] T018 Gate the ADMIN-only user list on importer detail and run pages (code-review: standards; its 403 raised an error toast).
- [X] T019 `docs/ux.md` route table; one shared `isAdmin`; drop "Edit via Configure" for roles without Configure (code-review: standards and spec).

- [X] T020 Importers page crashed when a listed importer's latest run had no `completedAt` (pre-existing on `main`, found by CI through `role-gaps.spec.ts`). Failing unit test first, then pass null to `RelativeTime`.

## Phase 4: Docs and release

- [X] T013 ADR-142: append `## Amendment 1 — run failure text and agent names on other reads`; update its line in `researches/architecture-decisions.md`.
- [X] T014 `docs/openapi.yaml` descriptions (ImporterConfig.agent, ImportRun.agentName/errorMessage, ImportRunError.errorMessage, monitoring/URL check agentName), then `pnpm --filter @componode/backend docs:api`.
- [X] T015 `docs/using-the-catalog.md`, `docs/credentials-and-access.md`, `docs/roadmap.md` (mark 118 shipped, keep Next), `.changeset/role-gaps.md` (`"componode": patch`).
- [X] T016 Run lint, typecheck, unit + integration tests, build, all `docs:*:check`, and `pnpm e2e` for the new spec and `ux-role-gating`.
