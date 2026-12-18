# Research: Hub-Managed OpenShift Targets

Ratified in: ADR-122 (Docker Hub targets), ADR-138 Amendment 1 (config-carried connection), ADR-056 A1/ADR-116 A5 (`targetRefKey`).

## R1 — One table with `kind` vs a second table
- **Decision**: Add `kind` (`DOCKER` | `OPENSHIFT`, default `DOCKER`, CHECK-constrained from a core constant) to `docker_targets`. `targetId` stays globally unique.
- **Rationale**: Identical columns/lifecycle; one list, one permission set, one disable/cancel path; no data copy. Migration is additive and backward compatible (existing rows become `DOCKER`).
- **Alternatives**: `openshift_targets` table (duplicates service, audit and uniqueness logic; two namespaces for the same `scope.targetId` key); renaming the table to `hub_targets` (large blast radius across types, tests, ADR text for no behavior gain — recorded as a possible later cleanup; the name is historical).

## R2 — Per-kind API vs generic `/targets`
- **Decision**: Keep `/api/v1/docker-targets` untouched (filters `kind = DOCKER`, other kinds are 404) and add `/api/v1/openshift-targets` with the same verbs minus `probe`. The UI shows a kind switch calling the matching endpoint.
- **Rationale**: FR-006 requires the Docker API unchanged; per-kind routes keep validation (`targetProfileSchema` per manifest) and OpenAPI contract tests simple; generic cross-kind list adds no user value.
- **Alternatives**: single `/targets` with `kind` param (breaks Docker clients' shape guarantees, bigger OpenAPI churn).

## R3 — Optional target on the manifest
- **Decision**: `ImporterManifest` gains `targetKind` (default `DOCKER` when `targetRefKey` is set) and `targetRefOptional` (default false). OpenShift declares `targetRefKey: "targetId"`, `targetKind: "OPENSHIFT"`, `targetRefOptional: true`, `targetProfileSchema`. Hub dispatch, credential-test, form and save validation resolve the target only when the key is present; when absent they skip. Agent executor/handshake ignore an absent optional key.
- **Rationale**: Reuses the existing `resolveTarget` preflight path (ADR-056 A1) instead of a bespoke path; existing address-carrying configs stay valid.
- **Alternatives**: no manifest flag, special-case `importerName === "openshift"` in the backend (the Docker code does this and it is the debt we should not repeat for a second kind).

## R4 — Profile contents and secrets
- **Decision**: OpenShift profile is strictly `{ endpoint }` (https, no userinfo/query/fragment — same predicate as the config today, moved to a shared helper). Token and CA certificate stay credentials on the config (`token` required; `caCert` optional) and are covered at save-time with the existing `CREDENTIAL_MISSING_KEY` check.
- **Rationale**: Spec FR-003; keeps profile free of `*Key` indirection (YAGNI — Docker needs it for client certs/SSH keys; OpenShift's two secrets are fixed names). Per-cluster credentials come from linking different credentials to the config.
- **Alternatives**: `tokenKey`/`caCertKey` profile fields (extra indirection with no second use).

## R5 — One connection source per config
- **Decision**: `endpoint` becomes optional, `targetId` is added; a Zod refine requires exactly one. `testSecrets(secrets, config, resolvedProfile)` takes the endpoint from `config.endpoint ?? resolvedProfile.endpoint`. Source identity is unchanged (cluster ID, then `sourceKey`, then canonical resolved endpoint), so address↔target moves keep the Source.
- **Alternatives**: copy the target endpoint into `scope.endpoint` on save (stale on re-route, defeats the allowlist).

## R6 — Disable and run cancellation
- **Decision**: Generalize `setEnabled` cancellation to select active Hub runs by `importerName` for the target's kind (`docker`/`openshift`) and `scope->>'targetId'`; reason `TARGET_DISABLED` (existing). Dispatch-time check generalizes the Docker-only `importerName === "docker"` gate to "manifest declares a target and `scope[targetRefKey]` present".
- **Alternatives**: kind-specific copies of the cancel query.

## R7 — Probe
- **Decision**: Persisted `POST /openshift-targets/:id/test` runs the importer's existing `GET /version` `testSecrets` with the config's STORED credentials (config required, as for Docker credential-bearing targets). No stateless `/probe` endpoint now (the guided wizard is Docker-only; recorded as follow-up, not scope).
- **Alternatives**: add `/probe` (extra surface, no consumer).

## R8 — Audit and permissions
- **Decision**: New audit entity type `openshift_target` with the six existing actions; snapshot = `{ targetId, label, kind, profile }` (profile is non-secret). Permissions `importer:target:*` reused unchanged (ADMIN), so no ADR-054 matrix change.

## R9 — Test helpers and Agent preflight (T001)
- Backend integration tests extend `packages/backend/test/helpers/{testcontainers,api}.ts` (`startTestDb`, `loginAs`, `csrfCookie`, `csrfHeader`) as `docker-targets.test.ts` does.
- Agent: `executor.ts`, `client.ts` (credential test) and backend `remote-run-service.ts` all treat a manifest `targetRefKey` as *required*. For an OPTIONAL key (`targetRefOptional`) they must behave as if no key were declared — an Agent never uses the Hub registry (FR-013).
- Deviation from plan structure: `resolveHubTargetProfile` stays exported from `docker-target-service.ts` (with an extra `kind` argument defaulting to `DOCKER`) because `auto-component-groups.test.ts` mocks that module path; the shared mechanics live in the new `hub-target-service.ts`.

## R10 — Call sites (T002)
`docker_target` audit type: `audit-query-service.ts:59`, `frontend/src/ux/lib/entity-type-labels.ts` (entity types are free strings; no core enum). `targetRefKey` consumers: `import-run-service.ts` (run + dispatch gate), `credential-service.ts` (credential test), `remote-run-service.ts`, `agent/src/executor.ts`, `agent/src/client.ts`, frontend `importer-form.tsx`.

## R11 — Code-review round 1 dispositions
- FR-006 "narrow by kind": per-kind endpoints keep managing targets; a read-only `GET /hub-targets?kind=` combined list and an Administration → Targets page (kind filter, kind sort, links to the per-kind detail pages) were added after review.
- Fixed after review: the test result now carries a plain-language `message` when a Hub configuration is needed (`TARGET_RESOLUTION_FAILED`/`CREDENTIAL_MISSING_KEY` keep their codes); SC-007 race closed — config saves share-lock the target row, delete locks it and counts references inside the same transaction (regression test added); optional-reference guards consolidated into core helpers (`manifestTargetKind`, `isOptionalTargetRefAbsent`, `agentTargetRefKey`, `HUB_TARGET_KIND_LABEL`); `KindSpec.testRequiresConfig` replaces the inline kind branch; neutral `hubTargetIdSchema` (the Docker name remains as an alias).
- Accepted: route/schema/page near-copies per kind and the `resolveHubTargetProfile` argument order in the Docker facade (kept so existing module mocks keep working) — consolidating them is a follow-up spec, inventoried in `researches/hub-target-consolidation_research.md` and listed on the roadmap (to be grilled after the OpenShift specs).
