---
title: Branching & releasing
description: Trunk-based development on main, immutable tag releases, approval-gated publication, exceptional patch lines, and cutover operations.
---

# Branching & releasing

Componode uses trunk-based development:

```text
feature/* ──squash PR──▶ main ──version PR──▶ main ──production approval──▶ vX.Y.Z tag + artifacts
                              │
                              └── exceptional fix ──cherry-pick PR──▶ release/X.Y ──patch release
```

A **release** is the immutable artifact set: a protected annotated `vX.Y.Z`
tag, the GHCR image digest built from that tag's commit, its provenance
attestation, and the GitHub Release. A branch is never “production.”
`release/X.Y` is an exceptional maintenance/patch line, not a standing release
branch.

## Branches

- **`main`** is the only integration branch and the repository default.
  Every feature, bugfix, documentation change, dependency update, and hotfix
  PR targets `main` unless it is an explicit patch-line cherry-pick.
- **`main` is always releasable intent, not already-production.** Work may be
  merged before release; it becomes production only through an approved tag
  release.
- **`release/X.Y`** exists only when a critical patch cannot wait for the next
  normal release from `main`. It is created from the latest `vX.Y.*` tag and
  deleted after the patch line is no longer needed.
- **No `develop` branch** exists in the target model. After cutover, old
  `develop` history remains reachable through `main`.

## Merge and review controls

- Pull requests are required for `main` and `release/X.Y`.
- Squash is the only merge method. Merge-commit and rebase merging are disabled
  because there is no longer a second long-lived branch whose genealogy must be
  preserved.
- Auto-merge is disabled repository-wide. A human must click merge.
- Required approving reviews are zero while the repository has only one human
  maintainer. This is not four-eyes review; the practical controls are required
  checks, branch protection, human merge action, and production approval.

## CI gate topology

`check` remains the stable required correctness gate for pull requests and
protected branches. Its internal implementation fans out into static/build/docs
validation, workspace unit tests, and backend integration shards; shard-specific
job names are not branch-protection contracts and must not replace the aggregate
`check` context. The backend shard count is centralized in
`.github/ci/backend-integration-shards.json` so tuning remains a reviewed
repository change. The separate `e2e` gate remains one stable required aggregate context. Internally
it fans out into centralized `chromium-desktop` shards and a separate
Firefox/WebKit `@smoke` lane; shard- and lane-specific job names are not
branch-protection contracts and must not replace aggregate `e2e`. The desktop
shard count is centralized in `.github/ci/playwright-desktop-shards.json`.
Every browser lane boots its own isolated Compose workload, builds the locally
defined workload images with Docker Buildx Bake, and consumes those
runner-local images only after verifying every expected tag exists. Each image
imports and exports a distinct GitHub Actions Docker-layer cache scope. Cache
export problems are non-blocking optimization failures; a cold cache must still
produce the same complete test execution. Lane image-build, total-lane, and
aggregate timing evidence is report-only and never a wall-clock correctness
gate. Aggregate `e2e` runs after all required lanes and fails closed if any
required lane fails, is cancelled, or is unexpectedly skipped. Browser projects
remain `chromium-desktop` plus the `@smoke` Firefox and WebKit projects, with
responsive coverage in explicit viewport-resizing desktop tests rather than a
broad narrow project.

Recurring-maintenance automation is deliberately bounded. Every job in
`ci.yml` has an explicit 15-minute timeout (release workflows use their own
longer bounds), and backend integration lanes pull the exact
Testcontainers PostgreSQL image before tests start. Within each backend Vitest
invocation, one scratch database is migrated and copied into a protected
template. Individual helper calls receive isolated disposable database
clones; this is an execution-speed implementation detail, not a reduction
in inventory, retries, shard count, or required-check coverage. Production
dependency audit remains unconditional for non-PR validation, but ordinary pull requests
run it only when dependency metadata changed; a separate daily trunk audit
preserves time-based advisory detection. Desktop lanes distribute Playwright
spec files through a deterministic line-weighted file assignment rather than
Playwright's contiguous built-in shard ordering. The workload builds one
shared mock-services image and uses four reusable cache identities (`app`,
`agent`, `mocks`, `runner`); every lane reads cache, while only desktop shard
1 on a `main` push writes cache. Lane teardown uses a zero stop timeout for
the disposable Compose workload. Documentation builds are path-scoped and
skip discarded output work when a pre-release trunk deployment is impossible;
Scorecard pushes are limited to the default branch because publication only
works there.

