# Contracts: Trunk Release Pipelines and Repository Protections

**Feature**: `085-trunk-based-releases`
**Date**: 2026-12-01

These contracts define the externally visible interfaces of the repository
automation: workflow triggers/inputs, credential names, permission boundaries,
rulesets, and operational outputs. Implementation must conform to these
contracts or update them in the same change.

## 1. `release.yml` — release preparation

### Trigger

Manual `workflow_dispatch` only.

### Inputs

| Input | Required | Type | Default | Contract |
|-------|----------|------|---------|----------|
| `branch` | yes | string | `main` | Must be `main` or match `release/[0-9]+.[0-9]+`. The selected ref must exist. |
| `bump` | yes | choice `major`/`minor`/`patch` | `patch` | Fallback only when no unreleased changesets exist. |

### Permissions

Top-level: `contents: read`.

Preparation job:

- `contents: write` is not granted to `GITHUB_TOKEN`; write operations use the
  least-privilege `componode-release-prep` installation token.
- `pull-requests: write` is not granted to `GITHUB_TOKEN`; PR creation uses
  the same app token.

### Secrets and variables

| Name | Scope | Use |
|------|-------|-----|
| `RELEASE_PREP_APP_ID` | repository variable | App ID/client identity for token minting |
| `RELEASE_PREP_APP_PRIVATE_KEY` | repository secret | Mint pre-approval installation token |

The workflow must never print either value. Token minting uses
`actions/create-github-app-token@f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc`
(v3.4.0).

### Behavior contract

1. Validate the branch input before checkout or mutation.
2. Check out the selected branch with full tags/history needed for version
   comparison.
3. Verify required checks on the branch head are present, complete, and
   successful. Required named checks are at minimum:
   - `check`
   - `e2e`
   - `Analyze (javascript-typescript)`
   - `Analyze (actions)`
   Any additional failing or incomplete check also blocks release preparation.
4. Detect existing in-flight version preparation for the computed or current
   version. Reuse/report it rather than creating conflicting PRs.
5. If unreleased changesets exist, consume them with `pnpm changeset version`.
   If none exist, create the fallback changeset using the `bump` input and
   consume it.
6. Push `chore/version-vX.Y.Z` using the prep app token.
7. Open exactly one version PR to the **same** target branch with title
   `chore(release): vX.Y.Z` or an equivalent unambiguous title.
8. Do not poll the PR, enable auto-merge, merge it, or open any promotion PR.
9. Emit the PR URL as the successful operational result.

### Failure contract

- Invalid branch input: fail before mutation.
- Missing/failing/incomplete checks: fail before mutation.
- Inconsistent version/tag state: fail before mutation with the conflicting
  versions in the message.
- Missing prep credentials: fail with a setup message naming the missing
  variable/secret, never its value.

## 2. `release-publish.yml` — approval-gated publication

### Triggers

1. `push` to `main` or `release/**` — detect whether a release is pending.
2. `workflow_dispatch` — idempotent artifact repair/re-run for an existing tag.

### Dispatch inputs

| Input | Required | Type | Contract |
|-------|----------|------|----------|
| `tag` | yes | string | Existing strict semver tag `vX.Y.Z` or approved prerelease-shaped tag if deliberately supported; ordinary releases use stable tags. |

### Permissions

Top-level: `contents: read`.

Publish job only:

```yaml
permissions:
  contents: write       # GitHub Release and tag objects where needed
  packages: write       # GHCR push
  id-token: write       # provenance attestation
  attestations: write   # attestation upload
```

No other job receives `id-token: write`, `attestations: write`, or
`packages: write`.

### Environment

Publish job:

```yaml
environment:
  name: production
```

The `production` environment contract is owner-configured:

- required reviewer: owner
- admin bypass: off
- deployment refs: `main`, `release/**`, `v*`
- secret: `RELEASE_APP_PRIVATE_KEY`

### Secrets and variables

| Name | Scope | Use |
|------|-------|-----|
| `RELEASE_APP_ID` | repository variable | App ID/client identity for tag-capable token minting |
| `RELEASE_APP_PRIVATE_KEY` | `production` environment secret | Mint post-approval installation token |

Token minting uses the same SHA-pinned
`actions/create-github-app-token` version as `release.yml`.

### Detection contract for push events

1. Validate the pushed branch is `main` or `release/X.Y` shaped.
2. Read `package.json` version at the pushed commit.
3. Fetch all tags.
4. Compute the highest applicable stable tag:
   - `main`: highest global `vMAJOR.MINOR.PATCH`
   - `release/X.Y`: highest `vX.Y.PATCH` within that line only
5. If declared version equals or is behind the applicable highest tag:
   - equal: no release pending; succeed with an explicit no-op message
   - behind: fail as inconsistent branch state
6. If declared version is ahead: exactly one publish job proceeds for that
   version/branch.
7. If the exact declared tag already exists on push, treat as no release
   pending unless the workflow was manually dispatched for artifact repair.

### Publication contract

After owner approval:

