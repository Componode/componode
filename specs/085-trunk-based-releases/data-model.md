# Data Model: Trunk-Based Branching and Tag Releases

**Feature**: `085-trunk-based-releases`
**Date**: 2026-12-01

This feature introduces no database tables or application entities. Its
“model” is the set of repository/process objects, their states, and the
invariants automation must preserve.

## Process entities

### Trunk branch (`main`)

**Represents**: the single long-lived integration line.

**Attributes**:

- Default branch: yes
- Direct pushes: forbidden
- Force pushes: forbidden
- Deletion: forbidden
- Pull request required: yes
- Required checks: full gate set
- Required approvals: `0` while the owner is the sole maintainer
- Allowed merge methods: `squash` only
- Auto-merge: disabled
- Release meaning: none — may contain unreleased work

**Invariant**: every ordinary change reaches the repository through a pull
request to `main` (or, for exceptional patch work, through a patch-line PR
plus trunk-first lineage).

### Patch line (`release/X.Y`)

**Represents**: an exceptional short-lived branch for patching one older minor
release line.

**Attributes**:

- Created from: a `vX.Y.*` tag
- Lifetime: created on demand; deleted when the exceptional line is retired
- Protection: same PR/check/squash/no-force-push/no-delete rules as `main`
- Version comparison scope: only `vX.Y.*` tags

**State transitions**:

```text
absent
  → active (created from a released tag when a patch cannot ship from main)
  → release-pending (version PR merged; awaiting production approval)
  → released (patch tag/artifacts published)
  → retired/deleted (line no longer exceptional or support ended)
```

**Invariants**:

- A patch-line fix must already exist on `main` before cherry-pick unless the
  owner explicitly handles an extraordinary rollback/recovery case manually.
- Patch-line detection must never compare against a newer minor line's tags.

### Version preparation pull request

**Represents**: the human-reviewed unit that consumes accumulated changesets
and declares the next version.

**Attributes**:

- Source branch: `chore/version-vX.Y.Z`
- Target branch: same branch being released (`main` or `release/X.Y`)
- Created by: `componode-release-prep`
- Merge: manual human squash merge after gates; never auto-merge

**State transitions**:

```text
absent → open → checks pending → checks green → manually merged
                   ↘ checks failed → repaired or superseded
```

**Invariants**:

- At most one open version PR should exist for a target branch and version.
- Automation does not poll or merge it.

### Protected release tag (`vX.Y.Z`)

**Represents**: the immutable version identity in the release artifact set.

**Attributes**:

- Format: strict stable semver `vMAJOR.MINOR.PATCH` for ordinary releases
- Creation: only by `componode-release` inside approved production deployment
- Update/delete: forbidden for all actors except the same bypassing release
  app where platform recovery requires it
- Timing: never exists before owner approval

**Invariant**: the tagged commit's declared `package.json` version equals the
tag version without the leading `v`.

### Release artifact set

**Represents**: the actual production state consumed by self-hosters.

**Attributes**:

- Protected tag
- GHCR image digest and version tag
- `latest` image tag moved only for globally highest stable release
- GitHub Release notes
- Provenance attestation bound to the image digest
- Optional image tarball asset, preserving current behavior

**Invariant**: all artifacts derive from the same approved commit/version.

### Production approval

**Represents**: the owner's explicit anti-automation release decision.

**Attributes**:

- GitHub Environment: `production`
- Required reviewer: owner
- Admin bypass: off
- Deployment refs: `main`, `release/**`, and `v*` for manual re-run support
- Secret boundary: contains `RELEASE_APP_PRIVATE_KEY` only, never the prep
  app's private key

**Invariant**: unapproved jobs cannot read the tag-capable credential and
cannot create tags.

### Release automation identities

#### `componode-release-prep`

- Purpose: create version branches and pull requests before approval
- Secret scope: repository secret `RELEASE_PREP_APP_PRIVATE_KEY`
- Variable: `RELEASE_PREP_APP_ID`
- Permissions: `contents:write`, `pull-requests:write`, `metadata:read`
- Tag-ruleset bypass: no

#### `componode-release`

- Purpose: create protected tags after approval
- Secret scope: environment secret `RELEASE_APP_PRIVATE_KEY` in `production`
- Variable: `RELEASE_APP_ID`
- Permission: `contents:write`, `metadata:read`
- Tag-ruleset bypass: yes, sole bypass actor

### Documentation tracks

**Production track** (`/componode/`):

- Source: latest stable `v*` tag
- Meaning: documentation for the current released artifact

**Development track** (`/componode/dev/`):

- Source: `main`
- Meaning: non-production documentation for unreleased trunk state

**Invariant**: both tracks deploy as one combined GitHub Pages artifact; one
track must not clobber the other.

## Repository settings invariants

| Setting | Required state |
|---------|----------------|
| Default branch | `main` |
| Squash merge | enabled |
| Merge commit | disabled |
| Rebase merge | disabled |
| Auto-merge | disabled |
| Delete branch on merge | may remain enabled |
| `main` ruleset | active |
| `release/**` ruleset | active |
| `v*` tag ruleset | active |
| Legacy `develop` ruleset | removed or disabled after branch deletion |

## Consistency rules

1. `main` may move without a version increase; this is normal and produces no
   release automation failure.
2. If `package.json` version is ahead of the applicable line's highest tag,
   exactly one publication flow may run for that version at a time.
3. If the exact `v${version}` tag already exists, push-triggered publication
   is a no-op; dispatch-triggered publication may be an idempotent artifact
   repair/re-run.
4. If declared version is lower than the highest applicable tag, fail loudly
   as an inconsistent branch state.
5. On `release/X.Y`, tags outside `vX.Y.*` must not affect detection.
6. Publish re-runs must converge: existing tag, image, release, or assets are
   verified/reused where safe rather than treated as fatal duplicates.
7. Any inconsistency in tag shape, declared version, or artifact state must
   fail with a clear operational error and no secret output.
