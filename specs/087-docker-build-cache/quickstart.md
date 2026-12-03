# Quickstart Validation: CI Speed Docker Build Cache

**Feature**: `087-docker-build-cache`
**Date**: 2026-12-03

This guide validates the infrastructure feature end to end. It is written for a
maintainer or agent reviewing the implementation before merge.

## Prerequisites

- Repository checkout at the feature branch.
- Node.js version from `.nvmrc` and pnpm 9.15.2.
- Dependencies installed with `pnpm install --frozen-lockfile` for validator
  execution.
- Docker Engine with Buildx/Compose available for controlled image checks.
- No reliance on production services or real provider credentials.

## 1. Prove the oracle is test-first

Before implementation, run:

```bash
node scripts/ci/validate-docker-cache-config.mjs
```

Expected before Docker/workflow changes: failure describing the current
copy-all-source-first Dockerfiles and missing bake/cache wiring.

Expected after implementation: success with all checks passing.

## 2. Validate static structure

Run both CI-speed validators from the repository root:

```bash
node scripts/ci/validate-ci-speed-config.mjs
node scripts/ci/validate-docker-cache-config.mjs
```

Expected outcome:

- slice-1 check fan-out validation remains green;
- slice-2 validation reports manifest-first ordering, complete package-manifest
  coverage, explicit workload image tags, SHA-pinned buildx/bake actions,
  target-specific `type=gha` cache lines, verified prebuilt handoff, and
  `e2e-image-build` timing wiring.

## 3. Validate Dockerfile cache locality locally

When Docker is available, perform a controlled build pair. Exact commands may
use locally chosen tags; do not push them.

```bash
docker build -f Dockerfile -t componode-cache-check-app:local .
docker build -f Dockerfile.agent -t componode-cache-check-agent:local .
```

Then make a disposable source-only change (or use a second checkout/copy of the
same commit with one harmless source-file timestamp/content change) and build
again.

Expected outcome:

- the manifest copy and `pnpm install --frozen-lockfile` steps are cache hits
  for source-only rebuilds;
- the full-source copy and `pnpm build` steps reflect the changed source;
- both images still build successfully.

Negative control: change a dependency manifest or `pnpm-lock.yaml` in a
disposable test context. Dependency installation must not reuse the stale
pre-change layer.

## 4. Validate bake target discovery

With placeholder runtime-only values, inspect the bake interpretation:

```bash
cd playwright
env \
  PWP_POSTGRES_PASSWORD=placeholder \
  PWP_COOKIE_SECRET=placeholder \
  PWP_SECRETS_KEY=placeholder \
  PWP_ADMIN_USERNAME=placeholder \
  PWP_ADMIN_PASSWORD=placeholder \
  PWP_URLCHECK_BASIC_USER=placeholder \
  PWP_URLCHECK_BASIC_PASSWORD=placeholder \
  PWP_URLCHECK_BEARER_TOKEN=placeholder \
  PWP_URLCHECK_HEADER_VALUE=placeholder \
  docker buildx bake -f compose.test.yml --print
```

Expected outcome:

- exactly the ten buildable targets from
  `contracts/docker-build-cache.md` are present;
- each target has the expected `componode-pw/...:local` tag;
- external-image services are not build targets.

On Windows Git Bash, use the shell's normal multi-line `env` syntax or set the
variables before running the command.

## 5. Validate the prebuilt-image handoff

Compile the orchestrator and inspect the handoff path without booting the
workload:

```bash
cd playwright
pnpm typecheck
grep -n "PW_PREBUILT_IMAGES\|composeBuild(composeEnv)" scripts/run.ts
```

The default path must still call `composeBuild(composeEnv)` when
`PW_PREBUILT_IMAGES` is absent. When the variable is `1`, every
`componode-pw/` image reported by `docker compose config --images` must be
verified with `docker image inspect` before the duplicate build is skipped.

Negative handoff check, if the prebuilt images are intentionally absent:

```bash
cd playwright
PW_PREBUILT_IMAGES=1 pnpm e2e:debug
```

The orchestrator must fail before stack startup with a missing-prebuilt-image
error. Tear down any retained debug stack with `pnpm e2e:down`.

## 6. Validate pull-request CI evidence

On the implementation PR:

1. Open the `e2e` job.
2. Confirm the setup-buildx and bake steps ran before the Playwright suite.
3. Inspect bake output for cache import/export lines and `CACHED` layer reuse
   when a warm cache is available.
4. Confirm the suite still runs fully; cached images are not cached results.
5. Open the job summary and confirm an `e2e-image-build` timing row.
6. Download the `ci-timing-e2e-image-build` artifact and parse its JSON.
7. Confirm required fields from `contracts/docker-build-cache.md` are present.
8. Confirm the required context is still exactly `e2e` and all other gates
   remain present.

## 7. Confirm out-of-scope boundaries

Inspect the diff or run the structural validator. Expected:

- no GHCR login/push or registry cache reference;
- no Playwright matrix, shard flag, browser-project, retry, or test-selection
  change;
- no boot/seed/enrollment redesign;
- no wall-clock budget comparison;
- no application source changes under `packages/**`.
