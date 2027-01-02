# CI/CD speed and change-aware validation

> **Research tracking**
> - **Status:** `partially-implemented`
> - **Grilling:** `complete`
> - **Decisions:** `ADR-140`, `ADR-141`
> - **Implementation:** `specs/110-release-safety`, `specs/111-quick-wins-green-main`, `specs/112-template-database`, `specs/113-change-based-skipping`
> - **Refreshed by:** none
> - **Superseded by:** none
> - **Next action:** `review-evidence`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** Release safety, quick wins, template databases, and report-only change classification shipped; enforcement still awaits the required 30-PR evidence review and a separate specification decision.

**Purpose:** propose how to shorten CI, drop unnecessary work, and scale validation to what a change touches.
**Scope:** `.github/workflows/*`, repository rulesets, test and image setup. Documentation only as a research artifact; the tracking block above carries current implementation status.
**Measured:** 2027-01-01, from the last 200 workflow runs, job/step timings, the live rulesets and the Actions cache.

## 1. Findings

| Fact | Value |
| --- | --- |
| CI on a pull request, wall clock | median 19.2 min, p90 23.7 min |
| Same workflow when runners are free | about 8–11 min |
| Longest wait for a runner in a contended run | 6–13 min |
| Runner time per CI run | about 64 runner-minutes |
| Backend integration shard | up to 390 s (shard 6: 127–191 s) |
| Playwright desktop shard | image build 58–223 s, tests 150–290 s, teardown 21 s |
| Browser smoke job | about 455 s |
| Actions cache | 12.4 GB active, 1,435 entries, limit 10 GB |