Change classification is report-only evidence, not enforcement. `ci-config`
classifies pull-request paths as `inert` (research/specification/agent-control
surfaces), `docs` (documentation surfaces), or `full` (anything unmatched or
uncertain). Non-pull-request validation is always `full`/not-applicable. The
classifier is extracted from the base branch so a pull request cannot redefine
its own result; when the base-branch classifier cannot be extracted or exits
before producing usable classification evidence, bootstrap evidence is constant
`full` with `base-unavailable` provenance. In steady state the constant
bootstrap writer is also extracted from the base branch when available; the
checkout writer is only the documented first-implementation fallback. Aggregate
`check` and `e2e` jobs copy the prediction into `change-skipping-evidence-*`
artifacts after normal fail-closed evaluation. Change classification skips no
validation work; every lane that ran before this feature still runs under the
same pre-existing dependency-audit and event rules. These artifacts exist only
to support the future 30-PR enforcement review and never change required check
names, matrices, step conditions, or local quality gates.

CI timing summaries and JSON artifacts are measurement evidence only; they never
fail a pull request because a wall-clock budget was exceeded. Superseded
pull-request runs for the same pull request may cancel, but push runs on `main`
and `release/X.Y` are authoritative branch-head evidence and are never cancelled
by CI concurrency control.

## Normal release flow

1. A maintainer runs **Actions → Release** for `main`.
2. The workflow refuses to prepare a release unless the required checks on the
   branch head are green.
3. It consumes unreleased changesets and derives the next version. If no
   changesets exist, it creates the fallback bump selected by the maintainer.
   Release-versioning changesets must name the root product package
   `"componode"`; sub-package-only or mixed product/sub-package changesets are
   rejected because private implementation packages are not independently
   versioned release artifacts. Pick the bump level (`patch`/`minor`/`major`)
   from the batch's product impact.
4. It opens exactly one same-branch `chore(release): vX.Y.Z` PR using the
   least-privilege `componode-release-prep` GitHub App. It does not poll,
   auto-merge, merge, or promote anything.
5. A human reviews and squash-merges the version PR after checks pass.
6. **Release Publish** detects the exact authorized version-bump commit,
   verifies the required `check`, `e2e`, and both static-analysis lanes on
   that exact SHA, and only then waits for the `production` environment
   approval.
7. Before approval, native amd64 and arm64 candidate images are built from the
   exact commit and pushed by digest only. After approval, the publish job
   composes the final multi-platform image manifest and smoke-tests that exact
   image.
8. Only after the exact-image smoke test passes, the publish job uses the
   separate `componode-release` GitHub App to create the protected annotated
   tag at the approved commit. It then attaches build provenance and creates
   or updates the GitHub Release and amd64-labeled image artifact. Re-runs for
   the same tag are idempotent repair operations.

The `production` approval is an anti-automation control. It prevents workflow
or agent automation from publishing without a deliberate owner action; it is
not independent four-eyes review while there is only one maintainer. The full
release-safety topology, manual repair behavior, artifact meanings, and
rollback procedure are documented in [Release process](release.md); this page
defines branch ownership rather than duplicating those operational details.

## Hotfixes and patch lines

Critical fixes merge to `main` first. Releasing directly from `main` is the
default. Create `release/X.Y` only when `main` contains unreleased work that
must not ship:

1. Merge the fix to `main` with a changeset.
2. Create `release/X.Y` from the latest `vX.Y.*` tag.
3. Because GitHub loads workflows from the pushed branch, cherry-pick the
   trunk-release migration merge commit (or otherwise apply the current
   `.github/workflows/` release automation) onto `release/X.Y` before using
   the patch line. Old release tags predate this automation.
