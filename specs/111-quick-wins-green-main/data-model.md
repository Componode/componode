# Data Model: Quick Wins and a Green Main

**Date**: 2027-01-01
**Spec**: [spec.md](spec.md)

This feature does not add application database tables or product API resources.
Its entities are CI automation contracts derived from workflow events, file
paths, image identities, cache scopes, test files, and failure evidence.

## Entity: Trunk failure disposition

| Field | Source | Rules |
|---|---|---|
| `category` | CI research failure table | One row per researched recurring failure category |
| `observedFailure` | research/run evidence | Short factual description; no secrets |
| `recheck` | implementation-time command or inspection | Must name evidence; may be local, historical, or CI-observed |
| `disposition` | derived | `already-fixed`, `fixed-here`, or `monitor-intermittent` |
| `fix` | commit or this feature's change | Required for reproduced/fixable infrastructure or test causes |
| `monitoring` | text | Required for non-reproducing intermittent categories |

State meanings:

```text
already-fixed       a merged commit already fixed the cause; evidence maps to the failure
fixed-here          this feature fixes a reproduced or still-present cause
monitor-intermittent targeted evidence did not reproduce it; no speculative fix is justified
```

**Invariant**: `monitor-intermittent` never means "closed forever"; it means
track future occurrences and do not hide failure with retries.

## Entity: Validation timeout

| Field | Rules |
|---|---|
| `job` | Every job in `.github/workflows/ci.yml` |
| `timeoutMinutes` | Exactly 15 for CI validation/e2e jobs covered by the research evidence |
| `purpose` | Hang guard only; never a performance budget or correctness signal |

**Invariant**: A timeout does not replace investigation. It converts an
unbounded hang into prompt failure evidence.

## Entity: Dependency audit requirement

| Field | Source | Rules |
|---|---|---|
| `eventName` | GitHub Actions event | Push/schedule always require audit |
| `changedFiles` | PR diff using `git diff --no-renames --name-only` | Renames/deletions count |
| `dependencyMetadata` | path classifier | Any package manifest, lockfile, pnpm workspace/config metadata |
| `required` | derived | `true` on push, dependency metadata, unknown diff, or classifier failure |

Transition table:

| Condition | `required` |
|---|---|
| push event | true |
| pull request with dependency metadata changed | true |
| pull request with known non-dependency diff | false |
| pull request diff cannot be established | true |

**Invariant**: audit skipping is allowed only for a known ordinary PR diff;
uncertainty always audits.

## Entity: Dependency update group

| Field | Rules |
|---|---|
| `ecosystem` | npm, github-actions, or docker |
| `groupName` | Stable human-review label |
| `dependencyType` | npm production/development where applicable |
| `updateTypes` | minor/patch groups only |
| `majorPolicy` | majors remain outside groups and arrive separately |
| `rebaseStrategy` | `disabled` for every update entry |

**Invariant**: grouping reduces review/validation noise but does not disable
security updates, dependency-review, or audit.

## Entity: Reusable image identity

| Field | Rules |
|---|---|
| `name` | `app`, `agent`, `mocks`, or `runner` |
| `imageTag` | `componode-pw/<name>:local` (`mocks` uses the singular shared mocks tag) |
| `cacheScope` | `componode-pw-<name>` |
| `buildCarrier` | Compose service that declares the build |
| `consumers` | One or more runtime services |

Current mapping:

| Identity | Build carrier | Consumers |
|---|---|---|
| app | `app` | `app` |
| agent | `agent` | `agent` |
| mocks | `mock-github` | all eight `mock-*` services |
| runner | `runner` | `runner` |

**Invariant**: services sharing the mocks image may differ at runtime but not
in image content. Any future service-specific image content requires an
explicit new identity rather than a hidden divergent build.

## Entity: Cache writer

| Field | Rules |
|---|---|
| `job` | `e2e-desktop` only |
| `matrixIndex` | exactly `1` |
| `event` | exactly `push` |
| `ref` | exactly `refs/heads/main` |
| `writes` | `cache-to` for the four reusable identities |

Negative invariants:

- pull requests emit no `cache-to`
- `release/**` pushes emit no `cache-to` in this quick-win design
- desktop shards 2+ emit no `cache-to`
- `e2e-browser-smoke` emits no `cache-to`
- every lane may emit `cache-from`

## Entity: Desktop shard assignment

| Field | Rules |
|---|---|
| `count` | From `.github/ci/playwright-desktop-shards.json`; currently 3 |
| `files` | All `playwright/tests/**/*.spec.ts`, POSIX-normalized and sorted |
| `weight` | Initial objective proxy: file line count |
| `assignment` | Greedy least-loaded file-to-shard mapping |

Invariants:

```text
union(shard files) == all desktop spec files
intersection(any two shards) == empty
every shard is non-empty when file count >= shard count
```

The aggregate `e2e` job, the `chromium-desktop` project, serial in-stack
execution, and existing retry count are unchanged.

## Entity: Documentation publication decision

| Field | Source | Rules |
|---|---|---|
| `event` | push/create | Push path filter applies to ordinary branch pushes; tag behavior remains intact |
| `paths` | workflow trigger | Conservative docs-output/build input list |
| `prodRef` | highest stable tag | Required; no fallback to unreleased production docs |
| `skipDeploy` | pre-release detector | True when main declares an unreleased higher version |
| `buildOutput` | production+development docs | Must not be produced when `skipDeploy=true` |

Transition:

```text
skipDeploy=false -> install/build/validate/upload/deploy as before
skipDeploy=true  -> detect/audit only; no discarded install/build/upload/deploy
```

## Entity: Scorecard trigger scope

| Field | Rules |
|---|---|
| `schedule` | unchanged |
| `branch_protection_rule` | unchanged |
| `push.branches` | `main` only |
| `job condition` | no `release/` branch inclusion |

**Invariant**: exceptional patch-line pushes do not trigger scorecard analysis
merely because of their branch pattern.

## Entity: Timing evidence

| Field | Rules |
|---|---|
| `baseline` | Research measurements and current CI observations |
| `postChange` | PR or post-merge observations where available |
| `unmeasured` | Explicit label required when real behavior cannot be observed before merge |
| `decision` | Whether image builds remain dominant enough to justify cross-job sharing later |

**Invariant**: broad CI latency targets are not declared met from one optimized
run or from unmeasured expectations.
