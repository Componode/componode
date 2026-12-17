# Research: OpenShift importer (inventory)

Decisions already ratified in ADR-138 are not re-argued here; this file records
the implementation-level choices and the code facts that forced ADR-138
Amendment 1. Ratified in: `researches/adrs/ADR-138-openshift-importer.md`.

## R1 — Connection model

- **Decision**: config-carried (`endpoint`, https only) + credentials `token`, `caCert`; no `targetRefKey`.
- **Rationale**: `resolveHubTargetProfile` (`packages/backend/src/services/docker-target-service.ts`) reads only `docker_targets` and validates against the Docker manifest; `import-run-service.ts:1234` calls it for every Hub run whose manifest declares `targetRefKey`. A generic managed-target registry is a separate surface (migration, API, UI, docs).
- **Alternatives**: Agent-only + `targetRefKey` (Hub unsupported); generalize `docker_targets` now (doubles scope, touches shipped Docker flow). Rejected by the user.
- **Safeguards** replacing the Agent allowlist: https only, no userinfo, redirects never followed, TLS verify always on, token sent only to the configured host.

## R2 — HTTP transport

- **Decision**: `node:https` request with `ca` option; `rejectUnauthorized` never set false.
- **Rationale**: global `fetch` has no per-request CA option without `undici` (new dependency). `node:https` does not follow redirects, which is the desired behavior.
- **Alternatives**: `fetch` + `undici` dispatcher (new dep); `@kubernetes/client-node` (rejected in ADR-138).
- Request bounds: 30 s timeout, `AbortSignal` honored, response size cap per page (8 MiB), run request budget 20 000.

## R3 — What "all" means for 403/404 (retirement semantics)

- **Fact**: a COMPLETED run retires every membership the Source did not report (ADR-035/036/119); the run contract has no partial-run signal.
- **Decision**: 404 on an API group → empty + `UNAVAILABLE`; 403 or incomplete list on an inventory kind → fail the run; `ClusterVersion`/`Infrastructure` → marker only.
- **Rationale**: skipping a forbidden kind would silently retire all existing Components of that kind.
- **Alternative**: add a core "incomplete" signal — rejected for this spec (core run-contract change).

## R4 — Project enumeration and scoping

- **Decision**: list `project.openshift.io/v1/projects`; on 404 fall back to `/api/v1/namespaces`. Per-Project lists for workloads, Routes, PVCs. Globs (`*`, `?`) on Project name; exclude wins; system Projects (`openshift-*`, `kube-*`, `default`) excluded unless `includeSystemProjects`.
- **Rationale**: per-Project lists let exclusion cut requests and allow namespace-scoped RBAC for the workload kinds; a small glob function avoids a dependency.
- **Risk**: the exact minimal RBAC for listing Projects must be validated on a real cluster (manual task; mock cannot prove it).

## R5 — Status mapping

Table in `data-model.md`. Rolling updates (0 < ready < desired with `Available=True`/progressing) stay `RUNNING`; `ERROR` only for `ready == 0 < desired`, `Available=False`, or `Progressing=False` (deadline exceeded). CronJob: `suspend` → `STOPPED` else `RUNNING`. DaemonSet desired = `desiredNumberScheduled`.

## R6 — Data minimization

Never collected: Secrets, ConfigMaps, env vars, container args/commands, volume source details, annotations (kubectl `last-applied-configuration` can embed secrets), user names (`openshift.io/requester`). Collected allowlist: labels (≤ 20 keys, value ≤ 256 chars), `openshift.io/display-name`, `openshift.io/description`, image refs/digests, replica counts, condition type/status/reason (≤ 10), strategy type.

## R7 — Source groups

Backend strategy registry is keyed by importer name (`STRATEGIES` in `source-group-service.ts`). Add `openshift` with one app kind `project` reading `details.project`. Cluster Component has no `project` key and stays in the source group only.

## R8 — Slugs and identity

`externalId = qualifyExternalId(canonical(clusterId|sourceKey|endpoint), "{project}:{kind}/{name}")`; cluster-scoped objects use `{kind}/{name}`. Slugs from `slugify`; collisions across clusters are resolved by core `generateUniqueSlug`.

## R9 — Credential test

Implement `testSecrets`: authenticated `GET /version` (or `/apis`), returns ok/failed with a non-secret error. Required so the credentials UI "Test" works for this importer.

## R10 — Out of scope (confirmed)

Services, Pods, Jobs, ConfigMaps, Secrets, ImageStreams, BuildConfigs, Builds, Operators; SBOM/edges, topology, Route TLS (follow-up specs).
