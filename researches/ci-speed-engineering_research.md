# CI Speed Engineering Research

> **Research tracking**
> - **Status:** `implemented`
> - **Grilling:** `complete`
> - **Decisions:** `ADR-135`
> - **Implementation:** `specs/086-ci-speed-fanout`, `specs/087-docker-build-cache`, `specs/088-narrow-viewport-consolidation`, `specs/089-playwright-shard-fanout`, `specs/112-template-database`
> - **Refreshed by:** none
> - **Superseded by:** none
> - **Next action:** `none`
> - **Last reviewed:** 2027-01-02
> - **Resolution:** The ratified CI-speed implementation sequence shipped, with the deferred template-database redesign completed later; remaining measurement or tuning is not an approved implementation slice.

> **Implementation status (2026-12-03):** The ADR-135 implementation sequence is complete: `086-ci-speed-fanout` shipped check fan-out/backend sharding/timing/cancellation, `087-docker-build-cache` shipped manifest-first layering and Buildx GitHub Actions cache, `088-narrow-viewport-consolidation` shipped intentional responsive coverage, and `089-playwright-shard-fanout` shipped desktop sharding plus browser-smoke fan-out. Remaining work is measurement/tuning and explicitly deferred redesigns, not another ratified phase-1 slice.

> **Purpose**: Quantify and design the optimization of the CI feedback loop —
> the `check` and `e2e` gates on develop PRs currently cost ~25–30 minutes
> wall clock each, which the team correctly identifies as a development-
> velocity problem now that both are required checks (spec 084).
>
> **Scope**: Speed engineering only. The gate semantics themselves — full
> e2e required on every develop PR — are **not** up for renegotiation in
> this document; the design review that motivated it concluded that
> impact-based test selection is technically unsafe for this suite and that
> promotion-only testing violates the compliance-invariant of the two-branch
> model. Those rejections are recorded here with their reasoning so the
> grilling session can challenge them with evidence rather than rediscovery.
>
> **Relationship to existing work**: Follows spec 084 (two-branch release
> strategy, which made `e2e` a required check) and issue #294 (first-ever
> CI e2e runs exposing latent suite defects — the debugging loop that
> quantified how painful slow CI iterations are).

---

## Reassessment under trunk-based branching — 2026-12-02

This section supersedes the stale branch and merge framing below. The
original measurements and design notes are retained as the historical
baseline, but ADR-134 and spec 085 are now authoritative for branching,
release publication, and merge automation.

### Vocabulary sharpened by the trunk model

- **PR gate**: the branch-ruleset required contexts that must pass before a
  pull request can merge into `main` or `release/**` — currently `check`,
  `e2e`, `dependency-review`, `Analyze (javascript-typescript)`, and
  `Analyze (actions)`.
- **Release gate**: the separate `release.yml` verification that the branch
  head has green `check`, `e2e`, and CodeQL runs before a version PR is
  opened.

These are related but not identical controls. Any job rename, matrix, or
sharding design must account for both.

### What remains applicable

- The core problem is unchanged: CI feedback is still slow enough to damage
  iteration velocity.
- Full `e2e` remains part of the PR gate for `main` and `release/**`; this
  work must optimize execution speed rather than weaken coverage semantics.
- The Playwright suite still runs serially because seeded catalog state and
  mock-control-plane scenarios are shared and mutable. Sharding across
  independent stacks remains the valid parallelism boundary.
- O1 (Docker layer caching), O3 (Playwright sharding across isolated
  stacks), O4 (browser-project rationalization), and O5 (per-test duration
  audit) remain valid candidates.
- Impact-based selective testing remains rejected: cross-cutting integration
  effects are the suite's purpose, and no reliable ownership mapping exists.
- Release-only e2e — the trunk-model successor to "promotion-only" testing —
  remains rejected. `main` is the only integration line and must remain
  releasable; deferring full coverage to release time would remove per-merge
  attribution and expose release preparation to accumulated failures.
- Smoke-only PRs with post-merge full e2e are even less attractive under the
  trunk model: they conflict with the active required-check ruleset and
  would require an explicit ADR-level governance reversal, not just a CI
  tuning decision.

### What is superseded or invalid

- Every reference to `develop` PRs, promotion, or the two-branch compliance
  invariant is obsolete. Read the modern equivalent as PRs targeting `main`
  or `release/**`, with release preparation verifying the branch head.
