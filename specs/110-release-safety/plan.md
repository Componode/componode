# Implementation Plan: Release Safety

**Branch**: `110-release-safety` | **Date**: 2027-01-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/110-release-safety/spec.md`

## Summary

Implement ADR-140's release-safety slice as repository automation plus a small
agent-version correction. Release publication will select only the exact commit
that changed the root product version, wait for successful `check`, `e2e`, and
both CodeQL runs on that exact SHA before requesting production approval, and
create the immutable tag only after the final image has been built and
smoke-tested. Product release bookkeeping moves to one `componode` version:
changeset validation rejects sub-package-only or mixed release metadata,
changesets no longer bump private sub-packages, and the agent reports the root
product version as its informational `agentVersion`.

The publication workflow is restructured around testable scripts and native
per-architecture image builds. amd64 and arm64 images build in parallel on
native runners and are pushed as untagged digest-only candidate artifacts. The
single production-approved publication job composes the final multi-platform
manifest from those exact digests under a non-release staging reference,
smoke-tests the exact final image digest, creates the protected git tag as the
first post-smoke mutation, publishes the version/`latest` image references for
that same digest, then creates the attestation, GitHub Release, and explicitly
labeled amd64 tarball. Untagged candidate digests are internal build evidence;
no release tag, mutable image tag, provenance publication, or GitHub Release is
created before owner approval.

The implementation intentionally excludes general CI quick wins, template
databases, change-based skipping, CI-built-image promotion, test retries,
required-check renames, ruleset changes, merge-method changes, and any change
to the human production approval policy.

## Technical Context

**Language/Version**: YAML (GitHub Actions), dependency-free Node.js 24 `.mjs`
helpers and Node built-in `node:test` tests, Bash/sh release scripts, JSON
configuration, Markdown documentation, and a small TypeScript source/test
change in `packages/agent`.

**Primary Dependencies**: GitHub Actions hosted runners, including
`ubuntu-24.04-arm`; GitHub check-runs and git refs APIs; existing SHA-pinned
`actions/checkout`, `actions/create-github-app-token`, `docker/setup-buildx-action`,
`docker/login-action`, `docker/build-push-action`, `actions/upload-artifact`,
`actions/download-artifact`, and `actions/attest-build-provenance`; Docker
Buildx imagetools; pnpm workspaces; changesets 3.1.0. No new package dependency
is planned.

**Storage**: N/A for application data. Checked-in workflow/test helpers live in
`scripts/ci/`; ephemeral candidate-image digest files travel as short-retention
workflow artifacts; release artifacts live in GHCR/GitHub Releases as they do
today.

**Testing**: Infrastructure-adapted test-first validation. Before workflow
implementation, Node test-runner tests for release evidence, version detection,
version guard, changeset validation, and computed-version logic are written
and shown to fail because the helpers do not exist. A structural validator,
`scripts/ci/validate-release-safety-config.mjs`, is also written first and
shown to fail against the current workflow. Existing package tests cover the
agent hello-version change. No browser-visible product surface changes, so new
Playwright coverage is not applicable; existing `e2e` remains a required
release evidence input and is otherwise untouched.

**Target Platform**: GitHub Actions `ubuntu-latest` and `ubuntu-24.04-arm`
hosted runners; Docker Compose smoke test on Linux; Node.js 24 local automation.

**Project Type**: Repository infrastructure / CI-release topology, with one
metadata-only application-source correction in the agent.

**Performance Goals**: Remove QEMU arm64 publication work and duplicate host
compilation from the release path. Record before/after release-build evidence
in the PR when observable; no hard wall-clock release budget is introduced in
this feature.

**Constraints**: Required check names, repository rulesets, human merge
authority, squash-only merging, and the production approval boundary remain
unchanged. Missing evidence waits; failed/cancelled evidence has no override.
Actions remain SHA-pinned; permissions remain explicit and least-privilege.
The protected tag remains immutable. No test retries. No later CI-initiative
items. Real release execution is maintainer-supervised and explicitly reported
as not fully verifiable by PR automation.

**Scale/Scope**: Two release workflows, one CI workflow, one changeset config,
several dependency-free CI helper scripts and tests, smoke-test/Compose image
selection, agent version metadata plus unit coverage, workflow validators, and
release documentation. No database schema, product API endpoint, importer,
frontend workflow, or generated OpenAPI surface is expected to change.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Application | Verdict |
|-----------|-------------|---------|
| I. Single-organization/self-hosted | N/A — repository automation only; no tenant or SaaS surface. | PASS |
| II. Importer-first | N/A — importer contract and importer packages unchanged. | PASS |
| III. Two-level taxonomy | N/A — taxonomy unchanged. | PASS |
| IV. Environment-as-instance | N/A — catalog environment/model unchanged. | PASS |
| V. Factual vs. meaning layer | N/A — catalog graph and importer data contracts unchanged. | PASS |
| VI. Test-first | Adapted for infrastructure: pure workflow logic receives Node tests before implementation; workflow topology receives a failing structural oracle before workflow edits. The agent metadata change receives a failing Vitest assertion. No product browser surface changes means new Playwright coverage is not applicable, while existing aggregate e2e remains required release evidence. | PASS (explicit adaptation) |
| VII. Observability | Release gate logs non-secret check names/statuses and artifact references; no credentials or tokens are printed. Workflow failures stop loudly. | PASS |
| Documentation rules | Release/branching documentation updates in the same change; no generated docs regions are hand-edited. | PASS |
| Dependency/supply-chain rules | No new package dependency; new or existing action references use full-SHA pins. | PASS |
| ADR fidelity | Implements ADR-140 inside ADR-134's approval and credential boundaries. The digest-only candidate-build interpretation is documented in `research.md`; final release publication remains approval-gated. If implementation exposes a contract mismatch, the ADR/docs are amended in the same change rather than silently diverging. | PASS |

No violations requiring justification.

## Project Structure

### Documentation (this feature)

```text
specs/110-release-safety/
├── plan.md                              # This file
├── research.md                          # Decision and spike log
├── data-model.md                        # Release automation entities/invariants
├── quickstart.md                        # Validation and PR-evidence runbook
├── contracts/
│   └── release-automation.md            # Script, evidence, smoke, topology contracts
└── tasks.md                             # (/speckit-tasks output)
```

### Source Code (repository root)

```text
.github/
├── workflows/
│   ├── ci.yml                           # Adds release-version-guard to check evidence
│   ├── release.yml                      # Validates release input/computed version
│   └── release-publish.yml              # Exact-SHA gate + ordered publication
└── ci/                                  # Existing CI config; unchanged unless validator needs it

