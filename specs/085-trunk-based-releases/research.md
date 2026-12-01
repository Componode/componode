# Research: Trunk-Based Branching and Tag Releases

**Date**: 2026-12-01
**Feature**: `085-trunk-based-releases`
**Primary inputs**: `researches/branch-release-strategy_research.md`, ADR-134,
two owner grilling sessions on 2026-12-01, live repository/API verification.

## Decision log

### Decision: Replace the two-branch model with trunk + immutable release artifacts

**Chosen**: `main` is the only long-lived integration branch. A release is the
immutable artifact set — protected `vX.Y.Z` tag, GHCR image digest, and GitHub
Release — never a branch. `release/X.Y` branches exist only as exceptional
patch lines.

**Rationale**: The old model inverted GitHub tooling defaults, required
promotion/back-merge automation, made release approval procedural, and treated
a mutable branch as production. Tags and image digests are the durable release
state self-hosters actually consume.

**Alternatives considered**: keep the current model; rename branches while
keeping a long-lived production branch. Both were rejected in the research
because they preserve drift and procedural control gaps.

### Decision: Squash-only pull requests, auto-merge disabled, zero required reviews for now

**Chosen**: squash is the only allowed merge method on `main` and
`release/**`; merge commits and rebases are disabled; auto-merge is disabled;
required approving reviews remain zero while the owner is the sole maintainer.

**Rationale**: Squash gives one revertable PR boundary without review-round
noise. The old merge-commit requirement existed only for `develop`/`main`
genealogy. Auto-merge is not needed and weakens the human merge checkpoint.
A mandatory approval would be false four-eyes review with only one maintainer.

**Alternatives considered**: merge commits (noisy, obsolete), rebase (loses PR
boundary), keeping auto-merge (convenient but weakens anti-automation posture).

### Decision: Latest minor only is supported

**Chosen**: `SECURITY.md` states that only the latest minor release line is
routinely supported. Older-line patches are exceptional owner-initiated events
through `release/X.Y`.

**Rationale**: The project has one maintainer; routine parallel support trains
would recreate multi-branch complexity.

**Alternatives considered**: routine multiple-minor support (too costly), no
patch-line mechanism at all (too brittle for critical self-hosted fixes).

### Decision: Hotfixes merge to `main` first

**Chosen**: every fix lands on `main` first. If current `main` cannot ship,
cherry-pick the merged fix with `git cherry-pick -x` to the relevant
`release/X.Y` branch. Forward-port patch CHANGELOG entries to `main`.

**Rationale**: Preserves one canonical integration history and avoids
back-merge debt while keeping emergency patch lines possible.

**Alternatives considered**: release-branch-first hotfixes (recreates divergence
and back-merges), GitHub Releases as the only patch record (leaves `main`'s
CHANGELOG incomplete).

### Decision: Production approval happens before tag creation

**Chosen**: no `v*` tag exists before owner approval of the `production`
environment. Manual tag creation is not part of the process. The approved job
then creates tag, image, release notes, and provenance from the same commit.

**Rationale**: If tags can exist before approval, downstream consumers or
automation may treat unapproved state as released.

**Alternatives considered**: tag before approval and gate only publish
(rejected because protected tags are themselves production state).

### Decision: Split release credentials into two GitHub Apps

**Chosen**:

- `componode-release-prep`: repository-scoped secret, `contents:write` +
  `pull-requests:write`, opens version branches/PRs, never a tag-ruleset
  bypass actor.
- `componode-release`: private key only in the `production` environment,
  `contents:write`, sole bypass actor allowed to create protected `v*` tags.

**Rationale**: Release preparation needs an app token before approval so the
version PR triggers CI. Tag creation must not be possible before approval.
One shared key cannot satisfy both boundaries without either weakening the
tag control or requiring approval merely to prepare a release PR.

**Alternatives considered**: one repository-scoped app key (too much pre-
approval privilege); one environment-scoped app key for both jobs (forces an
unhelpful approval before preparation); long-lived PAT (current problem).

### Decision: Exactly two release-path workflows

**Chosen**:

1. `release.yml` prepares a same-branch version PR.
2. `release-publish.yml` detects a version increase, waits for production
   approval, creates the tag, and publishes artifacts.

Delete or fold `promote.yml`, `backmerge.yml`, old `tag.yml`, and old
`publish.yml`. Remove `main-guard` from CI.

**Rationale**: Fewer moving parts remove polling, token-trigger workarounds,
and promotion/back-merge failure modes.

**Alternatives considered**: reusable publish workflow called by tag workflow
(still an extra workflow surface); preserving standalone publish chaining
(unnecessary once approval/tag/publish are one trusted job).

### Decision: Release detection is line-aware and no-bump is normal

**Chosen**: on `main`, compare `package.json` version with the globally
highest stable `v*` tag. On `release/X.Y`, compare only against `vX.Y.*`.
A merge without a version increase is normal and must not fail. Version/tag
inconsistencies still fail loudly.

