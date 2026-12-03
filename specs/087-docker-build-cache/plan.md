# Implementation Plan: CI Speed Docker Build Cache

**Branch**: `087-docker-build-cache` | **Date**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/087-docker-build-cache/spec.md`

## Summary

Implement the second ADR-135 CI-speed slice as a small, reversible container-
build change. The root application and agent Dockerfiles become manifest-first:
root/workspace/package manifests and the lockfile are copied before
`pnpm install --frozen-lockfile`, while full source is copied only after
dependency installation. Source-only edits therefore preserve the dependency
layer, while manifest or lockfile edits correctly invalidate it.

In the hosted `e2e` job, workload images are built through the official
SHA-pinned `docker/setup-buildx-action` and `docker/bake-action`. Bake reads
`playwright/compose.test.yml`, loads the resulting images into the runner-local
Docker store, and uses target-specific `type=gha` cache import/export scopes.
The Playwright orchestrator skips its duplicate Compose build only when the CI
prebuilt-image handoff is explicitly enabled and every expected local workload
image is present. The stable `e2e` gate, full test suite, runtime topology, and
all product validation semantics remain unchanged.

The implementation adds a static structural validator before changing the
Dockerfiles/workflow, reuses the existing CI timing writer for an
`e2e-image-build` JSON artifact and Step Summary row, and updates CI topology
documentation. It intentionally excludes GHCR pre-publication, registry cache,
boot/seed/enrollment optimization, Playwright sharding/browser changes,
test-result caching, selective testing, and hard wall-clock gates.

## Technical Context

**Language/Version**: Dockerfile, YAML (GitHub Actions and Compose),
dependency-free Node.js 24 `.mjs` validation helpers, TypeScript only in the
existing Playwright orchestration script, Bash shell steps, Markdown docs.
No application TypeScript source under `packages/**` is planned.

**Primary Dependencies**: Docker Engine/Buildx/Compose on GitHub-hosted
runners; SHA-pinned `docker/setup-buildx-action` v4.4.1
(`f87e5991a6d7451dcb8d9637bfbc97413f497069`) and `docker/bake-action` v6.10.0
(`5be5f02ff8819ecd3092ea6b2e6261c31774f2b4`); BuildKit `type=gha` cache;
existing SHA-pinned checkout/pnpm/node/upload actions; pnpm 9 workspaces;
existing `scripts/ci/write-ci-timing.mjs`; the repository's existing backend
`yaml` dependency for validation. No npm package dependency is added.

**Storage**: N/A for application data. Ephemeral Docker layer cache lives in
the GitHub Actions cache service under image-specific scopes. Ephemeral timing
evidence lives in workflow artifacts/job summaries. No registry publication or
mutable pre-built workload image is introduced.

**Testing**: Infrastructure-adapted test-first validation. Before Dockerfile
or workflow implementation, `scripts/ci/validate-docker-cache-config.mjs` is
created and shown to fail against the current copy-all-source-first,
uncached topology. After implementation it verifies Dockerfile copy ordering,
complete package-manifest coverage, Compose image/tag coverage, bake/buildx
cache wiring, prebuilt-image handoff, timing artifact wiring, forbidden
registry publication, and unchanged e2e topology. Controlled local Docker
builds validate cache behavior when Docker is available. The PR's own `e2e`
run is end-to-end evidence. No product surface changes, so new Playwright
coverage is not applicable; the existing full e2e gate remains required and
unchanged.

**Target Platform**: GitHub Actions `ubuntu-latest` hosted runners, plus local
Docker Compose development environments for backward-compatible builds.

**Project Type**: Repository infrastructure / continuous-integration container
build optimization.

**Performance Goals**: Qualitatively reduce repeated e2e image-build time in
the implementation PR and later warm-cache runs. Timing evidence contributes
to the ADR-135 `e2e ≤ 12 minutes` phase target evaluation, but no hard
wall-clock failure is introduced.

**Constraints**: Preserve full validation coverage and the stable `e2e`
context; do not cache test outcomes or runtime state; image-specific cache
scopes; no GHCR/registry prebuilt-image substitution; Docker layer cache stays
separate from pnpm/Turbo caches; no Playwright topology/sharding/browser or
retry changes; actions remain SHA-pinned; permissions remain least-privilege;
no secrets/private material in image inputs or cache payloads; one small PR
directly targeting `main`.

**Scale/Scope**: Two Dockerfiles reordered, one Compose workload file annotated
with explicit local image names, one CI workflow e2e job extended, one
TypeScript orchestration handoff, one new structural validator, CI timing
steps/artifact upload, and focused documentation. No database schema, API,
importer, frontend, or runtime application behavior change.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Application | Verdict |
|-----------|-------------|---------|
| I. Single-organization/self-hosted | N/A — repository automation and image construction only. | PASS |
| II. Importer-first | N/A — importer contract and importer packages unchanged. | PASS |
| III. Two-level taxonomy | N/A — taxonomy unchanged. | PASS |
| IV. Environment-as-instance | N/A — no catalog environment/model change. | PASS |
| V. Factual vs. meaning layer | N/A — catalog graph and importer data contracts unchanged. | PASS |
| VI. Test-first | Adapted for infrastructure: the static validator is written before Dockerfile/workflow changes and must fail first; controlled image-build checks and the PR's own e2e run validate behavior. No product surface changes means new Playwright coverage is not applicable, while existing e2e remains required and untouched. | PASS (explicit adaptation) |
| VII. Observability | Image-build timing evidence is part of the feature and emits structured JSON plus a human-readable summary. No secrets are logged or copied into images. | PASS |
| Documentation rules | CI/container-build topology documentation updates in the same change; no generated docs regions are hand-edited. | PASS |
| Dependency/supply-chain rules | No new package dependency; new actions are official Docker actions pinned to full commit SHAs with version comments. | PASS |
| ADR fidelity | Implements ADR-135 slice 2 inside the boundaries of ADR-134 and ADR-031; no ADR amendment needed because no contract surface is extended beyond ratified language. | PASS |

No violations requiring justification.

## Project Structure

### Documentation (this feature)

```text
specs/087-docker-build-cache/
├── plan.md                         # This file
├── research.md                     # Decision and verification log
├── data-model.md                   # Dockerfile/cache/timing entities and invariants
├── quickstart.md                   # Validation and PR-evidence runbook
├── contracts/
│   └── docker-build-cache.md       # Image layering, cache, handoff, timing contracts
└── tasks.md                        # (/speckit-tasks output)
```

### Source Code (repository root)

```text
Dockerfile                             # MODIFIED — manifest-first dependency layering
Dockerfile.agent                       # MODIFIED — manifest-first dependency layering
docker-compose.yml                     # UNCHANGED — benefits from Dockerfile ordering locally
playwright/compose.test.yml            # MODIFIED — explicit local image names for baked handoff
playwright/scripts/run.ts              # MODIFIED — optional verified prebuilt-image handoff
.github/workflows/ci.yml               # MODIFIED — buildx/bake cache build + e2e timing artifact
scripts/ci/
├── validate-ci-speed-config.mjs       # MODIFIED — invoke/coexist with slice-2 validator as appropriate
└── validate-docker-cache-config.mjs   # NEW — structural Dockerfile/cache/workflow oracle
docs/branching-and-releasing.md        # MODIFIED — documents e2e image cache topology/evidence
```

No `packages/**` application source is planned. The validator may load the
existing `yaml` package through `packages/backend`'s already-declared
dependency, but does not modify backend source, scripts, or runtime behavior.

**Structure Decision**: This is repository-root infrastructure. Dockerfile
ordering stays explicit and reviewable; dynamic cache wiring stays in the CI
workflow rather than polluting local Compose behavior; the Playwright runner
keeps local builds as the default and treats prebuilt images as an explicit,
verified CI handoff.

## Phase 0 research summary

See [research.md](research.md). All material decisions are resolved: explicit
manifest copy inventory, official bake-action use of Compose definitions,
per-target GitHub Actions cache scopes, no registry publication, verified
prebuilt-image handoff, report-only timing, and static validation. No
`NEEDS CLARIFICATION` items remain.

## Phase 1 design artifacts

- [data-model.md](data-model.md) — image/cache/timing entities, invariants,
  and state transitions
- [contracts/docker-build-cache.md](contracts/docker-build-cache.md) — image
  layering, cache wiring, prebuilt handoff, and timing contracts
- [quickstart.md](quickstart.md) — failing-oracle-first validation, controlled
  local build checks, workflow checks, and PR evidence checks

## Post-design Constitution Check

| Gate | Result |
|------|--------|
| Full validation semantics preserved | PASS — cache applies only to image construction; full e2e still executes |
| Stable required gate | PASS — e2e context remains exactly `e2e`; no matrix or shard topology introduced |
| Test-first adaptation explicit | PASS — validator is created and expected to fail before Docker/workflow implementation |
| No forbidden scope | PASS — GHCR pre-publication, Playwright topology, boot/seed optimization, test-result caching, and hard timing gates excluded |
| Supply-chain posture | PASS — no npm dependency; new actions are official Docker actions pinned to full SHAs |
| ADR fidelity | PASS — implements ADR-135 slice 2 without extending ratified boundaries |

## Complexity Tracking

No constitution violations — table omitted.
