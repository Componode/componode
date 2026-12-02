---
title: Release process
description: Changesets and the two-workflow trunk release process.
---

# Releasing Componode

Componode uses [changesets](https://github.com/changesets/changesets) and two
GitHub Actions workflows for versioned releases.

## Adding a changeset

Every user-facing change should have a changeset. Run:

```bash
pnpm changeset
```

Select the `componode` package and choose the semver impact:

- `major` — breaking changes
- `minor` — new features
- `patch` — bug fixes or small improvements

Write a human-readable summary. Commit the generated `.changeset/*.md` file with
the code change. Changesets are compared against `main`.

## Preparing a release

A maintainer starts **Actions → Release** manually and selects:

- `branch`: normally `main`; exceptionally a `release/X.Y` patch line
- `bump`: fallback used only when no unreleased changesets exist

The workflow:

1. Validates that the branch is `main` or `release/X.Y`.
2. Verifies required checks on the branch head are green.
3. Consumes unreleased changesets and derives the version bump.
4. Creates `chore/version-vX.Y.Z` and opens a same-branch version PR through
   the `componode-release-prep` GitHub App.

The preparation workflow does not poll checks, auto-merge, merge, promote,
tag, or publish. A human merges the version PR manually with squash after its
checks pass.

## Publishing a release

After the version PR lands, **Release Publish** detects that `package.json` is
ahead of the applicable highest stable tag:

- `main` compares against the highest global stable `v*` tag
- `release/X.Y` compares only within `vX.Y.*`

Publication waits for approval of the `production` environment. After approval
the job:

1. Creates the protected annotated `vX.Y.Z` tag at the approved commit through
   the `componode-release` GitHub App.
2. Builds and pushes the multi-platform GHCR container image.
3. Attaches build-provenance attestation to the image digest.
4. Creates or updates the GitHub Release and uploads the image tarball.

No tag, image, or GitHub Release exists before owner approval.

## Release artifacts

Each release produces:

- An immutable protected `vX.Y.Z` tag.
- A GHCR image tagged with the version, plus `latest` only when it is the
  highest stable release.
- A build-provenance attestation for the image digest.
- A GitHub Release with notes and the image tarball.
- An updated `CHANGELOG.md` from the version PR.

## Repair and edge cases

- **No changesets**: the maintainer-selected fallback `bump` creates a release
  changeset.
- **Required checks are not green**: preparation fails before mutation.
- **Non-version merge to `main`**: publication is an explicit no-op.
- **Version PR merged before the tag exists**: the Docs workflow skips the
  pre-release `main` deployment when the declared version is ahead of the
  latest production tag. Otherwise the tag-triggered docs deployment would use
  the same commit SHA as the earlier deployment, and GitHub Pages can keep
  serving the stale first artifact. The approved tag deployment publishes both
  production and development docs.
- **Publication fails partway**: run **Release Publish** manually with the
  existing tag. The repair path is idempotent and verifies that the tag matches
  the expected commit/version.
- **Patch release cannot wait for trunk work**: use the exceptional
  `release/X.Y` flow in [Branching & releasing](branching-and-releasing.md).
- **Manual tags**: never create them. The `v*` tag ruleset blocks manual tag
  creation outside the release app.

## Versioning

Componode follows [Semantic Versioning](https://semver.org/). The version is
managed in the root `package.json`; release automation updates it through
changesets only.