- O6 is invalid as written. Auto-merge is disabled repository-wide and a
  human merge click is a deliberate anti-automation control under ADR-134.
  "Fire PR, walk away" automation, including merge-queue-like behavior, is
  not a zero-cost ergonomic improvement; it is a separate governance decision
  and is out of scope for speed engineering unless explicitly re-ratified.
- The exact baseline numbers are stale. They remain evidence of the original
  pain, but new measurements must be collected before sizing implementation
  work.

### Current measurements — 2026-12-02 sample

Three recent CI runs show the same systemic pain with a different
distribution:

| CI run | Event | `check` total | `Test` step inside `check` | `e2e` total | e2e suite step |
|---|---|---:|---:|---:|---:|
| 46881681074 | push to `main` | ~29.5 min | ~27.4 min | ~24.2 min | ~16.5 min |
| 46876558859 | pull request | ~30.1 min | ~28.1 min | ~16.8 min | ~16.2 min |
| 46793606365 | pull request | ~23.2 min | ~21.6 min | ~14.8 min | ~14.2 min |

The e2e wall clock is often lower than the original 24–26 minute baseline,
but still above the proposed ≤10 minute target. The larger correction is in
`check`: dependency installation, lint, typecheck, build, and documentation
checks are no longer the dominant cost. The `Test` step dominates the job.

That step is expensive because backend integration tests currently include
114 files, run files serially, start a fresh testcontainers Postgres instance
per file, and replay the full migration set for each container. Therefore
the original O2 caching diagnosis is only partially applicable:

- `actions/setup-node` already caches the pnpm store for `check`.
- Turbo cache reuse exists within a job invocation but is not persisted as a
  cross-run CI cache.
- Even perfect caching does not help the common backend-changing PR, where
  backend tests must actually rerun.

A first duration harvest from run 46881681074 parsed 108 of the 114 backend
integration files. The parsed file durations sum to ~25.3 minutes, matching
the observed `Test` step. Vitest 5.1.2 already supports `--shard=<index>/<count>`,
so cross-runner sharding is available without a test-framework upgrade. Its
built-in sharder distributes hash-ordered files by count, not by duration.
Using that single run as an approximate model, before per-job setup overhead:

| Backend integration shards | Approximate longest shard |
|---:|---:|
| 2 | ~14.4 min |
| 4 | ~8.5 min |
| 6 | ~5.2 min |
| 8 | ~4.9 min |

Those numbers are directional, not acceptance data: six files were missing
from the parsed sample, durations come from one run, and Vitest's hash-based
assignment can imbalance shards. They are enough to show that cross-runner
sharding is a cheap first lever before deeper testcontainers restructuring.

The latest local Playwright JUnit sample is older (2026-11-27) but still
shows the structural cost distribution: ~5.3 minutes in `chromium-desktop`,
~4.6 minutes in `chromium-narrow`, ~1.0 minute in `webkit-smoke`, and ~0.6
minutes in `firefox-smoke`. Narrow-viewport duplication is therefore one of
the largest e2e coverage-design levers; smoke-browser coverage is already
small.

Additional evidence challenges the need for a broad narrow-viewport project
at all: `docs/ux.md` explicitly defers mobile/tablet support beyond the nav
drawer; only `product-map.spec.ts` and `component-relationships.spec.ts`
contain explicit horizontal-overflow or viewport assertions; and the
component-relationships test already resizes the page to 768px inside the
test itself. Several declared-edge specs branch on the project name only to
avoid collisions between duplicated desktop/narrow runs. This suggests that
most narrow-project execution is incidental functional duplication rather
than deliberate responsive-layout coverage.

Docker caching also has a Dockerfile-shape prerequisite. The root `Dockerfile`
and `Dockerfile.agent` currently `COPY . .` before `pnpm install`, so any
source change invalidates dependency installation layers even if buildx cache
is configured. Those Dockerfiles need manifest-first layering before caching
can reach its expected value. The Playwright mock and runner images already
copy manifests before sources.

### New required candidate — O7: backend integration-test restructuring

O7 is now a first-class candidate alongside the original e2e work. In
increasing design depth, the options are:

1. Split backend unit and integration tests into separate parallel jobs.
2. Shard backend integration tests across runners, analogous to the proposed
   Playwright sharding.