**Rationale**: Trunk branches intentionally carry unreleased work. Older-line
patch releases must not be suppressed by newer minor tags.

**Alternatives considered**: preserving spec-084's “every merge to main is a
release” invariant (contradicts trunk model); global-highest comparison for
patch lines (breaks older-line patches).

### Decision: Production docs follow latest release tag

**Chosen**: `/componode/` builds from the latest `v*` tag; `/componode/dev/`
builds from `main`. Trigger docs publishing on pushes to `main` and `v*` tag
creation while retaining the combined whole-site Pages artifact.

**Rationale**: Production documentation should describe the artifact users can
install, not unreleased trunk behavior.

**Alternatives considered**: production docs from `main` (documents unreleased
behavior), independent Pages deployments (not possible with one whole-site
Pages artifact).

### Decision: Close stale Dependabot PRs after cutover

**Chosen**: close the 13 open `develop`-targeted Dependabot PRs and let
Dependabot recreate clean PRs against `main` after config changes.

**Rationale**: Their branch names embed `/develop/`; retargeting preserves
cosmetic and operational confusion.

**Alternatives considered**: manually retarget all existing PRs.

## Verified implementation facts

### Repository baseline re-verified on 2026-12-01

- `origin/HEAD` points to `develop`.
- `origin/main` is an ancestor of `origin/develop`; `develop` is 14 commits
  ahead at `b0da231`.
- Only tag: `v1.0.0`.
- Legacy workflow set still exists: `release.yml`, `promote.yml`, `tag.yml`,
  `publish.yml`, `backmerge.yml`; `main-guard` remains in `ci.yml`.
- Repository secret `RELEASE_TOKEN` exists; no release-app variables exist.
- Only GitHub environment currently present is `github-pages`.
- Only collaborator is `estevanalex` (admin).
- Squash, merge commit, rebase, and auto-merge are enabled repository-wide.
- Three branch rulesets exist but are disabled; `develop` has no legacy branch
  protection and `main` has only partial legacy protection. Therefore the
  migration script must actively create correct active rulesets rather than
  assume current enforcement.
- 13 Dependabot PRs are open against `develop`.

### GitHub Rulesets API facts

- Repository rulesets support `target: branch` and `target: tag` with
  `enforcement: active`.
- `pull_request` rule parameters support `allowed_merge_methods` with
  lowercase values such as `squash`.
- Ruleset ref matching uses `fnmatch`; because `*` does not cross `/`,
  `refs/heads/release/*` targets one-level `release/X.Y` branches.
- Tag rules can restrict creation, update, and deletion. Bypass actors can be
  GitHub Apps with `actor_type: Integration`; the app ID is used as
  `actor_id`.

### GitHub Actions dependency facts

- `actions/create-github-app-token` latest verified release: `v3.4.0`,
  published 2026-11-18, tag SHA
  `f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc`.
- `actions/attest-build-provenance` latest verified release: `v4.2.2`,
  published 2026-08-06, tag SHA
  `4d101475d8b20a2381f78447822ac1eab6504dd8`.
- `attest-build-provenance` supports `subject-name`, `subject-digest`, and
  `push-to-registry: true`, matching the GHCR image digest output from
  `docker/build-push-action`.
- Both actions are official GitHub actions, were published more than 7 days
  before use, and will be pinned by full SHA consistent with repository
  policy.

## Open implementation risks and mitigations

| Risk | Mitigation |
|------|------------|
| Ruleset API payload shape drift | Implement idempotent script with exact payloads, owner dry-run, and post-run verification output. |
| Release-publish no-ops mistaken for failure | Emit explicit “no release pending” messages and success status. |
| Patch-line semver comparison errors | Implement exact stable-semver filtering and line-specific tag matching; negative-test with a simulated older line. |
| App installation/permission misconfiguration | Owner checklist separates prep/tag apps and validates identities before first release. |
| Secrets exposed outside production approval | Tag-capable private key exists only as an environment secret; workflows never print tokens. |
| Migration PR targets stale branch | Prepare against `develop`, leave unmerged, fast-forward `main`, retarget to `main`, then merge. |
| Stale instructions cause wrong-target PRs | Update `AGENTS.md`, docs, Dependabot, changesets, and delete `develop` only after first successful new release. |

## Sources

- `researches/branch-release-strategy_research.md` (updated after grilling)
- `researches/adrs/ADR-134-trunk-based-branching-and-tag-releases.md`
- GitHub REST rulesets documentation: repository ruleset targets, bypass
  actors, pull-request `allowed_merge_methods`, tag creation/update/deletion
- GitHub ruleset `fnmatch` documentation for branch/tag patterns
- GitHub Actions release metadata for `actions/create-github-app-token` and
  `actions/attest-build-provenance`
- Existing repository workflows and `scripts/cutover-branch-settings.sh`
