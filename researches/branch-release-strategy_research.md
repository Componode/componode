# Branch and Release Strategy: Trunk + Tags Migration (Research and Devin Implementation Brief)

Dec 1, 2026 · @Estevan

## Purpose

Replace the two-branch model shipped in spec 084 (`develop` = integration, `main` = production) with a **trunk-based model**: `main` is the only integration branch, **immutable `v*` tags plus the published image are the production state**, and `release/X.Y` branches exist **only on demand** for patching an older line.

## Scope

- In scope: GitHub repository settings, rulesets, environments, release credentials, `.github/workflows/*`, `.github/dependabot.yml`, release and contributor docs, agent instructions (`AGENTS.md`), the settings script in `scripts/`.
- Out of scope: application code under `packages/**`, the changesets tool itself, Docker image contents, the docs site content beyond branch/release pages.

## How Devin should use this brief

This is a **research document**, not an implementation source (AGENTS.md, Research Workflow). Follow the repo's research-to-spec flow:

1. **Re-verify the baseline** (section "Repository baseline") against the latest `origin/main` and `origin/develop`. Mark each finding `confirmed`, `changed` or `no longer applies`.
2. **Confirm the open decisions** (section "Decisions for the owner") with the owner using the `grilling` skill. Defaults are given; do not assume them silently.
3. **Write ADR-134** (`researches/adrs/ADR-134-trunk-based-branching-and-tag-releases.md`; check the next free number first) and register it in `researches/architecture-decisions.md`. It supersedes the branching rules introduced by spec 084. No existing ADR covers branching; verify with `grep -il branch researches/adrs/*`.
4. **Run spec-kit**: `speckit-specify` (expected `specs/085-trunk-based-releases`) → `speckit-plan` → `speckit-tasks` → `speckit-implement`. Implement from `tasks.md`, never from this file.
5. **Stop and hand over** every step marked **[OWNER]**: they need repository admin rights or create credentials. Devin must not perform them, and must not create, store or echo tokens or private keys. Use the `wizard` skill to generate a guided script for the owner where useful.

Working rules:

- Small, reversible PRs. The migration must stay reversible until step 8 of the cutover (deleting `develop`).
- Do not touch `packages/**`.
- Every workflow change keeps SHA-pinned actions (spec 082 supply-chain hardening) and least-privilege `permissions:` blocks.
- Do not weaken any existing gate (lint, typecheck, tests, build, e2e, audit, dependency review, CodeQL, Scorecard).

## Repository baseline (observed 2026-11-27)

