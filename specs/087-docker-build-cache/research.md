# Research: CI Speed Docker Build Cache

**Feature**: `087-docker-build-cache`
**Date**: 2026-12-03

This file records the design decisions and verification evidence behind the
implementation plan. The governing product decision is ADR-135 slice 2; this
research only resolves implementation mechanics.

## Decision 1: use explicit manifest-first copy inventory in both monorepo images

**Decision**: `Dockerfile` and `Dockerfile.agent` copy the root
`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, and every current
`packages/*/package.json` into their workspace-relative locations before
`pnpm install --frozen-lockfile`. Full source is copied only after install.

**Rationale**: pnpm must see every workspace package manifest to resolve the
lockfile and workspace links correctly. Docker cannot copy a recursive
`packages/*/package.json` wildcard while preserving each target directory in a
single portable instruction, so explicit copy lines are the simplest correct
form. A static validator derives the package inventory from the repository and
fails if a future package is added without updating both Dockerfiles.

**Evidence**: the repository currently has 14 workspace package manifests:
`agent`, `backend`, `core`, `frontend`, and ten importer packages. No package
manifest declares `preinstall`, `install`, `postinstall`, or `prepare` scripts,
so a manifest-only install is not dependent on source files. `.dockerignore`
already excludes `**/node_modules`, `**/dist`, env files, and generated local
output, so the later full-source copy does not overwrite installed dependencies
or leak local artifacts.

**Alternatives considered**:

- Copy all source before install (current behavior): rejected because every
  source edit invalidates dependency installation.
- Generate a stripped manifest-only build context outside Docker: rejected as
  host-side orchestration complexity and another artifact to secure/test.
- Copy only root manifests: rejected because pnpm workspace installation needs
  the package manifests for workspace resolution.
- Multi-stage dependency/runtime redesign: rejected as out of scope; the slice
  is cache locality, not image architecture redesign.

## Decision 2: use official Bake action against the Compose file, then load images locally

**Decision**: the `e2e` job uses SHA-pinned
`docker/setup-buildx-action` v4.4.1 and `docker/bake-action` v6.10.0. Bake runs
from `playwright/`, reads `compose.test.yml`, builds all buildable service
targets, uses `load: true`, and does not push. The compose services gain
explicit local `image:` names so loaded images are exactly the images Compose
later starts.

**Rationale**: Bake natively accepts Compose files and translates each service
with a `build` section into a target. Running bake through the official Docker
action keeps GitHub cache credentials inside the action context. Direct
`docker compose build` in a shell step is less reliable for `type=gha` because
GitHub cache service credentials are not generally exposed to arbitrary shell
steps in the same way they are to actions.

**Evidence**:

- Docker's Compose build specification documents `cache_from`/`cache_to` using
  the same cache backend syntax as buildx.
- Docker's Bake Compose-file documentation shows Compose services translated
  into build targets and service `image` values emitted as target tags.
- Docker's GitHub Actions cache documentation identifies `type=gha` as the
  recommended cache backend inside GitHub Actions, with `scope`, `mode`, and
  `ignore-error` parameters.
- Local verification on this repository with
  `docker buildx bake -f compose.test.yml --print` produced exactly ten targets:
  `app`, `agent`, six mock services, `mock-control`, and `runner`. Services
  backed only by external images (`postgres`, `caddy`, `dex`) were correctly
  absent.
- The same probe showed that Bake evaluates Compose-wide interpolation and
  therefore needs placeholder `PWP_*` environment values at build time even
  though those values are runtime-only and never enter image build inputs.
- Inserting a service-level `image: componode-pw/app:local` in a temporary
  copy caused `--print` to emit `"tags": ["componode-pw/app:local"]` for the
  `app` target.

**Alternatives considered**:

- `docker/build-push-action` once per image: workable but much more repetitive
  YAML and loses Bake's multi-target compose parsing.
- Direct Compose `cache_from`/`cache_to` fields: rejected for CI because it
  entangles local Compose behavior with GitHub-only cache configuration and
  depends on credential visibility in shell steps.
- Build once in a separate job and reuse across jobs: rejected because
  runner-local Docker stores are not shared and registry publication is
  explicitly deferred.
- Push intermediate workload images to GHCR: explicitly rejected by ADR-135
  for this slice.

## Decision 3: use image-specific `type=gha` scopes with `mode=max` and non-blocking export errors

**Decision**: every bake target receives both:

```text
<target>.cache-from=type=gha,scope=componode-pw-<target>
<target>.cache-to=type=gha,mode=max,scope=componode-pw-<target>,ignore-error=true
```

**Rationale**: Docker warns that multiple cache writers must not share one
location without overwriting or tampering with each other's metadata. Target-
specific scopes prevent ambiguous reuse. `mode=max` preserves intermediate as
well as final-image layers, maximizing hit potential and following Docker's
GitHub Actions cache guidance. Cache import absence is naturally a cold build.
Export failure should not invalidate an otherwise correct validation run because
the cache is an optimization, so `ignore-error=true` is limited to `cache-to`;
the failure remains visible in build output rather than being mistaken for a
cached test result.

**Evidence**: Docker's cache backend documentation defines `scope`, `mode`,
`ignore-error`, and the 10-minute default import/export timeout. Docker's cache
backend overview warns that distinct cache locations are required when multiple
scoped caches are maintained.

**Alternatives considered**:

- One shared scope for all workload images: rejected because distinct build
  definitions would overwrite/tamper with one cache object.
- `mode=min`: smaller, but less complete for intermediate layers; `mode=max`
  is the initial measurement-friendly choice and can be revisited if cache
  eviction proves harmful.
- `ignore-error=false`: rejected because transient hosted-cache export failure
  would block correctness validation even though the image itself built.
- Registry cache: rejected because registry/pre-publication design is deferred
  by ADR-135.

## Decision 4: make the prebuilt-image handoff explicit and verified

**Decision**: `playwright/scripts/run.ts` keeps the existing local default of
`docker compose build --quiet`. It skips that step only when
`PW_PREBUILT_IMAGES=1` is set. In that mode it first derives local workload
images from `docker compose config --images` (the `componode-pw/` namespace)
and verifies each with `docker image inspect`; missing images fail before the
stack starts.

**Rationale**: Bake and the e2e suite run in the same job, so the runner-local
Docker store is the handoff mechanism. Explicit image tags make the handoff
deterministic. Verification prevents a silent skip if bake target wiring or
image loading breaks. Local developers keep the existing behavior with no
environment variable.

**Alternatives considered**:

- Let Compose build again after Bake: rejected because it duplicates the build
  graph and hides whether cache wiring is effective.
- Skip build based only on an environment variable: rejected as fail-open.
- Use default Compose-generated image names: rejected because they are implicit
  and easier to drift from the bake tags.
- `pull_policy: build`: rejected because current Compose semantics can force a
  rebuild even when the image already exists, defeating the handoff.

## Decision 5: reuse the existing timing writer for one e2e image-build artifact

**Decision**: the `e2e` job captures UTC/epoch timestamps before buildx setup,
runs setup/bake, then uses the existing `scripts/ci/write-ci-timing.mjs` with
lane `e2e-image-build` and uploads `ci-timing/e2e-image-build.json` through the
same SHA-pinned artifact action used by slice 1. The write/upload run when the
build fails but not when the job is cancelled.

**Rationale**: ADR-135 requires human-readable and machine-readable measurement
without making wall-clock latency a correctness gate. Reusing the slice-1
schema keeps measurement uniform and avoids a second timing format. Bake step
logs remain the primary place to inspect `CACHED` layer reuse; the JSON artifact
provides comparable duration/outcome data.

**Alternatives considered**:

- Per-image timing JSON: deferred because Bake parallelizes targets inside one
  step and does not expose a stable per-target duration contract suitable for
  this small slice.
- External observability: rejected by ADR-135 phase-1 boundaries.
- Hard timing assertions: rejected because hosted-runner/cache latency variance
  must not become correctness failure.

## Decision 6: add a separate static oracle for slice-2 invariants

**Decision**: create `scripts/ci/validate-docker-cache-config.mjs` and execute
it in `static-build-docs` beside the existing slice-1 validator. It parses or
inspects the Dockerfiles, Compose file, CI workflow, and Playwright runner.

**Rationale**: workflow/Dockerfile errors otherwise surface only after slow CI
or after merge. The oracle is the infrastructure-adapted test-first gate: it is
written before implementation and expected to fail against the current
copy-all-source-first, uncached topology.

**Required checks**:

1. Both monorepo Dockerfiles copy every current package manifest before
   `pnpm install --frozen-lockfile` and copy full source only afterward.
2. Runtime instructions remain present (`USER`, `CMD`, expose/healthcheck
   expectations as applicable).
3. `playwright/compose.test.yml` declares explicit local images for all ten
   bake targets and those images are in the `componode-pw/` namespace.
4. `ci.yml` uses the exact SHA-pinned setup-buildx and bake actions, passes
   `load: true`, does not push, and defines target-specific `type=gha`
   cache import/export for every target.
5. The e2e run step sets `PW_PREBUILT_IMAGES=1`; `run.ts` validates prebuilt
   images before skipping Compose build.
6. The e2e timing write/upload contract exists for `e2e-image-build`.
7. No GHCR/registry image publication, Playwright matrix/sharding, selective
   test flags, or wall-clock budget gate appears.

## Open risks accepted for measurement

- GitHub Actions cache has repository-wide size/eviction behavior outside the
  repository's control. This slice measures real effectiveness rather than
  guaranteeing a fixed latency.
- Ten image-specific scopes may duplicate shared layers. Registry-backed reuse
  or workload-image redesign is intentionally deferred until GHA cache evidence
  shows whether that complexity is justified.
- Bake requires placeholder runtime environment values because it evaluates the
  entire Compose file. The placeholders are non-secret constants used only for
  interpolation during build and never copied into images.

## Primary sources consulted

- ADR-135: `researches/adrs/ADR-135-ci-speed-topology-and-test-parallelization.md`
- CI speed reassessment: `researches/ci-speed-engineering_research.md`
- Docker GitHub Actions cache backend: <https://docs.docker.com/build/cache/backends/gha/>
- Docker cache backends: <https://docs.docker.com/build/cache/backends/>
- Docker Compose build specification: <https://docs.docker.com/reference/compose-file/build>
- Docker Bake Compose-file support: <https://docs.docker.com/build/bake/compose-file/>
- `docker/bake-action` v6.10.0 `action.yml` (inputs `workdir`, `files`, `load`, `set`)
