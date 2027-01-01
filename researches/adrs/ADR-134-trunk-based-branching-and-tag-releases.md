### ADR-134 — Trunk-based branching and tag releases

> **Status:** Ratified (spec 085)
> **Supersedes**: the branching/release operating model introduced by spec 084
> **Amends**: ADR-031 (changesets remain the versioning/changelog mechanism;
> repository release publication is the GHCR/GitHub Release flow defined here,
> not npm publication)

**Context**: Spec 084 established a two-branch model: `develop` was the
integration branch and `main` was the release branch. In practice this
inverted the tooling default, required promotion and back-merge automation,
and made a mutable branch mean “production” even though the actual production
state for self-hosters is the published artifact set. Release approval was
procedural rather than enforced: with zero required PR approvals and AI agents
holding write access, an automated actor could merge a promotion PR and cause a
publish. The release credential was also a long-lived PAT tied to a human
account.

The owner grilled and ratified the replacement on 2026-12-01. The replacement
must preserve the useful parts of the existing system — changesets, version
bumps only at release time, refusal to release on red gates, idempotent
publish, fail-loud inconsistency detection, immutable version numbers, dual
documentation tracks, and a manual re-run path — while removing promotion and
back-merge machinery.

**Decision**:

1. **`main` is the trunk.** It is the repository default branch and the only
   long-lived integration branch. Feature, bugfix, dependency, and release
   preparation PRs target `main`. `main` may carry unreleased work; merging to
   `main` is not a release.
2. **A release is an immutable artifact set, not a branch.** The release is
   the protected `vX.Y.Z` tag, the GHCR image digest, and the GitHub Release
   produced from that tag. A branch is never “production”.
3. **`release/X.Y` branches are exceptional patch lines.** Create one only
   when an older minor line needs a patch that cannot ship from current
   `main`. Branch it from the relevant `vX.Y.0` or latest `vX.Y.*` tag. Delete
   it when that exceptional line reaches end of life.
4. **Latest minor only is supported.** Security and maintenance support cover
   the latest minor release line. Older-line patches are owner-initiated
   exceptions, not a routine parallel-release train.
5. **Hotfixes land on `main` first.** If releasing current `main` would ship
   unacceptable unreleased work, cherry-pick the already-merged fix with
   `git cherry-pick -x` into the appropriate `release/X.Y` branch and release
   the patch there. Forward-port the patch CHANGELOG entry to `main` in a
   small follow-up PR.
6. **Squash-only trunk history.** Pull requests to `main` and `release/**`
   use squash merges. Merge commits and rebases are disabled for repository
   merge UI purposes. The old merge-commit requirement existed only to keep
   `develop` and `main` genealogically linked and is obsolete.
7. **Automation is gated by explicit human acts.** Auto-merge is disabled;
   a human click merges each PR. Required PR approvals remain zero while the
   owner is the sole maintainer, and this must not be represented as
   four-eyes review. Release approval is separate and stronger: the
   `production` GitHub Environment requires owner approval before tag
   creation or publishing.
8. **No tag exists before approval.** The publish workflow creates the
   annotated `vX.Y.Z` tag only inside the approved `production` deployment.
   Manual tags are not part of the release process.
9. **Release credentials are split by privilege boundary.**
   `componode-release-prep` is a least-privilege GitHub App used before
   approval to push version branches and open version PRs
   (`contents:write`, `pull-requests:write`); it is not a tag-ruleset bypass
   actor. `componode-release` is a separate least-privilege GitHub App whose
   private key is scoped only to the `production` environment
   (`contents:write`); it is the sole bypass actor allowed to create
   protected `v*` tags.
10. **Exactly two release-path workflows.** `release.yml` prepares a release
    by validating gates, running `changeset version`, and opening a version
    PR against the same branch. `release-publish.yml` detects a version bump
    landing on `main` or `release/**`, waits for `production` approval,
    creates the tag, builds and publishes the GHCR image with provenance
    attestation, and creates the GitHub Release. Promotion, back-merge, and
    standalone tag/publish chaining workflows are removed.
11. **Release detection is line-aware.** On `main`, compare the declared
    version with the globally highest stable `v*` tag. On `release/X.Y`,
    compare only within that line's `vX.Y.*` tags so an older-line patch is
    not suppressed by a newer minor release.
12. **Documentation tracks follow the artifact model.** Production docs are
    built from the latest `v*` tag; development docs are built from `main`.
13. **`develop` is retired.** After the first successful release through the
    new flow, `develop` is deleted rather than kept as an archive ref. Its
    history remains reachable through `main`.

## Amendment 1 — Legacy production docs footer compatibility patch (spec 090)

Documentation tracks still follow the artifact model: the production build
input remains the latest stable `v*` tag checkout, no mutable trunk
documentation content or navigation may be overlaid, and development
documentation comes from `main`. As a narrow transition exception for release
tags that predate footer-identity rendering,
the documentation workflow may apply a deterministic, idempotent compatibility
patch to the disposable production checkout before building it. The patch is
limited to footer build-identity rendering, uses fail-closed validated public
version/source metadata, never modifies the release tag or backports general
application/docs changes, and must become a no-op once the production tag
natively contains the implementation. This exception exists so currently
published production documentation can truthfully identify the immutable
release it documents; it does not weaken the prohibition on treating mutable
trunk content as the production documentation source.

**Consequences**: `main` becomes the place where integration risk is visible,
while production exposure waits for explicit owner approval. The release path
shrinks from five workflows plus a guard job to two release-path workflows
plus normal CI. Back-merge debt disappears. Because `main` may move without
a version bump, automation must treat “no release pending” as a normal state;
the old fail-loud invariant applies only when a detected release artifact or
version/tag relationship is inconsistent. Dependabot and repository scans
follow the default branch. The migration requires owner-only repository-admin
steps and two GitHub Apps, but removes the long-lived release PAT.

**Amendments to earlier ADRs**: ADR-031's generic statement that merges to
`main` auto-publish packages to npm is superseded for this repository:
changesets still derive versions and CHANGELOG entries, but publication means
the approval-gated tag, GHCR image, provenance attestation, and GitHub
Release defined here.

**Rationale**: Trunk-based development matches the owner's intended mental
model and the behavior of GitHub tooling. Protected tags and image digests
are stronger production identifiers than mutable branches. Environment
protection provides an enforced approval boundary that branch protection and
procedural instructions could not. Splitting GitHub Apps keeps the ability to
open PRs separate from the much more sensitive ability to create protected
tags. Squash merges keep trunk history readable without preserving noisy
review-round commits; speckit artifacts remain in the repository, so design
history is not lost.

**Alternatives considered**:

- **Keep the two-branch model**: rejected because it preserves promotion,
  back-merge, procedural approval, and naming-inversion costs.
- **Rename branches so `main` integrates and a long-lived `release` branch
  represents production**: rejected because it duplicates what immutable tags
  already state and retains long-lived branch drift.
- **Merge commits or rebase merges on the trunk**: rejected. Merge commits
  preserve noisy intermediate commits; rebases preserve noise and lose the PR
  boundary. Squash gives one revertable commit per PR.
- **One release GitHub App**: rejected because pre-approval PR creation and
  post-approval protected-tag creation have different privilege boundaries.
- **GitHub Releases as the only changelog for patch lines**: rejected because
  `main`'s CHANGELOG would omit published versions.

---

**Amended by ADR-140**: publication requires green checks on the exact
version-bump commit, builds and smoke-tests before tagging, and every
changeset names `componode`.