1. Check out the exact approved pushed commit (or the dispatch tag for repair).
2. Verify declared version matches the target tag/version.
3. If the tag does not exist, create an annotated tag object and tag ref at
   the approved commit using `componode-release` through the GitHub API.
   Do not use a manual or `GITHUB_TOKEN` tag push.
4. If the tag already exists, verify it points at the expected commit/version;
   mismatch fails loudly.
5. Install dependencies with the locked toolchain and build the project.
6. Build and push the multi-platform GHCR image using the existing pinned
   Docker actions.
7. Move the GHCR `latest` tag only when the published version is the highest
   globally stable release.
8. Attach build provenance to the image digest using
   `actions/attest-build-provenance@4d101475d8b20a2381f78447822ac1eab6504dd8`
   (v4.2.2) with `push-to-registry: true`.
9. Create or update the GitHub Release for the tag, extracting the matching
   CHANGELOG section when available and uploading the image tarball asset.
10. Re-runs for the same tag converge: existing artifacts are verified or
    overwritten only where the current publish flow already defines idempotent
    behavior (for example release asset upload with clobber).

### Failure contract

- Missing/mismatched version and tag: fail before artifact mutation.
- Existing tag at the wrong commit: fail loudly; never overwrite it silently.
- Unapproved environment: no tag, no artifact, no access to
  `RELEASE_APP_PRIVATE_KEY`.
- Manual or unexpected `v*` tag creation: blocked by tag ruleset outside the
  release app.

## 3. Legacy workflow removal contract

The following old-model automation must not remain active:

- `promote.yml`
- `backmerge.yml`
- standalone `tag.yml` that auto-tags every `main` merge
- standalone `publish.yml` chained by tag pushes or dispatch from `tag.yml`
- `main-guard` job and hotfix ancestry check in `ci.yml`

The resulting release path is exactly `release.yml` + `release-publish.yml`
plus ordinary quality-gate workflows.

## 4. CI and scan trigger contract

| Workflow | Push branches | PR branches | Notes |
|----------|---------------|-------------|-------|
| `ci.yml` | `main`, `release/**` | `main`, `release/**` | No `main-guard`; all normal gates unchanged |
| `codeql.yml` | `main`, `release/**` | `main`, `release/**` | Weekly schedule unchanged |
| `scorecard.yml` | `main`, `release/**` | N/A or unchanged existing behavior | Branch-protection check now evaluates default branch `main` |
| `docs.yml` | `main`, `v*` tags | N/A | Prod from latest tag, dev from `main` |

## 5. Repository settings contract

`scripts/trunk-branch-settings.sh` must be idempotent and owner-run. It must
not contain or request private keys. It must configure:

### Repository merge settings

- `default_branch`: `main`
- `allow_squash_merge`: `true`
- `allow_merge_commit`: `false`
- `allow_rebase_merge`: `false`
- `allow_auto_merge`: `false`

### `main` branch ruleset

- target: branch
- include: `refs/heads/main`
- enforcement: active
- rules: deletion forbidden, non-fast-forward forbidden, PR required,
  required checks strict
- PR parameters: zero approvals, no code-owner requirement,
  `allowed_merge_methods: ["squash"]`
- required checks: `check`, `e2e`, `dependency-review`,
  `Analyze (javascript-typescript)`, `Analyze (actions)`

### `release/**` branch ruleset

Same rules as `main`, with include `refs/heads/release/*` (one path segment
after `release/`, matching `release/X.Y`).

### `v*` tag ruleset

- target: tag
- include: `refs/tags/v*`
- enforcement: active
- rules: restrict creation, update, deletion
- bypass actors: exactly the `componode-release` GitHub App
  (`actor_type: Integration`, `actor_id` = release app ID,
  `bypass_mode: always`)

### Legacy rulesets

Existing disabled or obsolete `develop`/`main` rulesets must be updated or
replaced so they do not contradict the target state. The script should prefer
upsert by ruleset name and print the resulting active ruleset summary.

## 6. Configuration contract

- `.github/dependabot.yml`: no `target-branch: "develop"` remains; either the
  key is omitted (default branch applies) or explicitly set to `main`.
- `.changeset/config.json`: `baseBranch` is `main`.
- No workflow or live doc instructs contributors to target `develop`.
- Historical files under `specs/` and `CHANGELOG.md` are exempt as history.

## 7. Docs and agent-instruction contract

The same migration change must update:

- `docs/branching-and-releasing.md` — canonical operating model
- `docs/release.md` — contributor release mechanics
- `SECURITY.md` — latest-minor support policy
- `AGENTS.md` — agent branch targeting and release rules
- README/contributor/docs references discovered by inventory
- `scripts/test-docs-site.sh` or docs-site config only where they encode the
  old branch model

The docs must state explicitly:

1. A release is tag + image digest + GitHub Release, not a branch.
2. Owner approval is anti-automation, not four-eyes review, while there is
   only one maintainer.
3. Hotfixes merge to `main` first.
4. Tags are never created manually.
