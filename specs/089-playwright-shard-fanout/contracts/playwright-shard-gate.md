# Contract: Playwright Shard Gate

**Feature**: `089-playwright-shard-fanout`
**Date**: 2026-12-03

This contract is the externally visible repository-automation interface for
spec 089. It is not an application API and does not change `docs/openapi.yaml`.

## Required check context

Consumers: GitHub branch rulesets, release preparation, maintainers, agents.

- The end-to-end correctness context is exactly `e2e`.
- Desktop shard and browser-smoke lane names are internal topology and MUST
  NOT be added to branch rulesets as replacements for `e2e`.
- The `check`, dependency-review, and CodeQL gate contracts are unchanged.
- Human merge authority and the anti-auto-merge boundary are unchanged.

## Fan-out lane contract

The end-to-end workflow contains these logical lane types:

| Lane | Required role | Project selection | Parallelism |
|------|---------------|-------------------|-------------|
| `e2e-desktop` matrix leg | Full Chromium coverage shard | `--project=chromium-desktop` | Built-in `--shard=<index>/<count>` |
| `e2e-browser-smoke` | Firefox/WebKit smoke evidence | `--project=firefox-smoke --project=webkit-smoke` | No shard flag |

The initial desktop shard count is three and is centralized in
`.github/ci/playwright-desktop-shards.json`. A matrix generated from that file
is the only source of shard index/count pairs in the workflow.

## Coverage contract

1. Every `chromium-desktop` test remains required exactly once across the
   complete desktop shard set.
2. Firefox and WebKit smoke coverage remains required in the separate smoke
   lane with unchanged `@smoke` selection semantics.
3. Desktop shards MUST NOT execute Firefox or WebKit projects.
4. The smoke lane MUST NOT execute `chromium-desktop`.
5. No lane may use impact-only selection, smoke-only substitution for full
   coverage, cached test outcomes, or deliberate coverage skips.
6. Existing responsive-coverage obligations from spec 088 remain part of the
   desktop suite and therefore shard like every other desktop test.

## Workload isolation contract

- Every lane that starts browser tests uses its own Compose workload stack.
- Compose project identity is either the default local `componode-pw` or a
  safe lowercase workload-prefixed lane name beginning `componode-pw-`.
- The normal `componode` project and unscoped/arbitrary project names remain
  forbidden.
- Parallel lanes use distinct project names.
- Lane host-port assignments are deterministic and non-conflicting when lanes
  share a host; explicit local port overrides remain supported.
- Teardown targets only the active workload project.
- Inside each workload stack, `workers: 1` and `fullyParallel: false` remain
  the execution contract.

## Retry and flake-policy contract

- The existing Playwright retry count remains `1`.
- No retry, timeout, flake-quarantine, or test-selection policy changes are
  introduced.
- A retry is contained inside its lane and never causes another lane's
  workload to rerun.

## Image build contract

- Every browser lane materializes the ten workload images in its runner-local
  Docker store through the slice-2 Buildx Bake path.
- Image-specific GitHub Actions cache scopes remain as defined by slice 2.
- Images are loaded locally and not pushed/published.
- Correctness never depends on cache hit success; cache-export errors remain
  non-blocking where slice 2 already made them non-blocking.
- Dockerfiles, image contents, Compose service build definitions, and GHCR
  publication behavior are unchanged.

## Timing evidence contract

A valid run produces report-only timing evidence:

- one image-build timing artifact per browser lane;
- one total-lane timing artifact per browser lane;
- one aggregate evaluation timing artifact;
- GitHub Step Summary rows produced by the existing timing writer.

Timing data is measurement input for maintainers. It MUST NOT become a hard
correctness failure threshold in this slice.

## Static validation contract

`node scripts/ci/validate-playwright-shard-config.mjs` is the cheap pre-flight
oracle for this slice. It MUST fail when any of the following are true:

- the centralized desktop shard config or matrix generator is absent/invalid;
- desktop lanes do not use built-in sharding with matrix index/count;
- desktop lanes omit the explicit `chromium-desktop` project filter;
- the separate smoke lane is absent or omits either smoke project filter;
- aggregate `e2e` is absent, executes tests directly, lacks `if: always()`, or
  does not evaluate every required dependency fail-closed;
- lane compose-project or lane-index isolation inputs are absent;
- selective-test or wall-clock budget mechanisms are introduced.

Existing validators remain part of the contract:

- `validate-ci-speed-config.mjs` protects the `check` fan-out topology and no
  longer asserts an unsharded e2e topology.
- `validate-docker-cache-config.mjs` protects manifest-first Docker layering
  and the Buildx cache handoff in the browser lanes.
- `validate-playwright-viewport-config.mjs` protects the consolidated project
  set, responsive coverage markers, serial execution, and unchanged retry
  policy.

Static validation is necessary but not sufficient; complete workload execution
and the PR's own CI run remain the behavioral gate.

## Workflow evidence contract

A valid implementation PR run shows:

- exactly one required end-to-end context named `e2e`;
- three initial `e2e-desktop` matrix legs plus one separate
  `e2e-browser-smoke` lane;
- distinct lane compose project identities in logs;
- no Firefox/WebKit rows in desktop shard logs and no desktop rows in smoke
  logs;
- full desktop coverage distributed across shards without intentional skips;
- timing artifacts/summaries for lanes and aggregate;
- no lane failing because a wall-clock budget was exceeded.

## Explicit non-contracts

The following are not part of this slice and must not be inferred:

- per-test namespaced seed data or broader test-isolation redesign;
- curated or duration-aware shard assignment;
- parallel workers inside one workload stack;
- retry/flakiness-policy changes;
- impact-only or cached test outcomes;
- Docker image redesign, GHCR pre-publication, or boot/seed/enrollment fixed
  cost optimization;
- merge queue, auto-merge, umbrella integration branch, or `develop` branch;
- application UX/API/backend behavior changes;
- hard wall-clock correctness gates.
