# Quickstart: Trunk Cutover and Validation Runbook

**Feature**: `085-trunk-based-releases`
**Audience**: repository owner/admin
**Date**: 2026-12-01

This runbook proves the trunk release model end to end. It intentionally
separates what the migration PR provides from what only the owner can do.
Never paste private keys into chat, issues, logs, or files in the repository.

## Prerequisites

- Migration PR `085-trunk-based-releases` is open against `develop`. It may not have checks yet because the migration intentionally moves PR triggers to `main`/`release/**`; required green validation happens after retargeting to `main`.
- You have repository admin access.
- `gh` CLI is authenticated as the owner/admin.
- Merges are frozen: no contributor or agent merges anything during cutover.
- You understand that the migration PR is intentionally **not merged** before
  the branch cutover.

## Phase 0 — owner credential and environment setup

Perform these steps before running the settings script.

A guided local helper for this credential surface is available at
`specs/085-trunk-based-releases/owner-setup-wizard.sh`. Run it in Git Bash
from the repository. It never prints private-key contents; it only accepts
local PEM file paths and pipes those files directly into the correct GitHub
secret stores. The manual steps below remain the authoritative reference.

### 1. Create the release-preparation GitHub App

Create a GitHub App named `componode-release-prep`:

- Repository permissions:
  - Contents: write
  - Pull requests: write
  - Metadata: read
- Install it only on `Componode/componode`.
- Generate a private key.

Store on the repository:

- Variable `RELEASE_PREP_APP_ID` = the app ID
- Secret `RELEASE_PREP_APP_PRIVATE_KEY` = the private key

This app is allowed to open version branches/PRs. It is **not** a tag-ruleset
bypass actor.

### 2. Create the tag-capable release GitHub App

Create a second GitHub App named `componode-release`:

- Repository permissions:
  - Contents: write
  - Metadata: read
- Install it only on `Componode/componode`.
- Generate a private key.

Store:

- Variable `RELEASE_APP_ID` = the app ID (repository variable is fine)
- Secret `RELEASE_APP_PRIVATE_KEY` = the private key **only in the
  `production` environment**, not as a repository secret

This app becomes the only tag-ruleset bypass actor.

### 3. Create the `production` environment

In repository settings → Environments, create `production`:

- Required reviewer: the owner
- Prevent self-review: off for now because the owner is the only maintainer
- Allow administrators to bypass: off
- Deployment branches/tags:
  - `main`
  - `release/*`
  - `v*` (for manual publish repair runs, if used)
- Add environment secret `RELEASE_APP_PRIVATE_KEY`

Interpretation: this approval is an anti-automation control, not four-eyes
review, while there is only one maintainer.

## Phase 1 — branch cutover

### 4. Re-check ancestry

```bash
git fetch origin --tags --prune
git merge-base --is-ancestor origin/main origin/develop && echo OK
git rev-list --count origin/main..origin/develop
```

If `main` has commits not present on `develop`, stop. Reconcile before
continuing.

### 5. Fast-forward `main` to `develop`

```bash
git push origin origin/develop:main
```

This is a fast-forward, not a merge commit. Afterward, all unreleased work is
simply trunk state; it does not publish until a future approved release.

### 6. Apply trunk repository settings

From a checkout of the migration PR branch:

```bash
export RELEASE_APP_ID=<numeric-componode-release-app-id>
scripts/trunk-branch-settings.sh Componode/componode
```

Expected settings:

- default branch: `main`
- squash only; merge commit/rebase disabled
- auto-merge disabled
- active `main` ruleset
- active `release/**` ruleset
- active protected `v*` tag ruleset
- legacy branch protection on `main` is removed in favor of rulesets
- only `componode-release` bypasses tag rules
- `github-pages` accepts deployments from branch `main` and tags matching `v*`

### 7. Retarget and merge the migration PR

1. Retarget PR `085-trunk-based-releases` from `develop` to `main`.
2. Confirm required checks still run and pass.
3. Merge it manually with squash.

Because trunk `main` may carry unreleased work, this merge does not need a
version bump and must not publish anything.

## Phase 2 — cleanup of stale automation surface

### 8. Close stale Dependabot PRs

Close the Dependabot PRs that still target `develop`. Do not retarget them;
their branch names embed the old target. Dependabot recreates clean PRs after
the updated configuration is on `main`.

Expected: new dependency PRs target `main`.

## Phase 3 — positive release validation

### 9. Prepare the next release

Actions → **Release** → Run workflow:

- branch: `main`
- bump: any value (used only if no changesets exist)