1. **Queueing is the largest part of wall-clock time.** One PR starts 15 jobs (CI and CodeQL) and the Free plan runs 20 at once ([limits](https://docs.github.com/en/actions/reference/limits)). Two open PRs already queue.
2. **Integration tests spend their time on setup.** `startTestDb()` (`packages/backend/test/helpers/testcontainers.ts`) starts a new Postgres container and runs 42 migrations on every call, and 85 files call a `beforeEach`. Trivial tests such as a wrong-password login take about 2.8 s. That container start plus migrations is the cause is an inference from the code; profile it before building the fix.
3. **The image cache is over its limit.** Every PR and four parallel jobs write the same `type=gha,mode=max` scopes, so eviction removes entries that later runs need. Build time varies from 58 s to 223 s.
4. **Every change runs everything.** Of the last 100 commits on `main`, 19 listed no files, 39 touched product code, 15 dependencies, 6 CI or scripts, 4 only Playwright, and 17 only docs, specs or agent files.
5. **`main` fails too often.** 6 of 39 completed CI push runs on `main` since 2026-12-02 failed (15%), although the rulesets require PRs to be up to date and green before merging.

| Commit | Failure | Reading |
| --- | --- | --- |
| `0fd5a12c` | audit, and a sessions sort test with fixed expiry dates | new advisory; test bug |
| `671231b9` | concurrent settings toggle returned 500 (`driver has already been destroyed`) | race |
| `21ba7da7` | `No such image: postgres:16.11-alpine` | test infrastructure |
| `971af8d4` | TLS certificate import, expected one edge, got none | looks intermittent; not reproduced |
| `f985d7ee` | Playwright list standards, failed on retry too | looks intermittent; not reproduced |
| `f9ade634` | Playwright component group detail, failed on retry too | looks intermittent; not reproduced |

A red `main` blocks release preparation, and would block the publish gate in 8.2. Fix this alongside that gate: pull the Postgres image in a step before the integration tests, record each failure as an issue, and track the pass rate.

### 1.1 Targets (proposed, to be agreed)

| Measure | Today | Target |
| --- | --- | --- |
| PR feedback, median wall clock | 19.2 min | under 10 min |
| Release request to published | 65 min (v1.3.0) | under 20 min, not counting approval wait |
| CI pass rate on `main` pushes | 85% | at least 95% |

## 2. Speed-ups that keep today's coverage

Ordered by expected effect. Savings are estimates until measured.

| # | Change | Expected effect |
| --- | --- | --- |
| S1 | One Postgres container per Vitest run; migrate a template database once; each `startTestDb()` does `CREATE DATABASE … TEMPLATE`. Migration tests keep an empty database. | Shards several times faster; then 6 shards can drop to 2–3, freeing runner slots |
| S2 | Write the Docker cache only from `main`, from one job; PRs only read it | Cache stays under 10 GB; fewer cold builds |
| S3 | Give the 8 mock services one shared image (all build `Dockerfile.mocks` identically) | 11 cache scopes become 4 |
| S4 | Add `docs/`, `docs-site/`, `playwright/`, `.github/`, `.changeset/`, `.claude/`, `.agents/` to the root `.dockerignore` | Edits there stop invalidating the app and agent build layers |
| S5 | Tear the e2e stack down with a zero stop timeout in CI (the 21 s is probably services ignoring SIGTERM; not verified) | About 20 s per e2e job |
| S6 | Rebalance desktop shards (shard 3 is usually the slowest by 60–120 s) | Shorter critical path |
| S7 | `release-publish.yml`: remove the host `pnpm install` and `pnpm build`. The Docker build compiles from source and `.dockerignore` excludes `dist`, so the host output is unused. | Shorter publish job |
| S8 | `docs.yml`: when `skip_deploy` is true, skip installing and building both sites too | Removes builds that are thrown away |
| S9 | `docs.yml`: add `paths` to the `main` push trigger (safe, it is not a required check; tag pushes ignore path filters) | No site rebuild for code-only merges. The `/dev/` build label then shows the last docs-affecting SHA |
| S10 | `scorecard.yml`: drop the `release/**` push trigger, since publishing works only from the default branch | Minor |

S1 and S2 matter most. The e2e jobs stay the critical path after S1, so S2, S3 and S6 are needed too.

S1 fits ADR-135, which names template databases as the next step. Going below 6 shards needs an ADR-135 amendment and a change to `validate-ci-speed-config.mjs`, which enforces 6–8.

### 2.1 Build the e2e images once (follow-on to S2–S4)

The three desktop shards and the browser smoke job each build the same images (58–223 s per job). S1 does not help them, and S2–S4 only make each build cheaper. One build job could feed all four:

| Way to share | Trade-off |
| --- | --- |
| Workflow artifact (`docker save`, `docker load`) | No extra permissions; works for fork PRs. The runner image includes browsers, so transfer may cost as much as a warm build |
| Push to GHCR, pull by digest | Reuses layers better, but needs `packages: write`, which fork PRs do not get |

This mainly saves runner minutes. Wall-clock time may not improve, because four jobs wait for the build and still transfer the images. Image sizes and transfer times are not measured. ADR-135 decision 7 starts with cache reuse, not publication: do S2–S4, re-measure, then try the artifact option on one run.

## 3. Change-aware validation

### 3.1 Conflict with a ratified ADR

**ADR-135 decision 1 forbids impact-only test selection** on PRs and pushes. This section needs an amendment first. The suggested wording keeps full validation for anything that can change runtime behavior, and keeps full validation on every push to `main` and `release/**`.

### 3.2 What rulesets can and cannot do

A ruleset's required status checks apply to a branch pattern; they [have no path condition](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets). "Restrict file paths" is a push rule that blocks commits, not a way to vary checks.

So keep the five required contexts unchanged (`check`, `e2e`, `dependency-review`, both `Analyze (…)`) and make the workflows decide what each one runs. The rulesets need no edit.

### 3.3 Change classes

A `changes` step in the existing `ci-config` job runs a repository script over `git diff --name-only <base>...<head>` (no third-party action). Each file gets one class, the first that matches; the PR runs the union of their lanes. `ci-config`, `dependency-review` and the aggregates always run. Unmatched paths are **full**.

| Class | Paths | Runs | Skips |
| --- | --- | --- | --- |
| inert | `researches/`, `specs/`, `.specify/`, `.agents/`, `.claude/`, `.devin/`, `.changeset/`, `AGENTS.md`, `CLAUDE.md`, `LICENSE`, `.gitignore` | nothing else | everything else |
| docs | `docs/`, `docs-site/`, other root `*.md` (`README.md`, `CONTEXT.md`), `.env.example`, `docker-compose.yml` | dependency build, `docs:*:check`, docs build, the two tests that read `docs/` | lint, typecheck, other tests, e2e, CodeQL |
| repo automation | `.github/dependabot.yml`, `codeql.yml`, `scorecard.yml`, `docs.yml`, `release*.yml` | CodeQL `actions`, CI topology validators | everything else |
| e2e harness | `playwright/` | e2e, Playwright config validators | static, unit, integration |
| package tests | `packages/*/test/` | lint, typecheck, the suite that owns the file | e2e, image build |
| frontend | `packages/frontend/` except `package.json` (that is full) | static, unit, e2e, CodeQL `javascript-typescript` | integration |
| image | `Dockerfile*`, `.dockerignore` | image build, e2e | unit, integration (they run on the runner, not in the image) |
| full | everything else, including backend, core, importers, agent, manifests, lockfile, `ci.yml`, `.github/ci/`, `scripts/` | everything | nothing |

Also split two checks by what they inspect:

- **CodeQL:** analyze `javascript-typescript` only when JS or TS files changed, and `actions` only when `.github/` changed.
- **`pnpm audit`:** run it when a manifest or the lockfile changed, on pushes, and on a new daily schedule. A new advisory then shows up on `main` without failing unrelated PRs.

Docs are not inert because tests read them: `api-docs-contract.test.ts` checks `docs/openapi.yaml`, and `importer-openshift/test/rbac-coverage.test.ts` reads `docs/importers/openshift.md`. Any new test that reads a file outside its package must be added to the classifier.

Examples from history: [#395](https://github.com/Componode/componode/pull/395) is docs class; [#393](https://github.com/Componode/componode/pull/393) (one changeset), [#371](https://github.com/Componode/componode/pull/371) (`.gitignore`), [#313](https://github.com/Componode/componode/pull/313), [#297](https://github.com/Componode/componode/pull/297) and [#266](https://github.com/Componode/componode/pull/266) (research only) are inert.

The docs class still needs a build: the `docs:*` scripts and the API contract test import workspace packages from their `dist` output.

### 3.4 Traps to avoid

1. **No workflow-level `paths` on required checks.** The check stays "Pending" and [blocks the merge](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks). A job skipped by `if` reports success.
2. **Do not skip the CodeQL matrix at job level.** The matrix name is not expanded for a skipped job, so `Analyze (actions)` would never report. Gate the init and analyze steps instead.
3. **The aggregates must stay fail-closed.** `evaluate-check.mjs` accepts `skipped` only when `ci-config` succeeded and said that lane is not required.
4. **`validate-ci-speed-config.mjs` must learn the new rules**, including a test of the path classifier.
5. **Pushes and schedules always run full.** `release.yml` relies on `check` and `e2e` for the branch head.
6. **The classifier must not judge itself.** Run the base branch's copy of the script, or a PR that edits it can skip its own checks.
7. **Renames and deletions must count.** Use `git diff --no-renames --name-only`, so that moving code into `docs/` also lists the old path. The checkout needs enough history for the merge base (`fetch-depth: 0`).
8. **Try it before trusting it.** For a few weeks, only report what would be skipped, run everything, and compare with what failed.

## 4. Waste by situation

### 4.1 Example: research-only PR

[#396](https://github.com/Componode/componode/pull/396) adds 650 lines in three `researches/` files. Nothing builds or tests them.

| Round | Trigger | Runner time | Result |
| --- | --- | --- | --- |
| 1 | the research commit | about 56 min | failed at `pnpm audit`, 29 s into the static job; every other job still ran |
| 2 | merge of `main` to pick up the fix | over 75 min | one e2e shard still running after 22 min at 06:50 UTC on 2027-01-01 (its test step normally takes about 3) |

The shard was cancelled by hand after about 33 minutes, and the second attempt passed in about 5. The PR has since merged.

Under the inert class each round is a few short jobs.

### 4.2 Other causes

| Situation | Evidence | Change |
| --- | --- | --- |
| A cheap check fails but expensive jobs run on | [#354](https://github.com/Componode/componode/pull/354): type check failed, then integration, unit and e2e jobs ran and failed too | Make integration and e2e `needs` a short preflight (install, lint, typecheck). Costs about 1–2 min on green runs. Aggregates still fail on skipped lanes |
| A job hangs | the #396 shard above; e2e allows 45 min and the other CI jobs set no limit (default 6 h) | `timeout-minutes: 15` on test jobs |
| Dependency bumps arrive one by one | 14 of 15 open PRs are Dependabot; CodeQL `init`, `analyze` and `upload-sarif` are three PRs, and two fail CodeQL (probably the version split; not checked) | Add `groups` for `github-actions` (keep `codeql-action/*` together) and for production minor updates |
| Each merge outdates every open PR | strict up-to-date rulesets; 15 PRs open | merge queue (section 5), or merge related bumps as one group |
| Release preparation runs the pipeline repeatedly | #393 (one changeset file) ran full CI before the #394 version PR did | inert class covers the changeset PR; keep the version PR and `main` pushes full |

The grouping, preflight and timeout changes keep coverage, so they need no ADR-135 amendment.

## 5. Optional policy change: merge queue

Both rulesets set `strict_required_status_checks_policy: true`, so each merge makes every other open PR update and rerun all of CI. A merge queue on `main` tests the merged result instead.

- Needs a `merge_group` trigger in CI and CodeQL, and handling for `dependency-review`.
- [Cannot be used with wildcard patterns](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue), so not `release/*`.
- Availability for this public, Free-plan organization was not confirmed from the docs pages read; check it in the ruleset UI.
- It changes the merge flow of ADR-134, so it needs its own decision.

## 6. Replay over the last 40 pull requests

Sample: #360–#399, all states, with every CI and CodeQL run (66 CI runs). "Saved" removes the jobs that section 3.3 would skip, so it is an upper bound. One e2e job that had not finished is not counted.

| Classes in the PR | PRs | Runner-minutes | Saved |
| --- | --- | --- | --- |
| full | 26 | 3,095 | 61 |
| inert | 4 | 356 | 352 |
| automation | 3 | 197 | 189 |
| image | 2 | 188 | 111 |
| docs | 1 | 132 | 124 |
| e2e harness | 2 | 130 | 77 |
| package tests | 1 | 66 | 30 |
| mixed, without full | 1 | 70 | 35 |
| **Total** | **40** | **4,234** | **977 (23%)** |

What this changes in the plan:

1. **Change classes are worth about a quarter, not more.** 26 PRs are full and use 73% of the minutes. S1 and the image work (S2–S4, section 2.1) matter more.
2. **Repeat rounds are 39% of CI minutes** (1,574 of 4,076): 14 from new commits (840 min), 9 from Dependabot rebases or recreations (567 min), 3 from merging `main` (168 min).
3. **Dependabot PRs are 16 of the 40 and about 39% of all minutes.** Most change manifests and the lockfile, so paths cannot safely narrow them. Group more, and consider `rebase-strategy: disabled` so that a PR is rebased only when someone is about to merge it. #384 ran CI 5 times and #383 4 times.
4. **The preflight gate is worth less than it looks.** Only 4 of 66 runs failed the static job; the integration and e2e jobs in those runs used 230 min (5%). It adds 1–2 min to every green run, so do it after S1 or not at all.
5. **A 15-minute timeout is safe.** The slowest successful job took 613 s.
6. **Superseded runs are not the problem, but flakiness is a problem.** Cancelled jobs used 20 min. The PR sample showed no re-attempts and 4 failures in 396 integration jobs, but it hides what `main` pushes show: see finding 5 in section 1.
7. **Release version PRs (#392, #394) are a possible extra class.** They change version fields and changelogs, and `main` pushes still run full. Detecting that needs a content check, not a path rule; low priority.

## 7. Suggested order

1. Publish gate (8.2) together with the fixes for failures on `main` (finding 5).
2. Timeouts, Dependabot groups and rebase strategy, S2–S4 and S7–S8, and the empty-release and changeset checks: small, independent, no ADR change.
3. S1, measured with a short spike on three or four files. It is the largest single speed change for the 26 full PRs.
4. Re-measure against 1.1; then S5, S6, the shard counts, section 2.1, native ARM builds and the preflight gate.
5. Amend ADR-135; run section 3 in report-only mode, then enforce it.
6. Amend ADR-134 for the rest of 8.2; decide on the merge queue and the agent rules (section 9).

## 8. Release process

### 8.1 What happened in v1.2.0 and v1.3.0

| Release | Tag created (UTC) | CI on the released commit finished |
| --- | --- | --- |
| v1.2.0, 2026-12-05 | 08:14 | 08:21 |
| v1.3.0, 2026-12-30 | 07:26 | 07:32 |

`release-publish.yml` does not read check results. Only `release.yml` does, and it checks the commit before the version bump.

v1.3.0 took 65 minutes:

| Time (UTC) | Step | Avoidable |
| --- | --- | --- |
| 06:36–06:43 | [#392](https://github.com/Componode/componode/pull/392) opened with an unchanged version, then closed | yes |
| 06:44–07:00 | [#393](https://github.com/Componode/componode/pull/393) added the missing `componode` changeset, with full CI | yes |
| 07:00–07:12 | waited for CI on `main`; one preparation attempt failed on a running check | partly |
| 07:13–07:21 | version PR [#394](https://github.com/Componode/componode/pull/394), full CI | largely |
| 07:21–07:26 | production approval | no |
| 07:26–07:41 | publish, 13 of the minutes in the multi-platform image build | partly |

### 8.2 Enforced flow

| Step | Who | Gate |
| --- | --- | --- |
| Request | maintainer or developer runs **Release** | changesets name `componode`; the computed version is higher than the current one; `main` is green |
| Version PR | release app opens, human merges | a guard in `check`: only a `chore/version-v*` PR from the release app changes the version, and it touches only release files |
| Verify | automatic | the commit to publish is the one that changed the version, and `check`, `e2e` and CodeQL passed on that exact SHA |
| Approve | `production` reviewer | runs only after verify |
| Publish | automatic | build, smoke-test the image, create the tag, push, attest, release |

The guard sits inside `check`, so the rulesets need no edit. Verifying the version-bump commit makes a merge freeze unnecessary: today a later merge made before the tag exists also counts as a pending release. The guard also covers `release/X.Y`, so patch versions must go through the Release workflow. These conditions amend ADR-134.

How the parts behave:

- **Waiting for CI.** A verify job that runs before the `production` job polls the check runs of the exact SHA, about 10 minutes today. Polling is simpler than `workflow_run` because CI and CodeQL are separate workflows.
- **Tag order.** Today the tag is created before the build, so a failed build leaves a permanent tag without a release. Create it only after the smoke test.
- **Tested versus released.** E2E tests a separate build of the same code, so the published image is never tested. The smoke test on the publish build closes part of that gap; promoting one tested image would close it fully, at the cost of a registry push from CI.
- **Repair path.** The manual republish run must pass the same verify job.
- **Rollback.** Not described today. Document how to move `latest` back to the previous digest and how to mark a release as bad; tags stay immutable and the fix ships as a new patch version.
- **Image tarball.** The release asset is pulled on an amd64 runner, so it holds only amd64. Say so in its name or notes, or publish one per platform.

Smaller items: `scripts/smoke-test.sh` is run by no workflow and needs to target the newly built image; building arm64 on a native ARM runner should cut most of the image build (not measured); the host `pnpm build` in publish is unused; #394 changed 45 files, mostly versions and changelogs of private packages, which could be dropped once nothing is shown to rely on them.

## 9. Agent instructions

`AGENTS.md` never tells an agent to add a changeset, and neither `speckit-auto` nor the PR template mentions one. That rule is only in `docs/branching-and-releasing.md` and `.changeset/README.md`. This likely contributed to the sub-package-only changesets behind #392.

Proposed addition under `AGENTS.md` "Branching & Release Model":

```markdown
### Release rules for agents

- A user-facing change ships a changeset in the same PR, and it MUST name
  `"componode"`. A changeset naming only `@componode/*` packages does not
  move the product version.
- Never edit `version` in any `package.json`, or any `CHANGELOG.md`, by
  hand. The Release workflow owns them.
- Release only through the Release workflow, and only when the user asks.
  Never create tags, GitHub Releases or images yourself.
- Never merge a version PR and never approve a `production` deployment,
  even when your credentials allow it. Stop and hand the step to a human.
- Do not start a release while checks on the target branch are running or
  failing. Report which check blocks it.
```

Instructions guide agents but do not stop them. An agent using a maintainer's `gh` login can merge a PR, and `production` allows self-review, so it may also be able to approve a deployment (not tested). Harder limits, in order of strength:

1. The CI and publish gates in 8.2, which apply to everyone.
2. A separate token for agents without deployment-approval or merge rights.
3. `permissions.deny` rules in `.claude/settings.json` for `gh pr merge`, tag pushes and deployment-approval calls. This covers only Claude Code, and command patterns can be worked around.

## 10. Grilling decisions

### Round 1 (2027-01-01)

1. When goals conflict: never publish unverified code, then faster PR feedback, then fewer runner minutes.
2. GitHub Free plan and GitHub-hosted runners only.
3. Design for one human maintainer for the next year.
4. Publishing requires `check`, `e2e` and CodeQL green on the exact released commit, with no override (amends ADR-134).
5. Fix the causes of failures on `main` and add no test retries. The gate does not wait for those fixes.
6. Amend ADR-135: a check may be skipped only when the changed files cannot affect what it verifies. Start with the inert and docs classes; `main` pushes run everything.
7. Agents keep full access, limited by written rules. Move to technical restrictions if that proves insufficient.

### Round 2 (2027-01-01)

8. The publish gate waits inside `release-publish.yml`, before the approval request. A failure stops the run. The repair run and `release/X.Y` pass the same gate.
9. Only the commit that changed the version is publishable, and only the release app's PR may change the version (guard in `check`).
10. Publish builds, smoke-tests, then creates the tag and pushes. No promotion of a CI-built image.
11. Every changeset names `componode`, checked on PRs; an unchanged version is rejected; sub-package versions are no longer bumped; the agent reports the product version.
12. Add the section 9 rules to `AGENTS.md`. One unasked version-PR merge, deployment approval, tag or release run by an agent moves agents to a restricted token.
13. Dependabot: group GitHub Actions and production minor updates, majors separate, automatic rebasing off.
14. No merge queue for now; keep strict up-to-date rules.
15. Change classes run report-only until 30 PRs show nothing skipped that failed because of the PR.
16. Targets in 1.1 are accepted as reported goals, not gates.

### Round 3 (2027-01-01)

17. Record the decisions as ADR-140 (release gates) and ADR-141 (change-aware validation), and add the agent release rules to `AGENTS.md`. No workflow or application code on this branch.
18. Implement as four specs, in this order, replacing the order in section 7: release safety; quick wins and a green `main`; template database; change-based skipping, report-only first.
19. Drop the preflight gate. Share e2e images only if builds are still slow after the second spec. Native ARM builds and amd64 tarball labelling go in the first spec. Rollback is a documented manual procedure. The dependency audit also runs daily on `main`.