| Area | Current state | Evidence |
| --- | --- | --- |
| Default branch | `develop` | `git ls-remote --symref origin HEAD` |
| Branch state | `main` == tag `v1.0.0` at `1c60db3` (only release so far). As of 2026-12-01 `develop` is 12 commits ahead (`7377ad9`, PRs #295 to #298) and `main` is an ancestor of `develop` | `git log --oneline origin/main..origin/develop`; `git merge-base --is-ancestor origin/main origin/develop` |
| Release path | `release.yml` (dispatch: gate check on develop, version PR to develop, poll, merge, open promotion PR), `promote.yml` (push to develop), `tag.yml` (push to main, dispatches publish), `publish.yml` (tag push or dispatch, GHCR + GitHub Release), `backmerge.yml` (PR closed on main) | `.github/workflows/` |
| Provenance guard | `main-guard` job in `ci.yml`: PRs to main only from `develop` or `hotfix/*`, plus a hotfix ancestry check against `origin/develop` | `.github/workflows/ci.yml` (job `main-guard`) |
| Rulesets | Both branches: PR required, strict required checks, **0 required approvals** | `scripts/cutover-branch-settings.sh` |
| Release credential | `RELEASE_TOKEN`: fine-grained PAT, contents:write + pull-requests:write, up to 1 year; fallback `GITHUB_TOKEN` | `release.yml`, `promote.yml`, `backmerge.yml` |
| Procedural-only controls | Merge commit on PRs to main; never auto-merge PRs to main | `docs/branching-and-releasing.md` |
| Dependabot | 3 ecosystems with `target-branch: "develop"` | `.github/dependabot.yml` lines 4, 31, 44 |
| Docs site | Production track built from `main`, dev track (`/dev/`) from `develop` | `.github/workflows/docs.yml` |
| Agent instructions | "All PRs target develop", merge-commit rules, hotfix flow | `AGENTS.md` section "Branching & Release Model" |
| Other `develop` references | `docs/architecture.md`, `contributing.md`, `deployment.md`, `importer-development.md`, `index.md`, `release.md`, `roadmap.md`, `security.md`, `README.md`, `scripts/test-docs-site.sh` | `grep -rln develop` |
| Feature PR merge method today | Merge commits (e.g. PR #290 landed 16 commits + merge commit) | `git log --first-parent main` |

## Findings on the current model

Ranked by impact.

1. **F1. Naming inverted versus intent.** The owner wants `main` as the integration line; the repo uses `develop`. Agents, Dependabot and Scorecard all key off the default branch.
2. **F2. Release approval is procedural, not enforced.** Merge type and "no auto-merge to main" are honour-system. With 0 required approvals and AI agents holding write access, nothing technically stops an automated actor merging the promotion PR, which publishes a GHCR image. This is a supply-chain control gap.
   - The 084 doc states rulesets cannot restrict merge type per branch. **Outdated:** the ruleset pull-request merge-method rule became generally available on 2025-03-24 ([changelog](https://github.blog/changelog/2025-03-24-enterprise-custom-properties-enterprise-rulesets-and-pull-request-merge-method-rule-are-all-now-generally-available)). Repo-wide merge settings still act as the master switch; rulesets can only narrow them ([About merge methods](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github)).
3. **F3. Long-lived PAT as release credential.** A 1-year token tied to a human account. Replace with a GitHub App installation token minted per job (about 1 hour lifetime, bot identity in the audit log).
4. **F4. Complexity and fragility.** Five release-path workflows plus a guard job; the chain needs polling and token-trigger workarounds. Spec 084 needed two review rounds plus CI fixes to stabilise it.
5. **F5. Back-merge debt.** Every hotfix forces a `main` to `develop` merge with changeset-conflict risk.
6. **F6. "main = production" is weaker than it looks.** For a self-hosted product the production state is the artefact (tag + image digest). A branch is mutable; a protected tag is not.
7. **F7. Tooling default (minor).** Scorecard's Branch-Protection check evaluates only the default branch (comment in `scorecard.yml`), so it currently scores `develop`.

**Keep unchanged:** changesets, version bump only at release, refuse to release on red gates, idempotent publish, fail-loud on missing version bump, never reuse a version number, dual-track docs, `workflow_dispatch` re-run path for publish.

## Options considered

| Criterion | A. Trunk + tags + on-demand `release/X.Y` (**chosen**) | B. Rename: `main` integration, long-lived `release` = prod | C. Keep current |
| --- | --- | --- | --- |
| Matches stated intent | Yes | Yes | No |
| Release-path workflows | 2 (release, tag+publish) | 4 to 5 | 5 + guard |
| Back-merges | None | Every hotfix | Every hotfix |
| Release approval | Enforced (Environment reviewer + tag ruleset) | Procedural unless fixed | Procedural |
| Parallel version support | Native | Poor | Poor |
| Migration cost | Low to medium | Medium | Zero |

B keeps every cost of C and only fixes naming. A long-lived `release` branch duplicates what tags already state.

## Target model

```text
feature/*, bugfix/*, deps --PR--> main  (default, protected, all gates)
                                    |
    Release workflow (dispatch) --> PR "chore(release): vX.Y.Z" (changeset version) --> merge to main
                                    |
    push to main where package.json version > latest v* tag
                                    |
                     job [environment: production]  <-- waits for owner approval
                                    +--> create tag vX.Y.Z (GitHub App token)
                                    +--> GHCR image (digest + provenance attestation) + GitHub Release

Only when an older line needs a patch:
    release/X.Y  <-- branched from tag vX.Y.0 (on demand)
        +-- git cherry-pick -x <fix already merged to main> --> PR --> changeset version --> same gate --> vX.Y.(Z+1)
```

### Rules

- **`main`**: only integration branch and default. PR required, strict required checks, merge-method rule per decision D1, block force-push and deletion.
- **Tags `v*`**: tag ruleset restricting creation, updates and deletions; the release GitHub App is the only bypass actor ([available rules for rulesets](https://docs.github.com/en/enterprise-cloud@latest/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)).
- **`release/**`**: created on demand only; same ruleset as `main`; deleted when the line reaches end of life.
- **Environment `production`**: required reviewer = owner; deployment refs restricted to `main` and `release/**` (and tag pattern `v*` if publish runs on tag refs); admin bypass off. Secrets used by publish move into the environment; jobs cannot read environment secrets until protection rules pass ([deployments and environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments), [managing environments](https://docs.github.com/en/enterprise-server@3.10/actions/deployment/targeting-different-environments/managing-environments-for-deployment)). The repo is public, so these features are available on the Free plan.
- **Hotfix**: the fix always merges to `main` first. Release from `main` if its unreleased content is acceptable; otherwise use a `release/X.Y` branch with `cherry-pick -x`.
- **Docs**: production track `/componode/` builds from the latest `v*` tag; dev track `/componode/dev/` builds from `main`.
- **Scans**: CI, CodeQL, Scorecard trigger on `main` and `release/**`.

## Decisions for the owner (confirm via `grilling` before the ADR)

| ID | Question | Default proposed | Why it matters |
| --- | --- | --- | --- |
| D1 | Merge method on `main`: squash, merge commit or rebase? | **Squash** | See "Merge method analysis" below. |
| D2 | Support more than one minor line in parallel for self-hosters? | **No: latest minor only**, stated in `SECURITY.md` | Decides whether `release/X.Y` is rare or routine. |
| D3 | Changelog for patches made on `release/X.Y`: forward-port the CHANGELOG entry to `main`, or treat GitHub Releases as the record? | **Forward-port via small PR** | Avoids `main`'s CHANGELOG missing published versions. |
| D4 | Is there a second human maintainer for "prevent self-review"? | **No** (owner-only approval) | Without one, the gate is an anti-automation control, not four-eyes. |
| D5 | Tag created before or after approval? | **After** (no tag exists until approved) | Prevents unapproved tags triggering anything downstream. |
| D6 | Add provenance attestation (`actions/attest-build-provenance`) to the image? | **Yes** | Makes the "production artefact" verifiable. Verify current action version and SHA. |
| D7 | Keep `develop` as an archive ref, or delete? | **Delete** after first successful release (it equals `main` after step 18) | Stale branch invites wrong-target PRs. |

### Merge method analysis (D1)

| Method | What lands on main from PR #290 | Per-commit history in git | PR boundary visible | Revert a feature | Noise on main |
| --- | --- | --- | --- | --- | --- |
| Squash | 1 commit (PR title + number) | No (only in the GitHub PR) | Yes | `git revert <sha>` | None |
| Merge commit (today) | 16 commits + merge commit | Yes | Yes, via `--first-parent` | `git revert -m 1 <merge>` | Review-round fix commits stay |
| Rebase | 16 rewritten commits | Yes (new SHAs) | No | Revert each commit | Same, without boundary |

- Squash does **not** lose speckit artefacts: `spec.md`, `plan.md`, `tasks.md` live under `specs/<NNN>/` and land either way. Only commit order is lost from git.
- Linear history is not required by this model; it mattered only while `develop` and `main` could drift apart.
- Rebase is the weakest option: keeps noise, drops the PR boundary.

## Implementation plan

Labels: **[DEVIN]** code/docs change in a PR. **[OWNER]** needs admin rights or creates credentials.

### Phase 0: Preparation

1. [DEVIN] Re-verify baseline; confirm `origin/main` is an ancestor of `origin/develop` (`git merge-base --is-ancestor`). If `main` has commits not on `develop` (for example a hotfix not yet back-merged), stop and report: the owner must reconcile first.
2. [DEVIN] Inventory every reference to `develop`, `promote`, `backmerge`, `main-guard`, `hotfix/`, `RELEASE_TOKEN` across the repo (`grep -rn`, excluding `node_modules`, `specs/084-*` history and `CHANGELOG.md`).
3. [OWNER] Create GitHub App `componode-release` with repository permissions contents:write, pull-requests:write, metadata:read (add workflows:write only if a workflow must push workflow files; expected: no). Install on `Componode/componode` only. Store `RELEASE_APP_ID` (variable) and `RELEASE_APP_PRIVATE_KEY` (secret, environment `production` scope where possible).
4. [OWNER] Create Environment `production`: required reviewer = owner, admin bypass off, deployment branches/tags = `main`, `release/**`, `v*`.

### Phase 1: Workflows (one PR to `develop`, merged before cutover; must keep working under both models until cutover)

5. [DEVIN] New `release.yml`: dispatch on `main` or `release/**`; verify required checks green on the branch head; run `changeset version` (fallback bump input kept); open `chore(release): vX.Y.Z` PR to the **same** branch using an App token (`actions/create-github-app-token`, SHA-pinned). No polling, no auto-merge, no promotion PR.
6. [DEVIN] New `tag.yml` (or merged `release-publish.yml`): on push to `main` and `release/**`; detect `package.json` version greater than the latest `v*` tag; job `environment: production`; after approval create the annotated tag with the App token, then build and publish (fold `publish.yml` in, or call it as a reusable workflow). Keep `workflow_dispatch` with `tag` input for idempotent re-runs. Keep the fail-loud check when a release commit lacks a bump.
7. [DEVIN] Delete `promote.yml` and `backmerge.yml`. Remove the `main-guard` job and the hotfix ancestry check from `ci.yml`.
8. [DEVIN] Triggers in `ci.yml`, `codeql.yml`, `scorecard.yml`: `main` and `release/**` (drop `develop`).
9. [DEVIN] `docs.yml`: production track from the latest `v*` tag (resolve via `git describe --tags --abbrev=0` or GitHub API), dev track from `main`. Trigger on push to `main` and on `v*` tag creation.
10. [DEVIN] `.github/dependabot.yml`: remove `target-branch: "develop"` (default branch applies) or set to `main`.
11. [DEVIN] Add `actions/attest-build-provenance` to the image publish job (if D6 = yes), with `id-token: write` and `attestations: write` scoped to that job only.

Note on ordering: step 1's PR targets `develop` under the current rules, then promotes to `main` with a merge commit. Alternatively the owner may perform the cutover first and land Phase 1 on `main`; decide in the plan.

### Phase 2: Docs and agent instructions (same or follow-up PR)

12. [DEVIN] Rewrite `docs/branching-and-releasing.md` and `docs/release.md` for the target model (release flow, hotfix flow, `release/X.Y` lifecycle, recovery, settings reference).
13. [DEVIN] Rewrite `AGENTS.md` "Branching & Release Model": all PRs target `main`; merge method per D1; never create tags manually; release approval is the `production` environment; hotfixes merge to `main` first. Update line "PRs are opened against develop" in the spec-kit section.
14. [DEVIN] Update every other reference found in step 2 (`README.md`, `docs/*.md`, `CONTRIBUTING.md`, `scripts/test-docs-site.sh`, PR template if relevant).
15. [DEVIN] Replace `scripts/cutover-branch-settings.sh` with `scripts/trunk-branch-settings.sh` (idempotent `gh api` calls for default branch, `main` ruleset, `release/**` ruleset, `v*` tag ruleset). Script only; the owner runs it. No tokens in the script.
16. [DEVIN] Add support policy (D2) to `SECURITY.md`.
17. [DEVIN] Changeset: none required for CI/docs-only changes unless repo policy says otherwise; check `.changeset/config.json` and existing practice.

### Phase 3: Cutover (owner-run, Devin prepares the checklist)

18. [OWNER] Freeze merges. Confirm `main` is still an ancestor of `develop`, then fast-forward `main` to `develop` (`git push origin origin/develop:main`, no merge commit). Unreleased `develop` work then sits on `main` untagged, which is correct under the new model: it ships at the next approved tag.
19. [OWNER] Run the settings script: default branch → `main`; `main` ruleset (old develop checks minus `main-guard`, merge method per D1); `release/**` ruleset; `v*` tag ruleset with the App as only bypass actor; repo-wide merge settings consistent with D1.
20. [OWNER] Retarget open PRs (Dependabot, `fix/*`, `docs/*`) to `main`.
21. [OWNER] Dry-run release `v1.0.1`: dispatch Release, merge the version PR, approve the `production` deployment, confirm tag, GHCR image, GitHub Release, attestation, docs prod track.
22. [OWNER] Negative tests: (a) push a `v9.9.9-test` tag by hand: must be rejected; (b) an un-approved deployment must not have secrets or create a tag; (c) a PR to `main` with a disallowed merge method must be blocked.
23. [OWNER] Revoke `RELEASE_TOKEN` PAT and delete the secret.
24. [OWNER] Delete `develop` (D7).

### Rollback

Until step 24, rollback = re-run `scripts/cutover-branch-settings.sh` (git history) and revert the Phase 1 PR. After the fast-forward in step 18 the branches are identical, so no code is at risk.

## Acceptance criteria

- `main` is the default branch; no workflow, doc or agent instruction references `develop` as a live branch (historical specs and CHANGELOG excepted).
- A `v*` tag can only be created by the release App, and only after owner approval of the `production` environment.
- Publish secrets are environment-scoped; no long-lived PAT remains.
- Release path has at most two workflows plus CI; no polling loops, no promotion or back-merge PRs.
- Docs production track reflects the latest release tag; dev track reflects `main`.
- Scorecard Branch-Protection check evaluates `main`.
- `v1.0.1` (or next version) released end to end via the new flow; negative tests in step 22 pass.

## Risks

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| In-flight PRs land on `develop` during cutover | Medium | Freeze (step 18); retarget (step 20). |
| App private key leak | Low | Environment-scoped secret, minimal permissions, single-repo install, rotate on suspicion. |
| Tag-ruleset misconfiguration blocks releases | Medium | Dry run (step 21) before PAT revocation; rollback path. |
| Agents keep targeting `develop` from cached instructions | Medium | Update `AGENTS.md` in the same change; delete `develop` (step 24). |
| CHANGELOG drift on `release/X.Y` patches | Low (D2 = latest only) | D3 forward-port PR. |

## Sources

- [Pull request merge method rule GA, GitHub changelog 2025-03-24](https://github.blog/changelog/2025-03-24-enterprise-custom-properties-enterprise-rulesets-and-pull-request-merge-method-rule-are-all-now-generally-available)
- [About merge methods on GitHub](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github)
- [Available rules for rulesets](https://docs.github.com/en/enterprise-cloud@latest/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
- [Deployments and environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
- [Managing environments for deployment](https://docs.github.com/en/enterprise-server@3.10/actions/deployment/targeting-different-environments/managing-environments-for-deployment)
- Repo: `docs/branching-and-releasing.md`, `docs/release.md`, `.github/workflows/*`, `.github/dependabot.yml`, `scripts/cutover-branch-settings.sh`, `AGENTS.md`
- Source assessment doc: "Componode branch & release strategy assessment" (Claude Docs, 2026-11-27)
