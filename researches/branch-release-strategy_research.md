# Branch and Release Strategy: Trunk + Tags Migration (Research and Devin Implementation Brief)

> **Research tracking**
> - **Status:** `implemented`
> - **Grilling:** `complete`
> - **Decisions:** `ADR-134`
> - **Implementation:** `specs/085-trunk-based-releases`
> - **Refreshed by:** none
> - **Superseded by:** none
> - **Next action:** `none`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** Trunk-based branching and tag releases shipped; implementation steps in the body are historical.

Dec 1, 2026 · @Estevan

## Purpose

Replace the two-branch model shipped in spec 084 (`develop` = integration, `main` = production) with a **trunk-based model**: `main` is the only integration branch, **immutable `v*` tags plus the published image are the production state**, and `release/X.Y` branches exist **only on demand** for patching an older line.

> **Grilling update — 2026-12-01:** the owner confirmed every default in
> "Decisions for the owner" plus the follow-up controls in "Grilling
> outcomes". The implementation order changed: prepare the migration PR
> against `develop` but leave it unmerged, fast-forward `main` to
> `develop`, switch settings, retarget the migration PR to `main`, then
> merge it as the first trunk PR.

## Implementation status

Shipped in spec `085-trunk-based-releases`. This document is retained as the
research/design record — do not re-run its implementation steps as new work.

## Scope

- In scope: GitHub repository settings, rulesets, environments, release credentials, `.github/workflows/*`, `.github/dependabot.yml`, release and contributor docs, agent instructions (`AGENTS.md`), the settings script in `scripts/`.
- Out of scope: application code under `packages/**`, the changesets tool itself, Docker image contents, the docs site content beyond branch/release pages.

## How Devin should use this brief

This is a **research document**, not an implementation source (AGENTS.md, Research Workflow). Follow the repo's research-to-spec flow:

1. **Re-verify the baseline** (section "Repository baseline") against the latest `origin/main` and `origin/develop`. Mark each finding `confirmed`, `changed` or `no longer applies`.
2. Owner decisions are already confirmed in "Grilling outcomes" below. Do not re-open them unless implementation exposes a factual contradiction; if one appears, grill the owner again before changing the design.
3. **Write ADR-134** (`researches/adrs/ADR-134-trunk-based-branching-and-tag-releases.md`; check the next free number first) and register it in `researches/architecture-decisions.md`. It supersedes the branching rules introduced by spec 084. No existing ADR covers branching; verify with `grep -il branch researches/adrs/*`.
4. **Run `speckit-auto`** for `specs/085-trunk-based-releases` so specify → clarify → plan → tasks → implement → converge/review → PR runs as one pipeline, including the required test/verification workload. Implement from `tasks.md`, never from this file.
5. **Stop and hand over** every step marked **[OWNER]**: they need repository admin rights or create credentials. Devin must not perform them, and must not create, store or echo tokens or private keys. Use the `wizard` skill to generate a guided script for the owner where useful.

Working rules:

- Small, reversible PRs. The migration must stay reversible until the final owner cutover step (deleting `develop`).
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

### Baseline re-verification (2026-12-01)

| Baseline item | Status | Current fact |
| --- | --- | --- |
| Default branch | confirmed | `origin/HEAD` still points to `develop`. |
| Branch ancestry | confirmed, advanced | `main` remains an ancestor of `develop`; `develop` is now 14 commits ahead at `b0da231` and includes the branch-strategy research PR #313. |
| Release workflows | confirmed | `release.yml`, `promote.yml`, `tag.yml`, `publish.yml`, and `backmerge.yml` still implement the old chain. |
| `main-guard` | confirmed | Still present in `ci.yml`. |
| Rulesets/protection | **changed for the worse** | Three branch rulesets exist but all are `disabled`; legacy branch protection is absent on `develop` and only partial on `main`. The migration script must actively recreate enforcement, not assume it exists. |
| Release credential | confirmed | Repository secret `RELEASE_TOKEN` exists; no release-app variables/secrets exist yet. |
| Environment | confirmed absent | Only `github-pages` exists; there is no `production` environment. |
| Repository merge settings | confirmed | Squash, merge commit, rebase, and auto-merge are all enabled; delete-branch-on-merge is enabled. |
| Dependabot | confirmed | All three ecosystems target `develop`; 13 Dependabot PRs are open against `develop`. |
| Docs and agent instructions | confirmed | They still describe the two-branch model. |
| Sole maintainer | confirmed | `estevanalex` is the only collaborator and has admin. Release approval is therefore anti-automation, not four-eyes review. |