3. Reuse one Postgres container per shard/run with isolated databases or
   schemas per test file.
4. Migrate once into a template database and clone per test file instead of
   replaying every migration.
5. Only then reconsider in-process parallelism.

This is probably the highest-value CI speed work: backend tests consume
roughly 21–28 minutes of `check` in the sample above, while the rest of the
job is only a few minutes.

### Revised design constraints

- Preserve stable aggregate gate contexts named exactly `check` and `e2e`.
  Do not expose matrix-generated shard names as the required contract.
- Prefer aggregate jobs when sharding: shards may run in parallel, but the
  protected context should represent the complete result.
- O1 remains a prerequisite or companion for O3 because sharding multiplies
  stack boot and image-build cost.
- Audit, dependency-review, CodeQL, and generated-doc checks remain
  unconditional. Cache eligibility must never weaken supply-chain or docs
  gates.
- Measure PR-gate latency separately from `main` push latency. Both matter:
  the first controls iteration, the second controls release readiness.
- Success metrics must include the backend `Test` step, not only whole-job
  wall clock.

### Revised candidate status

| Candidate | Trunk-model status |
|---|---|
| O1 Docker layer caching | Applicable; prerequisite/companion for sharding |
| O2 pnpm + turbo caching | Partially applicable; no longer sufficient as the main `check` fix |
| O3 Playwright sharding | Applicable; must preserve stable gate contexts |
| O4 Browser-project rationalization | Applicable; requires deliberate coverage curation |
| O5 Per-test duration audit | Applicable; cheap and orthogonal |
| O6 Merge-pipeline ergonomics | Invalid as written; conflicts with ADR-134 human-merge control |
| O7 Backend integration-test restructuring | Required new candidate; likely highest leverage for `check` |

### Additional e2e fixed-cost evidence

Run 46876558859 separates the e2e orchestration phases clearly:

| Phase | Approximate duration |
|---|---:|
| Compose image builds | 2 min 51 sec |
| Base service boot | 28 sec |
| Reset/seed | 28 sec |
| Agent start/enrollment | 6 sec |
| Playwright execution | 12 min 14 sec |

This confirms why O1 and O3 must be designed together: without caching,
every additional shard repeats nearly three minutes of image-build work, in
addition to roughly one minute of boot/seed/enrollment fixed cost.

### Grilling outcomes — round 2, confirmed 2026-12-02

- Backend optimization starts with cross-runner Vitest sharding. Deeper
  testcontainers reuse or template-database redesign is deferred until the
  sharding result is measured.
- O1 uses buildx/GitHub Actions cache plus manifest-first Dockerfile
  layering. GHCR pre-publication of stable images is deferred unless the GHA
  cache proves insufficient.
- `chromium-narrow` becomes a deliberately curated `@narrow` subset rather
  than rerunning nearly every non-API/infra journey at a second viewport.
  **Superseded in round 4** in favor of eliminating the separate narrow
  project.
- Playwright `retries: 1` remains unchanged during the first speed pass.
- Acceptance is phased: phase 1 targets `check ≤ 8 minutes` and
  `e2e ≤ 12 minutes`; final targets remain `check ≤ 5 minutes` and
  `e2e ≤ 10 minutes`.
- The first implementation includes explicit CI timing collection/reporting
  for job wall clock, backend test shards, Docker build phases, stack boot,
  and Playwright project time.
- Implementation is split into small independently reversible PRs, sequenced
  as: measurement/backend sharding, Docker caching, Playwright
  coverage/sharding, then deeper testcontainer redesign only if still needed.

### Grilling outcomes — round 3, confirmed 2026-12-02

- The initial backend integration matrix uses **6 shards**, with the count
  centralized so it can be tuned after measurement.
- Backend sharding uses Vitest's built-in `--shard` hash/count assignment
  first. Curated or duration-aware assignment is deferred until imbalance is
  measured.
- `check` becomes an aggregate gate over parallel jobs shaped as:
  static/build/docs, all unit tests, and the backend integration shard
  matrix.
- Phase 1 does not cache test outcomes. Caching is limited to dependencies
  and possibly build/typecheck artifacts.
- `@narrow` curation lands before Playwright sharding is enabled so shard
  count is chosen from the post-curation test distribution. **Superseded in
  round 4** when the separate narrow project was eliminated.