.changeset/
└── config.json                          # Ignores @componode/* for release bookkeeping

scripts/
├── smoke-test.sh                        # Optional exact external image target
└── ci/
    ├── detect-release.mjs               # Push/manual release detection
    ├── wait-for-release-evidence.mjs    # Exact-SHA polling gate
    ├── validate-product-version-guard.mjs
    ├── validate-release-inputs.mjs
    ├── validate-computed-version.mjs
    ├── validate-release-safety-config.mjs
    ├── validate-ci-speed-config.mjs     # Updated for guard topology
    └── tests/
        ├── release-evidence.test.mjs
        ├── release-detection.test.mjs
        ├── product-version-guard.test.mjs
        └── release-versioning.test.mjs

packages/agent/
├── src/client.ts                        # Reports root product version as agentVersion
└── test/session.test.ts                 # Failing-first version assertion

docker-compose.yml                       # External image reference seam for smoke tests
scripts/validate-trunk-release-config.sh # Updated same-change topology assertions
docs/
├── release.md                           # New gate/order/artifacts/rollback/unverified-run notes
└── branching-and-releasing.md           # Concise topology update
```

## Phase 0 Research Outcome

Research is complete in [research.md](research.md). Key resolved decisions:

1. Exact-SHA evidence is a polling helper using the GitHub check-runs API;
   latest same-name run wins, missing evidence waits, non-success stops.
2. Push detection compares parent and current product versions so later
   non-version commits are not publishable.
3. A `release-version-guard` job inside aggregate `check` allows only the
   release-prep app's exact `chore/version-v{version}` PR shape to change the
   product version.
4. `ignore: ["@componode/*"]` plus exact-`componode` changeset validation
   stops sub-package release bookkeeping; the temporary-workspace spike is
   recorded in research.
5. Native arm64 uses per-architecture digest builds and Buildx imagetools;
   untagged digests are internal candidates, while release publication remains
   approval-gated.
6. Smoke testing accepts an exact external image reference and Compose uses
   `--no-build` in that mode.
7. Structural workflow validation is part of the test-first oracle because PR
   CI cannot execute protected release publication.

## Phase 1 Design

### Workflow design

`.github/workflows/release-publish.yml` becomes a multi-job pipeline:

1. **detect** resolves either a branch push or a manual repair tag to an exact
   candidate SHA/version. For pushes, only a commit whose root product version
   differs from its first parent can become `publish=true`.
2. **verify-release-evidence** runs when `publish=true`, before the production
   environment job, and waits for the four required checks on the exact SHA.
3. **build-candidate-image** is a fail-closed matrix with `linux/amd64` on
   `ubuntu-latest` and `linux/arm64` on `ubuntu-24.04-arm`. Each lane builds
   one platform and pushes by digest only; digests are uploaded as artifacts.
4. **publish** is the only job using `environment: production` and the only
   job able to read the tag-capable production secret. It checks out the
   current run's release automation at the workspace root and the exact release
   commit in `release-context`; current automation drives smoke/repair logic,
   while exact release content supplies the product version and release notes.
   After approval it:
   - downloads the exact candidate digests
   - composes the final multi-platform image manifest under a non-release
     staging reference and computes its digest
   - smoke-tests that exact image digest before any release mutation
   - creates the protected annotated tag through `componode-release` as the
     first post-smoke mutation
   - publishes version/`latest` image references only for the smoke-tested digest
   - attests the final manifest digest
   - saves/uploads `componode-{version}-image-amd64.tar.gz` and the exact
     manifest-digest asset
   - creates or converges the GitHub Release

Manual repair enters the same `detect` → `verify-release-evidence` → candidate
build → approved publication path. Because repair starts from an existing tag,
the publish job verifies that tag/commit consistency and never rewrites an
existing tag; it converges missing downstream artifacts only. Using current
release automation rather than the historical tag's copy keeps repair of older
tags on the supported smoke-test and image-tag contract without substituting
release content.

The single production environment job remains the sole approval boundary. Jobs
before it do not read production secrets and do not create release references.
The approval happens after validation evidence and candidate build evidence are
available, so the owner approves a concrete exact artifact set rather than an
unbuilt commit.

### CI guard design

`.github/workflows/ci.yml` adds a small `release-version-guard` job and makes
the aggregate `check` job need/evaluate it. The guard compares only root
`package.json` versions. It is intentionally independent of release-publish so
unauthorized version edits fail before merge. The CI topology validator is
updated in the same change to require the new job and its aggregate wiring.

### Release-preparation design

`.github/workflows/release.yml` runs `validate-release-inputs.mjs` before
mutation and `validate-computed-version.mjs` after `pnpm changeset version`.
The computed-version validator fails before branch push/PR creation when the
product version is unchanged/lower or when sub-package release files changed.

`.changeset/config.json` ignores `@componode/*`. Existing package history and
current sub-package versions are not rewritten.

### Smoke/artifact design

`docker-compose.yml` gains an image-reference seam for the app service while
preserving the local build default. `scripts/smoke-test.sh` uses `SMOKE_IMAGE`
when present, pulls it, starts with `--no-build`, and otherwise keeps current
behavior.

The release image tarball is renamed to
`componode-{version}-image-amd64.tar.gz`; release notes/docs identify it as
amd64-only. The multi-architecture GHCR image remains the recommended runtime
artifact.

### Agent-version design

`packages/agent/src/client.ts` reads the root product package version instead
of `packages/agent/package.json` when constructing the hello frame. Importer
versions remain the per-importer manifest versions used by the ADR-116 lockstep
handshake. The session test asserts equality with root `package.json`.

### Documentation design

`docs/release.md` is updated for:

- exact-SHA evidence and no-override behavior
- authorized version-bump commit detection
- build/manifest/smoke/tag ordering
- native arm64 and amd64 tarball labeling
- manual repair semantics
- manual rollback with immutable tags and forward-fix patches
- what remains unverified until a maintainer-supervised real release

`docs/branching-and-releasing.md` receives a concise topology update and links
to `release.md` rather than duplicating details.

## Constitution Check — post-design re-evaluation

The Phase 1 design still passes every gate. The most significant adaptation is
the approval-boundary interpretation for untagged digest-only candidate images:
they are internal, exact build inputs needed to support native multi-runner
construction with one approval boundary. No production secret, protected tag,
mutable release image tag, attestation publication, or GitHub Release exists
before approval. This is consistent with ADR-134 decision 8 and implements
ADR-140 decision 3 as closely as GitHub Actions' job-scoped environment model
allows. If review determines that digest-only pushes count as publishing, the
implementation must stop and escalate rather than silently proceeding.

## Implementation risks and mitigations

| Risk | Mitigation |
|---|---|
| GitHub check-runs API returns multiple/stale runs | Highest-id selection plus unit fixtures for repeated runs |
| Missing checks initially look like failure | Explicit `pending` state; polling until timeout |
| Mixed changesets become hard errors after `ignore` | PR-time exact-`componode` validation rejects them before release preparation |
| Changesets silently no-op on sub-package-only metadata | Same validator rejects them; computed-version validator fails closed |
| Multi-runner image digests are hard to pass around | Short-retention digest artifacts and strict digest validation |
| Buildx manifest digest differences | Compute the final manifest digest after `imagetools create`; attest only that digest |
| Compose rebuilds instead of using target image | `--no-build` plus structural/local smoke evidence |
| Release workflow cannot be fully tested in PR | Node tests + structural validator + explicit PR disclosure and maintainer-supervised first run |
| Second environment approval problem | Only one job uses `environment: production`; pre-approval jobs never access production secrets |

## Validation strategy

1. Write failing Node tests for pure/release logic.
2. Write `validate-release-safety-config.mjs` and capture its failure against
   the current topology.
3. Implement helpers and workflow changes incrementally.
4. Run local helper tests and validators after each checkpoint.
5. Run agent package verification for the source/test change.
6. Run root build and all documentation consistency checks.
7. Include before/after timing evidence in the PR where observable; clearly
   state what remains for the first supervised real release.