4. Cherry-pick the fix with `git cherry-pick -x` into a PR targeting
   `release/X.Y`.
5. Run the Release workflow for `release/X.Y`; its version comparison considers
   only `vX.Y.*` tags.
6. Merge the patch version PR and approve production publication.
7. Forward-port the patch CHANGELOG entry back to `main` in a small follow-up
   PR so trunk history does not omit the published patch.

Do not create standing hotfix branches and do not back-merge entire release
branches into `main`.

## Repository automation and credentials

Two GitHub Apps separate pre-approval and post-approval authority:

- `componode-release-prep`: repository variable/secret; `contents:write` and
  `pull-requests:write`; creates version branches/PRs. It is not a tag-ruleset
  bypass actor.
- `componode-release`: private key only in the `production` environment;
  `contents:write`; the only tag-ruleset bypass actor; used only after owner
  approval.

The protected `v*` tag ruleset forbids manual tag creation, update, and
deletion. Tags are never created manually.

## Documentation tracks

GitHub Pages publishes two tracks in one site artifact:

| Path | Meaning | Source |
| ---- | ------- | ------ |
| `/componode/` | Production documentation | Latest stable `v*` tag |
| `/componode/dev/` | Development documentation | `main` |

Each generated track carries build identity in the documentation footer. The
production track identifies the released application and immutable source tag
as `Production documentation • Componode vX.Y.Z • source vX.Y.Z`; the workflow
fails before deployment if the tag checkout's `package.json` version does not
match the resolved release tag. The development track identifies the declared
version plus exact trunk provenance as
`Development documentation • declared app vX.Y.Z • source main@<sha12>`, where
the revision is read from the `main` documentation checkout rather than the
workflow event SHA. Contributor builds without publishing metadata are labeled
`Local documentation build` so they cannot be mistaken for either public track.

Release tags created before footer-identity support cannot contain the native
rendering code. For those legacy tags only, the docs workflow applies a narrow
idempotent patch to the disposable production checkout before building it: the
Markdown content and release-era documentation configuration remain from the
tag, while the footer rendering needed to expose the already validated release
version/source identity is added consistently to the generated static site.

## Owner cutover and operations

`scripts/trunk-branch-settings.sh` is the idempotent owner-run settings script.
It configures:

- default branch `main`
- squash-only merging
- auto-merge disabled
- active rulesets for `main`, `release/*`, and protected `v*` tags
- removal of legacy branch-protection API settings in favor of rulesets
- the `componode-release` app as the sole tag-protection bypass actor

The script never handles GitHub App private keys. Owner credential setup,
cutover sequencing, positive/negative validation, Dependabot cleanup, token
revocation, `develop` deletion, and rollback are in
`specs/085-trunk-based-releases/quickstart.md`.

## Recovery

- **Release preparation fails before mutation**: fix the reported gate or
  version state and re-run it; preparation is safe to repeat.
- **Version PR is wrong**: close it unmerged, fix forward on `main`, and run
  release preparation again. No tag or production artifact exists yet.
- **Publication fails after approval but before tag creation**: re-run the
  same workflow or reject/cancel the deployment; no production artifact exists.
- **Publication fails after tag creation**: use **Release Publish → Run
  workflow** with the existing tag. The dispatch path verifies the tag and
  republishes missing artifacts idempotently; it never moves a tag.
- **Tag points at the wrong commit**: publication fails loudly. Do not delete
  or overwrite the tag silently; treat it as a release-integrity incident.
- **Accidental non-version merge to `main`**: publication completes as an
  explicit no-op when no version bump is pending.

## Cutover rollback

Before the migration PR is merged on `main`, rollback is closing the migration
PR and restoring prior repository settings. After it is merged, revert it
through a normal PR before deleting `develop` or revoking legacy credentials.
Deleting `develop` is the point of no convenient return, though its commits
remain reachable through `main`.
