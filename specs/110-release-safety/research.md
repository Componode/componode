# Research: Release Safety

**Date**: 2027-01-01
**Spec**: [spec.md](spec.md)

This log resolves the implementation questions raised by ADR-140 before
workflow design. No `NEEDS CLARIFICATION` items remain.

## Decision 1: exact-SHA release evidence is a polling helper, not workflow shell

**Decision**: implement `scripts/ci/wait-for-release-evidence.mjs`. The script
queries `GET /repos/{owner}/{repo}/commits/{sha}/check-runs`, selects the
latest run for each required check name, and classifies the release evidence
as `success`, `pending`, or `failed`. The workflow invokes it in a
`verify-release-evidence` job that must succeed before the production
environment job.

**Required check names**:

- `check`
- `e2e`
- `Analyze (javascript-typescript)`
- `Analyze (actions)`

**Rationale**: GitHub Actions cannot express polling and latest-run selection
safely in a small YAML conditional. A dependency-free Node.js helper is
testable locally with fake API responses and keeps secrets out of logs. A
missing or incomplete run is `pending`; any completed conclusion other than
`success` is `failed`; failure stops polling immediately.

**Latest-run rule**: when several check runs share a name, choose the highest
check-run id, using `started_at` only as diagnostic output. GitHub check-run
ids are allocated centrally and increase for newly created runs; rerunning a
workflow creates replacement runs rather than mutating the old evidence into a
reliable ordering signal.

**Alternatives considered**:

- Inline `gh api` shell in the workflow — rejected because latest-run and
  timeout semantics are hard to test and are easy to regress.
- Waiting for every check run on the commit — rejected; the ratified contract
  names the four required aggregate/analysis checks and should not make
  unrelated advisory checks release-blocking.
- Treating missing evidence as failure — rejected because CI and publication
  start from the same push; absence is expected while validation starts.

## Decision 2: version publication detection compares parent and current product versions

**Decision**: move push detection into `scripts/ci/detect-release.mjs`. For a
branch push it reads the root product version at the pushed commit and at its
first parent. If those versions are equal, the commit is a non-version commit
and is not publishable even when the applicable tag is absent. If they differ,
the normal line-aware tag comparison decides whether this exact commit is a
pending release.

**Rationale**: squash-only trunk history means the merged version PR lands as
one commit whose first parent is the prior trunk head. The product-version
delta is therefore local to the exact version-bump commit. Later commits do not
inherit publishability merely because the version/tag gap still exists.

**Alternatives considered**:

- Comparing the declared version only with the highest tag — rejected; it is
  the current false-positive source.
- Inspecting the originating pull request through the GitHub API — rejected as
  unnecessary for the publishability decision and brittle for patch-line or
  manually repaired history. The PR authorization control belongs in CI's
  version guard; detection only needs to know whether this commit changed the
  version.

## Decision 3: the product-version guard is a small CI job evaluated by `check`

**Decision**: add a `release-version-guard` job to `.github/workflows/ci.yml`
and include it in the aggregate `check` job. The guard compares only the root
`package.json` `version` field at the pull-request base and head. If unchanged,
it passes. If changed on a pull request, it passes only when:

- the pull-request author is exactly `componode-release-prep[bot]`
- the head branch is exactly `chore/version-v{headVersion}`

On push events the guard does not re-fail the merged version commit; branch
protection and the pull-request guard are the preventive control. Push events
remain useful evidence because the job is part of the exact-SHA `check` gate.

**Rationale**: this directly implements ADR-140 while avoiding false positives
for dependency PRs, sub-package metadata, whitespace-only edits, and the merged
version commit's own push validation.

**Alternatives considered**:

- Putting the guard in release publication only — rejected; unauthorized edits
  should fail before merge rather than merely failing publication later.
- Requiring the pushed squash commit author to be the prep app — rejected;
  the human merge action, not the original branch author, determines the push
  actor/committer shape, and ADR-140 explicitly says the merged version commit
  must not false-fail.

## Decision 4: changesets stop sub-package bookkeeping through `ignore` plus PR validation

**Decision**: configure `.changeset/config.json` with
`"ignore": ["@componode/*"]` while retaining private-package versioning for
the private root product package. Add `scripts/ci/validate-release-inputs.mjs`
to enforce that every active changeset's frontmatter names exactly
`componode` with a valid `major`/`minor`/`patch` bump.

**Spike evidence** performed with the installed `@changesets/cli` 3.1.0 in a
temporary workspace:

| Fixture | Result |
|---|---|
| Existing config, changeset naming `componode` + `@componode/agent` | root `1.3.0 -> 1.3.1`, agent `1.2.0 -> 1.2.1` — unwanted behavior reproduced |
| `ignore: ["@componode/*"]`, valid root-only changeset | root `1.3.0 -> 1.3.1`; agent/backend stayed `1.2.0` |
| `ignore: ["@componode/*"]`, sub-package-only changeset | command exits 0, root stays unchanged, changeset remains — exactly the silent empty-release failure mode |
| `ignore: ["@componode/*"]`, mixed root + sub-package changeset | hard error: mixed ignored/non-ignored changesets are not allowed |
| `privatePackages: false` in this repository shape | private root `componode` is not versioned, so this is not viable |