- E2E uses project-aware fan-out — `chromium-desktop` shards, a separate
  `chromium-narrow` job, and a separate Firefox/WebKit smoke job — all
  feeding one aggregate `e2e` gate. **Amended in round 4**: no separate
  narrow job; desktop shards and the smoke job feed the aggregate gate.
- Timing budgets are report-only initially; CI does not fail solely because
  a job exceeds a latency target.
- Boot/seed/enrollment fixed-cost optimization is deferred until Docker
  caching, `@narrow` curation, and sharding are measured.

### Grilling outcomes — round 4, confirmed 2026-12-02

- The separate `chromium-narrow` project/job is eliminated. The small amount
  of deliberate 768px coverage moves into `chromium-desktop` tests that
  explicitly resize the viewport. This supersedes the round-2 curated
  `@narrow` subset and the round-3 separate narrow-job fan-out shape.
- `chromium-desktop` starts with **3 shards**, centralized for later tuning.
- CI cancels superseded pull-request runs for the same ref, but never
  cancels push runs on `main` or `release/**`.
- Timing instrumentation writes both a human-readable GitHub Step Summary
  and machine-readable JSON artifacts. No external observability system is
  added in phase 1.
- Backend shard count may be tuned up to 8 before committing to deeper
  testcontainer reuse/template-database redesign. That redesign is justified
  only if measured `check` latency still cannot approach the final
  ≤5-minute target.
- The overall design will be ratified as one new CI-speed/topology ADR, then
  implemented through separate small speckit features/PRs for each phase.

### Grilling outcomes — round 5, confirmed 2026-12-02

- Shard-per-stack remains the e2e parallelism model for the foreseeable
  future. Per-test namespaced seed data or broader Playwright test-isolation
  redesign is not worth investment unless sharding proves insufficient.
- Playwright uses its built-in `--shard` assignment first. Curated or
  duration-aware shard assignment is deferred unless measured imbalance is
  materially worse than expected.
- Dependency/build caching and Docker layer caching remain separate cache
  systems in phase 1. No attempt is made to unify the CI build graph and the
  e2e image-build graph.
- Formal before/after evaluation uses at least 10 representative PR runs per
  job type. Individual phase PRs may merge once correct and qualitatively
  faster in their own CI run; target declaration waits for the larger
  sample.
- The first speckit feature is limited to `check` fan-out, backend
  integration sharding, timing instrumentation, and PR-run cancellation.
  Docker caching and Playwright changes are excluded from that first slice.

### Grilling outcomes — round 6, confirmed 2026-12-02

- Post-elimination 768px coverage consists of the existing explicit overflow
  assertions plus one targeted shell/nav-drawer test at 768px, all running
  inside `chromium-desktop`.
- Playwright work is split into two separate speckit features/PRs: first
  narrow-project elimination/viewport consolidation, then desktop
  sharding/project-aware fan-out.
- Latency budgets remain report/review signals rather than ever becoming
  hard PR-gate failures based solely on wall-clock time.
- The implementation sequence is four small speckit features/PRs:
  1. `check` fan-out, backend integration sharding, timing instrumentation,
     and PR-run cancellation;
  2. Docker manifest-first layering plus GitHub Actions build cache;
  3. narrow-project elimination and viewport consolidation;
  4. Playwright desktop sharding plus smoke fan-out.

### Final branching/ratification clarification — confirmed 2026-12-02

- No umbrella or `develop` integration branch is used. ADR/spec and
  implementation work follows the repository standard: small feature branches
  with PRs directly to `main` under ADR-134.
- ADR-135 was ratified and the four-feature implementation sequence shipped
  through specs `086`-`089`; remaining work is measurement/tuning or a newly
  ratified follow-up, not this handoff.

---

## Executive Summary

1. **The pain is real but misattributed**: the cost is not "the whole suite
   runs" — it is that the suite runs **serially on one worker, after
   uncached multi-image builds, inside a monorepo job with no dependency
   caching**. Every dominant factor is a one-time engineering fix.
2. **`workers: 1` is a deliberate design constraint**, not an oversight:
   the suite shares mutable seeded state (one database, mock control-plane
   scenarios) and parallel workers inside one stack would race. Naive
   parallelism is therefore impossible — but sharding across **independent
   stacks** (one compose project per shard job) is not, because the shared-
   state constraint is per-stack, not per-suite.