Expected:

1. The workflow verifies green checks on `main`.
2. It derives the next version from accumulated changesets, or uses the
   fallback bump when no changesets exist.
3. It opens a version PR targeting `main`.
4. It does not poll or merge that PR.

### 10. Merge the version PR

Review the version PR and merge it manually with squash after checks pass.

Expected immediately after merge:

- release publication starts or waits in detection
- no `v*` tag exists yet
- no image or GitHub Release exists yet
- a `production` deployment approval is pending

### 11. Approve production publication

Approve the `production` deployment.

Expected after approval:

- protected annotated tag `vX.Y.Z` exists at the approved commit
- GHCR image exists for the version with a digest
- `latest` moves only if this is the highest stable release
- provenance attestation exists for the image digest
- GitHub Release exists with notes/assets
- production docs eventually reflect the released tag
- dev docs continue to reflect `main`

## Phase 4 — negative validation

### N1 — manual tag rejection

Attempt to push a test tag manually:

```bash
git tag v9.9.9-test HEAD
git push origin v9.9.9-test
```

Expected: rejected by the protected tag ruleset. Delete the local test tag;
do not bypass protection.

### N2 — unapproved deployment has no tag capability

Start or inspect a production deployment but do not approve it.

Expected:

- no tag appears
- the job cannot read `RELEASE_APP_PRIVATE_KEY`
- no image or GitHub Release is created

Then cancel/reject the deployment.

### N3 — merge methods and auto-merge

Open or inspect a test PR to `main`.

Expected:

- squash is the only merge method
- auto-merge cannot be enabled
- merge cannot proceed while required checks fail

Close the test PR without merging if it was only a validation fixture.

### N4 — non-release trunk merge

Merge a normal non-versioning PR to `main`.

Expected: release-publish either does not run meaningfully or completes with
an explicit “no release pending” no-op. No failure, tag, image, or release is
produced.

### N5 — patch-line version comparison

Use a fork or carefully controlled test branch for this validation unless a
real patch is needed:

1. Create `release/X.Y` from tag `vX.Y.0` or latest `vX.Y.*`.
2. Cherry-pick the merged trunk-release migration commit (or otherwise apply
   the current `.github/workflows/` release automation) onto the patch branch;
   old release tags do not contain it, and GitHub loads workflows from the
   pushed branch.
3. Simulate declared version `X.Y.(Z+1)` while a newer `vX.(Y+1).0` tag exists.
4. Run detection.

Expected: the patch line compares against `vX.Y.*` only and still detects the
patch release.

## Phase 5 — final cleanup

Only after one successful end-to-end release and passing negative tests:

1. Revoke the legacy `RELEASE_TOKEN` PAT at the token provider.
2. Delete repository secret `RELEASE_TOKEN`.
3. Delete remote branch `develop`.

`develop` is not an archive ref; its commits remain reachable through `main`.

## Rollback

### Before merging the migration PR on `main`

1. Close the migration PR.
2. Restore default branch to `develop`.
3. If settings were already applied, re-run the old
   `scripts/cutover-branch-settings.sh` from the pre-migration tree or manually
   restore the prior settings.

No application history needs rewriting; after the fast-forward, `main` and
`develop` are the same commit.

### After merging the migration PR but before final cleanup

1. Revert the migration PR with a normal PR.
2. Restore the prior branch protection/default-branch settings.
3. Do not delete `develop` or revoke `RELEASE_TOKEN` until rollback is
   complete.

### After `develop` deletion

This is a policy rollback, not data recovery. Recreate `develop` from the
same reachable commit on `main` if absolutely necessary, then restore the old
settings and workflows by reverting the migration.

## Troubleshooting

| Symptom | Likely cause | Action |
|---------|--------------|--------|
| Release preparation cannot create a PR | Missing prep app installation, ID, key, or permissions | Check app installation and repository variable/secret names |
| Version PR has no checks | It was not created with the app token | Recreate using `componode-release-prep` or close/reopen only as a temporary diagnostic |
| Publish waits indefinitely | `production` approval missing | Approve or reject the deployment |
| Publish cannot create tag | Missing release app key, wrong app permissions, tag ruleset bypass absent/misconfigured | Verify environment secret, app installation, and bypass actor ID |
| Publish says no release pending after version PR | Detection compared the wrong tag line or tag already exists | Inspect declared version and applicable `v*` tags |
| Docs production does not update | Latest tag resolution or Pages workflow failure | Inspect docs workflow run; re-run after correcting the cause |