**Rationale**: `ignore` is the supported changesets mechanism for excluding
workspace packages from release bookkeeping. PR validation is still required
because ignored sub-package-only changesets otherwise produce a successful
no-op. The exact-`componode` rule also prevents mixed changesets that the
changesets CLI would reject later during release preparation.

## Decision 5: computed-version validation is separate from changeset syntax validation

**Decision**: add `scripts/ci/validate-computed-version.mjs` after
`pnpm changeset version` in `release.yml`. It compares the dirty working-tree
product version with the clean `HEAD` product version and rejects unchanged or
lower versions. It also inspects the version-diff file list and rejects changes
to `packages/*/package.json` or `packages/*/CHANGELOG.md` so sub-package
release bookkeeping cannot return through dependency-update side effects.

**Rationale**: the failure is easiest to diagnose at the point where the
computed version exists. Static changeset validation cannot prove the computed
outcome because release metadata may be missing, ignored, or semantically
inconsistent.

## Decision 6: native arm64 uses per-architecture digest builds and a post-build manifest

**Decision**: build each platform on its own native runner:

- `linux/amd64` on `ubuntu-latest`
- `linux/arm64` on `ubuntu-24.04-arm`

Each build pushes its single-platform image by digest only. A later step uses
`docker buildx imagetools create` to compose the final multi-platform manifest
and apply release tags. The arm lane never installs or uses QEMU. The unused
host `pnpm install` and host `pnpm build` steps are removed from publication.

**Primary sources**:

- GitHub-hosted runner documentation lists `ubuntu-24.04-arm` as a native
  arm64 Linux runner for public repositories.
- Docker's distributed build pattern for native multi-architecture images is
  per-architecture build → push by digest → `docker buildx imagetools create`.

**Approval-boundary interpretation**: untagged digest-only images are internal
candidate artifacts, not the published release artifact set. No mutable release
tag (`v*`, image version tag, or `latest`), GitHub Release, provenance release
reference, or protected tag is created before the production approval. This is
the only practical topology because GitHub requires approval separately for
every job that references the same environment; a matrix of post-approval
native build jobs cannot share one approval while also accessing the protected
production secret boundary.

**Alternatives considered**:

- QEMU multi-platform build in one job — rejected; it is the current slow,
  non-native arm64 behavior.
- Running the whole publication job on an arm64 runner — rejected; it merely
  moves emulation to amd64 and does not meet the performance intent.
- Exporting multi-architecture images as workflow artifacts and loading them
  after approval — rejected as fragile and expensive for large monorepo images;
  it also makes exact registry digest/provenance handling harder.
- Giving every native build job `environment: production` — rejected; each job
  would require its own approval and downstream jobs could not share the one
  human decision cleanly.

## Decision 7: smoke testing accepts an external exact image reference

**Decision**: extend `scripts/smoke-test.sh` with optional `SMOKE_IMAGE`. When
set, the script exports that reference to Compose, pulls it, starts with
`--no-build`, and performs the existing health/frontend/login/protected-route
assertions inside the running container. When unset, existing local behavior
still builds and tests the Compose stack.

The publication workflow smoke-tests the final multi-platform manifest digest
before creating the immutable git tag. The amd64 image tarball is saved from
the same published reference with an explicit `-amd64` suffix.

**Rationale**: the existing script always allows Compose to build a new local
image, so it cannot prove that the artifact selected for publication works.
An optional external reference preserves the operator-facing local workflow
while adding the release-path exactness required by ADR-140.

## Decision 8: structural validation is part of the test-first oracle

**Decision**: add `scripts/ci/validate-release-safety-config.mjs` and update
`scripts/ci/validate-ci-speed-config.mjs` plus
`scripts/validate-trunk-release-config.sh` in the same change. The release
validator parses the YAML and asserts job topology, native-runner usage,
digest/manifest ordering, absence of host build work, tarball labeling,
pre-approval verification, smoke-before-tag ordering, and SHA-pinned action
references.

**Rationale**: release workflows cannot be fully exercised by ordinary pull
request CI. The constitutional test-first requirement is therefore adapted to
infrastructure: pure logic receives Node test-runner tests first, while the
workflow topology receives a failing static oracle before implementation. Real
release execution remains maintainer-supervised and documented as unverified
by PR automation.

## Decision 9: rollback remains manual and forward-only

**Decision**: document rollback in `docs/release.md` as: identify the bad
version and prior known-good image digest, move any mutable deployment reference
or local deployment pin back to that digest, mark the bad GitHub Release as
unsuitable in its notes or title without deleting immutable evidence, and ship
remediation as a new patch version. Never rewrite or delete `v*` tags.

**Rationale**: immutable release evidence is more valuable than hiding a bad
release. Moving mutable deployment references restores service without
rewriting provenance or creating ambiguity about what `vX.Y.Z` meant.