3. **Realistic target: full e2e ≤ 10 minutes wall clock** (4 shards ×
   ~5 min + ~2 min cached setup) and `check` ≤ 5 minutes, without weakening
   any coverage. At that latency, with zero required approvals and
   auto-merge on develop, the gate cost approaches invisibility.
4. **The repo's usage pattern amplifies the payoff**: AI agents iterate on
   CI heavily (the 084/#294 work alone burned ~10 full cycles in two days);
   every minute shaved per cycle returns hours per month.

## Measured Baseline (GitHub-hosted ubuntu-latest, 2-core/4-core runners)

Evidence runs: 45808033386-era jobs on PRs #293/#295.

| Stage | Duration | Notes |
|---|---|---|
| `check` job total | 21–30 min | lint + typecheck + unit tests + build + audit + generated-doc checks across the monorepo, no turbo/pnpm cache in CI |
| `e2e` job total | 24–26 min | first-ever run 24m20s; registry-fixed run similar |
| — of which image builds | ~4–8 min | **10 compose images** built per run (app, agent, runner, mocks×N, dex deps), zero layer caching today |
| — of which suite execution | 16–20 min | ~385 tests, `workers: 1`, `fullyParallel: false`, retries: 1 (failures cost double) |
| — of which stack boot/seed/enroll | ~2–3 min | compose up + reset + seed + agent enrollment |

A full red-green iteration during #294 debugging therefore cost ~25 minutes
per experiment even for a one-line test change — the pain that motivated
this research.

## Constraint Analysis (what shapes the design space)

1. **Shared mutable state forces serial execution within a stack.** The
   playwright config states it plainly: seeded database state and mock
   scenarios are shared and mutable across the suite. Tests mutate a common
   catalog (retirement, reconciliation, BOM curation) and the mock control
   plane reprograms provider behavior mid-suite. Any design must respect
   this or pay for a test-isolation redesign (much larger scope — recorded
   as an open question, not assumed).
2. **Sharding across jobs is nonetheless viable**: each shard job on a
   separate runner spins up its *own complete isolated stack* (compose
   project names are already parameterized) and runs its slice serially.
   Isolation is by machine, not by test. Cost: 4× the stack-boot and
   image-build work per PR unless caching neutralizes it — which is why
   caching and sharding must be designed together.
3. **Public-repo economics**: GitHub-hosted minutes are free for public
   repos and concurrency is generous — the scarce resource is wall-clock
   latency, not compute. This inverts the usual cost calculus: massive
   parallelism is cheap, *serial time* is the enemy.
4. **Image rebuilds dominate setup**: compose builds bake workspace
   dependencies and source. Most PRs change neither — layer caching should
   reduce the common case to the final source-copy layers only.
5. **Retry inflation**: `retries: 1` doubles the cost of genuinely failing
   tests. Desirable for flake absorption, but it means a red suite costs
   ~2× — another reason iteration speed matters more than per-test speed.
6. **The `check` job has its own disease**: turborepo running lint/
   typecheck/test/build with no cache reuse across runs. pnpm store caching
   + turbo's local cache (or remote caching) are standard, well-understood
   fixes. Measurement is needed to apportion lint vs test vs build time —
   currently unknown.

## Candidate Optimizations (to be grilled)

### O1 — Docker layer caching for compose builds
Use `docker/buildx` cache backends (GHA cache or registry) or pre-build
and publish the stable images (mocks, runner base) to GHCR, rebuilding only
`app`/`agent` layers when source changes. Expected saving: 3–6 min per e2e
run; multiplies across shards, so it is a prerequisite for O3.

### O2 — pnpm + turbo caching for `check`
Cache the pnpm store keyed on lockfile; cache turbo artifacts keyed on
inputs. Expected: check drops from 21–30 min toward 5–10 min on typical
PRs (unchanged packages skip entirely). Requires care: audit and
generated-doc checks must remain unconditional (they are global, not
per-package).

### O3 — Playwright sharding across isolated stacks
Split chromium-desktop into N shards (start with 3–4) via `--shard`, each a
separate job with its own compose project, database, and mock set. Each
shard re-runs seed/enroll (~2–3 min overhead per shard — the fixed cost
that caps useful N). Expected: 16–20 min serial → ~6–8 min wall clock at
N=4 including per-shard overhead. Risks to grill: seed cost multiplication,
sharding imbalance (suite duration is unevenly distributed — the BOM and
journey specs dominate), whether shard splitting must be manually curated
rather than round-robin, and the runner-image build cost multiplying
without O1.

### O4 — Browser-project rationalization
`chromium-narrow` re-runs the full journey suite at a second viewport;
`firefox-smoke`/`webkit-smoke` run only `@smoke`-tagged specs. Question
for grilling: is narrow-viewport coverage load-bearing for every journey,
or should it be a curated subset (layout-critical specs tagged, e.g.
`@narrow`)? This is legitimate test-design optimization — deliberate
coverage decisions — not weakened gating. Potential saving: a large fraction
of suite time, since journeys dominate.


### O5 — Per-test duration audit and worst-offender budget
No per-test timing data has been collected. The JUnit reporter already
emits durations; harvesting the slowest 20 tests will likely show a long
tail (importer-run-dependent tests wait on real run completion). Some may
have tautological polling or fixed sleeps. Cheap, orthogonal to O1–O4.

### O6 — Merge-pipeline ergonomics (zero cost, do regardless)
Auto-merge is already enabled and approvals are zero — but the develop
workflow culture should be "fire PR, walk away". Documenting this is free.
Optionally evaluate GitHub merge queue if PR volume ever creates
semantic-conflict churn (not needed today).

## Rejected Alternatives (recorded with reasoning — challenge with evidence)

| Alternative | Why rejected |
|---|---|
| **Impact-based selective testing on PRs** | No reliable ownership mapping exists; the LIBRARY/pagination regression (#294) is the counterexample — a catalog-service filter change broke an API-contract test with no plausible tag/path link. Cross-cutting integration effects are the suite's entire purpose. Coverage-instrumented TIA is weeks of infrastructure for a solo+agents repo. |
| **Full e2e only at promotion (develop→main)** | Violates requirement #2 of the branch design (develop is where everything must be *tested and compliant* before promotion); failures surface at release time requiring N-PR bisection; the gate's value is per-merge attribution, which squash-merged single PRs provide. |
| **Post-merge full suite on develop-push (smoke on PR)** | The one honest alternative. Coherent because squash merges give exact attribution, but accepts develop-red windows that block promotions and normalizes merging-broken-code. Rejected *for now* because O1–O4 make the full gate cheap enough; remains the documented escape valve if velocity demands it. |

## Open Questions for the Grilling Session

1. Is test-isolation redesign (per-test namespaced seed data, run-scoped
   fixtures) worth its large scope as a long-term direction, or is
   shard-per-stack the permanent answer? The suite's shared-state design
   was deliberate — what exactly does it buy (realism? simplicity?) and
   what is the price tag of keeping it?
2. What is the correct shard count given per-shard seed/boot overhead, and
   does round-robin sharding imbalance badly enough to require curated
   shard assignment (by spec-file duration)?
3. Should `check` and `e2e` jobs share cache infrastructure — and does the
   e2e app-image build belong in the same cache graph as the CI build?
4. Is `chromium-narrow`'s full-journey duplication a deliberate coverage
   decision or an accident of suite growth? Who owns the `@narrow`-style
   curation if it becomes selective?
5. Where does the retry policy fit: keep `retries: 1` everywhere, or
   shard-dependent (first shard fast-fails)? Flake absorption vs feedback
   speed.
6. Should stack boot itself be optimized (healthcheck intervals, seed
   parallelization, enrollment pre-staging) — the per-shard fixed cost
   determines the sharding ceiling.
7. Is GHCR pre-publication of stable images acceptable from a supply-chain
   hygiene view (the repo already publishes release images there), or must
   everything remain hermetically built per run?
8. What are the acceptance metrics — propose: p50/p95 wall clock per job
   measured over a week, with a hard budget (e2e ≤ 10 min, check ≤ 5 min)
   enforced as a regression alarm in CI observability?

## Proposed Success Metrics

- `e2e` job wall clock p50 ≤ 10 minutes on a typical develop PR (from
  ~25 min), measured over a representative week.
- `check` job wall clock p50 ≤ 5 minutes (from 21–30 min).
- No reduction in test count, project coverage decisions excepted via the
  deliberate O4 process.
- Iteration cost (push → result) for a one-line test fix ≤ 12 minutes.