## Findings on the current model

Ranked by impact.

1. **F1. Naming inverted versus intent.** The owner wants `main` as the integration line; the repo uses `develop`. Agents, Dependabot and Scorecard all key off the default branch.
2. **F2. Release approval is procedural, not enforced.** Merge type and "no auto-merge to main" are honour-system. With 0 required approvals and AI agents holding write access, nothing technically stops an automated actor merging the promotion PR, which publishes a GHCR image. This is a supply-chain control gap.
   - The 084 doc states rulesets cannot restrict merge type per branch. **Outdated:** the ruleset pull-request merge-method rule became generally available on 2025-03-24 ([changelog](https://github.blog/changelog/2025-03-24-enterprise-custom-properties-enterprise-rulesets-and-pull-request-merge-method-rule-are-all-now-generally-available)). Repo-wide merge settings still act as the master switch; rulesets can only narrow them ([About merge methods](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github)).
3. **F3. Long-lived PAT as release credential.** A 1-year token tied to a human account. Replace with least-privilege GitHub App installation tokens minted per job (about 1 hour lifetime, bot identities in the audit log).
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
    push to main where package.json version > latest applicable v* tag
                                    |
                     job [environment: production]  <-- waits for owner approval
                                    +--> create tag vX.Y.Z (production-scoped release GitHub App token)
                                    +--> GHCR image (digest + provenance attestation) + GitHub Release

Only when an older line needs a patch:
    release/X.Y  <-- branched from tag vX.Y.0 (on demand)
        +-- git cherry-pick -x <fix already merged to main> --> PR --> changeset version --> same gate --> vX.Y.(Z+1)
```

### Rules

- **`main`**: only integration branch and default. PR required, strict required checks, squash-only merge method, auto-merge disabled, zero required approvals while the owner is the sole maintainer, block force-push and deletion.
- **Tags `v*`**: tag ruleset restricting creation, updates and deletions; the production-scoped `componode-release` GitHub App is the only bypass actor ([available rules for rulesets](https://docs.github.com/en/enterprise-cloud@latest/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)).
- **`release/**`**: created on demand only; same ruleset as `main`; deleted when the line reaches end of life.
- **Environment `production`**: required reviewer = owner; deployment refs restricted to `main` and `release/**` (and tag pattern `v*` if a manual re-run uses a tag ref); admin bypass off. The tag-capable `componode-release` private key lives only in this environment; jobs cannot read environment secrets until protection rules pass ([deployments and environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments), [managing environments](https://docs.github.com/en/enterprise-server@3.10/actions/deployment/targeting-different-environments/managing-environments-for-deployment)). The repo is public, so these features are available on the Free plan.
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
| D7 | Keep `develop` as an archive ref, or delete? | **Delete** after first successful release (it equals `main` after cutover) | Stale branch invites wrong-target PRs. |

### Grilling outcomes (confirmed 2026-12-01)

The owner confirmed **all** D1-D7 defaults. The ratified interpretations are:

- **D1 = squash-only.** Disable merge-commit and rebase merging repo-wide;
  also narrow the allowed method through the branch ruleset where the API
  supports it. Squash applies to feature, bugfix, version, and patch-line
  PRs. The old merge-commit requirement existed only for `develop`/`main`
  genealogy and is obsolete.
- **D2 = latest minor only.** `SECURITY.md` must state that only the latest
  minor release line is supported; older-line patches are exceptional and
  owner-initiated through `release/X.Y`.
- **D3 = forward-port CHANGELOG entries.** Patches released from
  `release/X.Y` get a small follow-up PR forward-porting the entry to
  `main`; GitHub Releases are not the only record.
- **D4 = owner-only approval, honestly labelled.** Because
  `estevanalex` is currently the only collaborator, `production` approval
  is an anti-automation control, not four-eyes review. Required PR
  approvals remain zero until a second maintainer exists.
- **D5 = tag after approval.** No `v*` tag exists before the owner approves
  the `production` deployment.
- **D6 = add provenance attestation.** Use SHA-pinned
  `actions/attest-build-provenance`, with `id-token: write` and
  `attestations: write` scoped only to the publish job.
- **D7 = delete `develop`.** Delete it only after the first successful
  release through the new flow.

Additional decisions resolved in round 2:

- **Auto-merge is disabled repository-wide.** A human merge click is
  required for every PR. This is a lightweight anti-automation control for
  `main`; it is separate from the stronger release approval.
- **Use two least-privilege GitHub Apps**, not one shared key:
  `componode-release-prep` (repository-scoped; `contents:write` +
  `pull-requests:write`; creates version branches/PRs; not a tag-ruleset
  bypass actor) and `componode-release` (`production`-environment-scoped;
  `contents:write`; sole tag-ruleset bypass actor). This solves the
  credential-boundary conflict between pre-approval PR creation and
  post-approval tag creation.
- **Existing Dependabot PRs are not retargeted.** Close the 13 stale
  `develop`-targeted PRs after cutover and let Dependabot recreate clean
  branches/PRs against `main`.
- **Release vocabulary:** a “release” is the immutable artifact set —
  protected `vX.Y.Z` tag, GHCR image digest, and GitHub Release. A
  `release/X.Y` branch is a patch line/maintenance branch, never
  “production”.
- **Workflow shape:** exactly two release-path workflows —
  `release.yml` (prepare version PR) and `release-publish.yml`
  (approval-gated tag + artifact publish). `promote.yml`, `backmerge.yml`,
  the old `tag.yml`, and the old standalone `publish.yml` are removed or
  folded in.
- **Cutover order:** prepare the migration PR against `develop`, leave it
  unmerged, fast-forward `main` to `develop`, switch settings, retarget
  the migration PR to `main`, and merge it as the first trunk PR. This
  avoids breaking the old release machinery before the migration is ready.
- **Execution:** use `speckit-auto` for the implementation pipeline,
  including its verification/review loops.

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

1. [DEVIN] Re-verify baseline; confirm `origin/main` is an ancestor of `origin/develop` (`git merge-base --is-ancestor`). Confirmed on 2026-12-01: `main` is an ancestor and `develop` is 14 commits ahead. Re-check immediately before cutover; if `main` gains commits not on `develop`, stop and report.
2. [DEVIN] Inventory every live-branch reference to `develop`, `promote`, `backmerge`, `main-guard`, `hotfix/`, `RELEASE_TOKEN`, and changeset `baseBranch` across the repo (exclude `node_modules`, historical `specs/084-*`, and `CHANGELOG.md`). Include `.changeset/config.json`, whose `baseBranch` is currently `develop`.
3. [OWNER] Create GitHub App `componode-release-prep` with repository permissions `contents:write`, `pull-requests:write`, `metadata:read`; install it only on `Componode/componode`. Store `RELEASE_PREP_APP_ID` as a repository variable and `RELEASE_PREP_APP_PRIVATE_KEY` as a repository secret. This app is **not** a tag-ruleset bypass actor.
4. [OWNER] Create GitHub App `componode-release` with repository permission `contents:write` plus `metadata:read`; install it only on `Componode/componode`. Store `RELEASE_APP_ID` as a repository variable and `RELEASE_APP_PRIVATE_KEY` as a secret in environment `production` only. This app is the sole tag-ruleset bypass actor.
5. [OWNER] Create Environment `production`: required reviewer = owner, admin bypass off, deployment branches/tags = `main`, `release/**`, `v*`.

### Phase 1: Migration PR (prepare against `develop`; leave unmerged until cutover)

6. [DEVIN] Write ADR-134 and register it in `researches/architecture-decisions.md` before spec-kit, per the research workflow.
7. [DEVIN] Run `speckit-auto` for `085-trunk-based-releases`; implement only from the generated `specs/085-trunk-based-releases/tasks.md`.
8. [DEVIN] Replace `release.yml`: manual dispatch on a `main` or `release/X.Y` ref; verify required checks green on that branch head; run `changeset version` (fallback bump input kept); push `chore/version-vX.Y.Z` and open `chore(release): vX.Y.Z` to the **same** branch using `componode-release-prep` via SHA-pinned `actions/create-github-app-token`. No polling, no auto-merge, no promotion PR.
9. [DEVIN] Replace the old tag/publish chain with `release-publish.yml`: trigger on push to `main` and `release/**`; detect a declared `package.json` version ahead of the highest tag **for that release line** (`vX.Y.*` on `release/X.Y`, globally highest on `main`); run the publish job in `environment: production`; after approval create the annotated tag using `componode-release`, then build and publish the image, provenance attestation, and GitHub Release in the same workflow. Keep `workflow_dispatch` with a `tag` input for idempotent re-runs. Do not fail merely because `main` moved without a version bump — unlike the old model, trunk `main` may carry unreleased work. Do fail if a detected release tag/version is inconsistent or publication is partial beyond recovery.
10. [DEVIN] Delete `promote.yml` and `backmerge.yml`; delete or fold old `tag.yml` and `publish.yml`; remove `main-guard` and the hotfix ancestry check from `ci.yml`.
11. [DEVIN] Triggers in `ci.yml`, `codeql.yml`, `scorecard.yml`: `main` and `release/**` (drop `develop`).
12. [DEVIN] `docs.yml`: production track `/componode/` from the latest `v*` tag, dev track `/componode/dev/` from `main`. Trigger on push to `main` and on `v*` tag creation; keep the combined whole-site Pages artifact.
13. [DEVIN] `.github/dependabot.yml`: remove `target-branch: "develop"` or set `main` explicitly. `.changeset/config.json`: set `baseBranch` to `main`.
14. [DEVIN] Add `actions/attest-build-provenance` to the image publish job, SHA-pinned, with `id-token: write` and `attestations: write` scoped to that job only.
15. [DEVIN] Rewrite `docs/branching-and-releasing.md` and `docs/release.md` for the target model: trunk flow, hotfix flow, `release/X.Y` lifecycle, recovery, settings reference, and explicit anti-automation meaning of owner approval.
16. [DEVIN] Rewrite `AGENTS.md` "Branching & Release Model": all PRs target `main`; squash-only; never create tags manually; release approval is the `production` environment; hotfixes merge to `main` first. Update the spec-kit line that says PRs are opened against `develop`.
17. [DEVIN] Update every other live reference found in step 2 (`README.md`, `docs/*.md`, `CONTRIBUTING.md`, `scripts/test-docs-site.sh`, docs-site config, `.specify` docs if applicable).
18. [DEVIN] Replace `scripts/cutover-branch-settings.sh` with `scripts/trunk-branch-settings.sh` (idempotent `gh api` calls for default branch, squash-only repo merge settings, auto-merge disabled, active `main` ruleset, active `release/**` ruleset, `v*` tag ruleset with only `componode-release` as bypass actor). Script only; the owner runs it. No tokens or private keys in the script.
19. [DEVIN] Add the support policy (latest minor only) to `SECURITY.md`.
20. [DEVIN] Changeset: not required for CI/docs-only migration unless spec-kit or repo policy determines otherwise; confirm in `tasks.md`.

### Phase 2: Cutover (owner-run, Devin prepares the checklist)

21. [OWNER] Freeze merges. Re-check that `main` is still an ancestor of `develop`, then fast-forward `main` to `develop` (`git push origin origin/develop:main`, no merge commit). Unreleased `develop` work then sits on `main` untagged, which is correct under the new model: it ships at the next approved release.
22. [OWNER] From the migration branch or PR checkout, run `scripts/trunk-branch-settings.sh`: default branch → `main`; active `main` and `release/**` rulesets; squash-only merge methods; auto-merge disabled; `v*` tag ruleset with `componode-release` as the only bypass actor.
23. [OWNER] Retarget the migration PR from `develop` to `main` and merge it as the first trunk PR. Because trunk `main` may carry unreleased work, this PR does not need a version bump and must not trigger a release.
24. [OWNER] Close the 13 stale Dependabot PRs targeting `develop`; let Dependabot recreate them against `main` from the updated config.
25. [OWNER] Dry-run the next release (version derived from accumulated changesets, not necessarily `v1.0.1`): dispatch Release on `main`, review/merge the version PR, approve the `production` deployment, confirm tag, GHCR image digest, GitHub Release, provenance attestation, and docs production track.
26. [OWNER] Negative tests: (a) push a `v9.9.9-test` tag by hand: must be rejected; (b) an unapproved deployment must not have secrets or create a tag; (c) merge-commit/rebase merge methods and auto-merge must be unavailable or blocked; (d) a release-branch patch must compare against the highest tag in its own `vX.Y.*` line.
27. [OWNER] Revoke the `RELEASE_TOKEN` PAT and delete the repository secret.
28. [OWNER] Delete `develop` after the first successful new-flow release.

### Rollback

Until step 23, rollback is simple: close the migration PR, restore the default branch to `develop`, and re-run the old `scripts/cutover-branch-settings.sh` if settings were already switched. The branches are identical after step 21, so no code is at risk. After step 23 but before the first new-flow release, rollback is a revert of the migration PR plus restoration of the old settings. After step 28, `develop` can still be recreated from the same reachable history if absolutely necessary, but that is a policy rollback rather than data recovery.

## Acceptance criteria

- `main` is the default branch; no workflow, doc or agent instruction references `develop` as a live branch (historical specs and CHANGELOG excepted).
- A `v*` tag can only be created by the release App, and only after owner approval of the `production` environment.
- Publish secrets are environment-scoped; no long-lived PAT remains.
- Release path has at most two workflows plus CI; no polling loops, no promotion or back-merge PRs.
- Docs production track reflects the latest release tag; dev track reflects `main`.
- Scorecard Branch-Protection check evaluates `main`.
- The next changeset-derived version is released end to end via the new flow; negative tests in step 26 pass.

## Risks

| Risk | Likelihood | Mitigation |
| --- | --- | --- |
| In-flight PRs land on `develop` during cutover | Medium | Freeze (step 21); close/recreate Dependabot PRs (step 24). |
| App private key leak | Low | Environment-scoped secret, minimal permissions, single-repo install, rotate on suspicion. |
| Tag-ruleset misconfiguration blocks releases | Medium | Dry run (step 25) before PAT revocation; rollback path. |
| Agents keep targeting `develop` from cached instructions | Medium | Update `AGENTS.md` in the same change; delete `develop` (step 28). |
| CHANGELOG drift on `release/X.Y` patches | Low (D2 = latest only) | D3 forward-port PR. |

## Sources

- [Pull request merge method rule GA, GitHub changelog 2025-03-24](https://github.blog/changelog/2025-03-24-enterprise-custom-properties-enterprise-rulesets-and-pull-request-merge-method-rule-are-all-now-generally-available)
- [About merge methods on GitHub](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/about-merge-methods-on-github)
- [Available rules for rulesets](https://docs.github.com/en/enterprise-cloud@latest/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)
- [Deployments and environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
- [Managing environments for deployment](https://docs.github.com/en/enterprise-server@3.10/actions/deployment/targeting-different-environments/managing-environments-for-deployment)
- Repo: `docs/branching-and-releasing.md`, `docs/release.md`, `.github/workflows/*`, `.github/dependabot.yml`, `scripts/cutover-branch-settings.sh`, `AGENTS.md`
- Source assessment doc: "Componode branch & release strategy assessment" (Claude Docs, 2026-11-27)
