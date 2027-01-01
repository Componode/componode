# Data Model: Release Safety

**Date**: 2027-01-01
**Spec**: [spec.md](spec.md)

This feature does not add application database tables or API resources. Its
entities are release-automation contracts derived from git state, GitHub check
runs, changesets, and container image references.

## Entity: Release candidate

| Field | Source | Rules |
|---|---|---|
| `sha` | push event SHA, or the commit resolved from an existing repair tag | Exact commit under evaluation; never a branch name after detection |
| `version` | root `package.json` `version` at `sha` | Stable `X.Y.Z` semver |
| `tag` | `v` + `version` | Immutable protected release identifier |
| `branch` | `main` or `release/X.Y` | Patch-line versions must remain inside `X.Y.*` |
| `publishable` | detection result | Push candidates are publishable only when this commit changed the product version and the tag is absent/ahead by the line-aware rule |

**Invariant**: a later commit with the same declared version but no parent-to-current
product-version change is never a publishable candidate.

## Entity: Release evidence

| Field | Source | Rules |
|---|---|---|
| `sha` | release candidate SHA | Exact match only |
| `requiredChecks` | static contract | Exactly `check`, `e2e`, `Analyze (javascript-typescript)`, `Analyze (actions)` |
| `latestRuns` | GitHub check-runs API | One latest run per required check name, selected by highest check-run id |
| `state` | derived | `success`, `pending`, or `failed` |

State derivation:

```text
failed  if any latest required run is completed with a conclusion other than success
pending if any required run is absent or not completed, and none failed
success if every required run is completed with conclusion success
```

**Invariant**: missing evidence is never success, and cancelled/failed evidence is
terminal for the workflow run.

## Entity: Product-version guard input

| Field | Source | Rules |
|---|---|---|
| `eventName` | GitHub Actions event | Relevant events are `pull_request` and `push` |
| `baseVersion` | root `package.json` at PR base | Compared as a parsed string value, not file text |
| `headVersion` | root `package.json` at PR head/pushed commit | Compared as a parsed string value |
| `prAuthor` | pull-request user login | Must be `componode-release-prep[bot]` when version changes in a PR |
| `headRef` | pull-request head branch | Must be exactly `chore/version-v{headVersion}` when version changes in a PR |

Transitions:

| Condition | Result |
|---|---|
| `baseVersion == headVersion` | pass |
| PR changes version with correct app author and branch shape | pass |
| PR changes version with any other author or branch shape | fail |
| push event | pass; preventive authorization already happened in PR validation |
| malformed or missing product version | fail |

## Entity: Release metadata input

A changeset file has YAML-like frontmatter followed by release notes. Only the
frontmatter package keys are relevant to this contract.

Valid active changeset:

```text
---
"componode": patch
---

Human-readable release note.
```

Rules:

- zero active changesets is valid at PR validation time; release preparation
  creates the maintainer-selected fallback when appropriate
- every active changeset must name exactly `componode`
- the bump must be one of `major`, `minor`, `patch`
- no active changeset may name `@componode/*`, including in combination with
  `componode`

## Entity: Computed product version

| Field | Source | Rules |
|---|---|---|
| `beforeVersion` | clean `HEAD` root `package.json` | Baseline before `pnpm changeset version` |
| `afterVersion` | dirty working-tree root `package.json` | Must be valid semver and strictly higher than `beforeVersion` |
| `subpackageFilesChanged` | `git diff --name-only` | No `packages/*/package.json` or `packages/*/CHANGELOG.md` may change |

## Entity: Release artifact set

| Field | Rules |
|---|---|
| `candidateDigests` | One digest per platform produced by native per-architecture builds; no release tags |
| `manifestDigest` | Digest of the final multi-platform image index composed from the exact candidate digests |
| `imageTags` | Version tag, plus `latest` only when this is the highest stable release |
| `tarball` | `componode-{version}-image-amd64.tar.gz`, containing the amd64 image |
| `provenance` | Attestation for `manifestDigest` |
| `gitTag` | Annotated protected `vX.Y.Z` tag at the approved commit |
| `githubRelease` | Release for the same tag, notes, and tarball |

Ordering invariant:

```text
candidate build digests
  -> final image manifest under a non-release staging reference
  -> smoke test of exact image digest/reference
  -> protected git tag creation/push
  -> version/latest image-reference publication for the same digest
  -> provenance attestation and GitHub Release completion
```

A failure before the smoke-test boundary prevents release image-reference,
protected-tag, provenance, and GitHub Release mutations.

## Entity: Manual repair run

A manual repair run starts from an existing immutable tag and resolves the tag
back to its commit. It must evaluate the same release evidence for that exact
SHA. If the tag already exists, the run never rewrites it; it converges missing
image, provenance, tarball, or GitHub Release artifacts using the same ordering
and immutability rules. The publication job executes smoke/repair automation
from the current workflow run and reads release content from a nested exact-SHA
checkout, so repair of a tag created before the current automation still uses
the supported exact-image contract.
