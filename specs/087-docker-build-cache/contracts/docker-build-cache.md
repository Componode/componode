# Contract: Docker Build Cache and e2e Image Handoff

**Feature**: `087-docker-build-cache`
**Date**: 2026-12-03

This contract is the externally visible repository-automation interface for
spec 087. It is not an application API and does not change `docs/openapi.yaml`.

## Required e2e context

Consumers: GitHub branch rulesets, release preparation, maintainers, agents.

- The end-to-end context remains exactly `e2e`.
- Docker build-cache wiring is internal implementation detail and does not add
  or replace required contexts.
- The `check`, dependency-review, and CodeQL gate contracts are unchanged.

## Monorepo Dockerfile layering contract

Files: `Dockerfile`, `Dockerfile.agent`

Ordering requirements:

1. Base image, system setup, package-manager setup, and `WORKDIR` may appear
   first as before.
2. Root `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, and every
   workspace package manifest are copied into workspace-relative locations.
3. `pnpm install --frozen-lockfile` runs.
4. Full source is copied.
5. `pnpm build` runs.
6. Existing runtime directives execute unchanged.

Runtime invariants:

- `Dockerfile` continues to run `node packages/backend/dist/server.js` as the
  unprivileged `componode` user and expose port `3000`.
- `Dockerfile.agent` continues to run `node packages/agent/dist/main.js` as the
  unprivileged `componode` user, prepare `/state`, expose the same volume/env
  defaults, and retain its healthcheck.
- No secrets, generated certificates, `.env` files, local `node_modules`, or
  local build output become new image inputs.

## Workload image naming contract

File: `playwright/compose.test.yml`

Each buildable service has an explicit local image in the `componode-pw/`
namespace:

| Target | Image |
| --- | --- |
| `app` | `componode-pw/app:local` |
| `agent` | `componode-pw/agent:local` |
| `mock-github` | `componode-pw/mock-github:local` |
| `mock-alibaba` | `componode-pw/mock-alibaba:local` |
| `mock-docker-engine` | `componode-pw/mock-docker-engine:local` |
| `mock-kubernetes` | `componode-pw/mock-kubernetes:local` |
| `mock-url-importers` | `componode-pw/mock-url-importers:local` |
| `mock-url-check-target` | `componode-pw/mock-url-check-target:local` |
| `mock-control` | `componode-pw/mock-control:local` |
| `runner` | `componode-pw/runner:local` |

These names are runner-local tags only. They are not publication names and do
not imply registry availability.

## Bake/cache contract

File: `.github/workflows/ci.yml`

The `e2e` job:

- uses `docker/setup-buildx-action@f87e5991a6d7451dcb8d9637bfbc97413f497069`
  (v4.4.1);
- uses `docker/bake-action@5be5f02ff8819ecd3092ea6b2e6261c31774f2b4`
  (v6.10.0);
- runs bake from `playwright/` with `files: compose.test.yml` and `load: true`;
- does not set `push: true` or any registry output;
- supplies non-secret placeholder `PWP_*` values only so compose interpolation
  can parse runtime-only required variables during bake;
- sets these two lines for every target listed above:

```text
<target>.cache-from=type=gha,scope=componode-pw-<target>
<target>.cache-to=type=gha,mode=max,scope=componode-pw-<target>,ignore-error=true
```

Cache rules:

- Import absence is a normal cold build.
- Export errors are non-blocking optimization failures; image construction and
  test execution still determine correctness.
- No test outcome, database state, seed data, private certificate, or runtime
  secret is represented by the cache.

## Prebuilt handoff contract

File: `playwright/scripts/run.ts`

- Default/local behavior remains `docker compose build --quiet` before stack
  startup.
- If and only if `PW_PREBUILT_IMAGES=1`, the runner verifies all local
  `componode-pw/` images reported by `docker compose config --images` with
  `docker image inspect` and then skips the duplicate Compose build.
- If any expected image is missing, the run fails before services start.
- The flag is set only by the hosted e2e workflow after the bake step.

## Timing evidence contract

The `e2e` job writes `ci-timing/e2e-image-build.json` and uploads it as
`ci-timing-e2e-image-build` using the existing schema-version-1 writer.

Required lane: `e2e-image-build`.

The artifact identifies workflow run, event, ref, SHA, job, lane, outcome,
start/end timestamps, and elapsed duration. Duration is evidence only; no
correctness logic may fail solely because a time budget is exceeded.

## Explicit non-contracts

The following are not part of this slice and must not be inferred:

- GHCR or other registry pre-publication of reusable workload images
- registry cache backends
- Playwright desktop sharding, smoke fan-out, browser-project changes, or retry
  policy changes
- narrow-viewport consolidation
- boot, reset, seed, enrollment, or teardown fixed-cost redesign
- test-result caching or impact-only test selection
- pnpm/Turbo cache unification with Docker layer cache
- wall-clock budget enforcement
- auto-merge, merge queues, umbrella branches, or a `develop` branch
