### ADR-135 — CI speed topology and test parallelization

> **Status:** Ratified
> **Supersedes**: none
> **Amends**: none

**Context**: ADR-031 makes lint, typecheck, unit, integration, and end-to-end
validation part of the repository gate; ADR-134 makes `main` the only trunk
integration line and preserves a deliberate human merge click by disabling
auto-merge. Under that model there is no promotion branch on which slow or
expanded validation can be deferred: the PR gate and the release gate both
depend on green `check` and `e2e` results.

The 2026-12-02 reassessment of
`researches/ci-speed-engineering_research.md` found the original speed
problem still real but its implementation plan partly obsolete. Recent CI
runs showed `check` commonly taking 23–30 minutes, dominated by backend
tests whose integration files run serially and start a fresh migrated
testcontainers Postgres instance per file. The same runs showed `e2e`
taking roughly 15–24 minutes, with image build, boot/seed/enrollment, and a
serial Playwright suite all contributing. Playwright is serial because each
workload stack contains shared mutable database and mock-control-plane
state. A broad `chromium-narrow` project also reran most journey coverage at
768px even though the UX scope deliberately supports little beyond the
navigation drawer at that width. Docker builds lacked effective layer
reuse, and the root/agent Dockerfiles copied all source before dependency
installation, making source edits invalidate dependency layers.

The design constraint is therefore not "run less validation". It is to make
the same validation faster while preserving trunk-based branch protection,
human merge authority, stable required check names, and the realistic
shared-state journeys that the e2e suite was built to exercise.

**Decision**:

1. **Coverage semantics are invariant.** Full backend integration coverage
   and the full Playwright gate remain required on pull requests and pushes
   to `main`/`release/**`. CI speed work must not introduce impact-only
   test selection, smoke-only PRs, release-only full validation, or a
   post-merge-only escape hatch. Retries remain `1` in the initial speed
   pass; flake-policy changes are a separate decision.
2. **`check` and `e2e` remain the stable gate contracts.** Sharding and
   matrix fan-out are internal topology. Branch rulesets and release
   preparation continue to depend on aggregate jobs named exactly `check`
   and `e2e`, not shard-specific job names. An aggregate job must fail when
   any needed job fails or is cancelled and must not report success merely
   because a dependency was skipped. Dependency-review and CodeQL gates are
   unchanged, as is ADR-134's disabled auto-merge/human-click boundary.
3. **`check` fans out by workload type.** The aggregate `check` job depends
   on parallel work shaped as static/build/docs validation, unit tests, and
   a backend integration-test shard matrix. The initial backend integration
   matrix is **6 shards**, with the count centralized for tuning. The first
   implementation uses Vitest's built-in `--shard` assignment rather than
   custom curated or duration-aware placement. Dependency and build-output
   caching may be used, but test outcomes are not cached. If measurement
   shows the target is still out of reach, the shard count may be tuned up
   to **8** before committing to deeper testcontainer reuse or
   template-database redesign.
4. **Playwright parallelism is shard-per-stack.** Each Playwright shard runs
   against its own isolated Compose workload stack; serial execution inside
   one stack remains the rule because the shared mutable state is realistic
   and intentional. Per-test namespaced seed data or broader test-isolation
   redesign is not part of this design and is reconsidered only if
   shard-per-stack proves insufficient. The first implementation uses
   Playwright's built-in `--shard` assignment and measures imbalance before
   adding curated shard assignment.
5. **Responsive e2e coverage is intentional, not duplicated.** The separate
   `chromium-narrow` project/job is eliminated. Deliberate 768px coverage
   moves into `chromium-desktop` tests that explicitly resize the viewport:
   the existing horizontal-overflow assertions plus one targeted
   shell/navigation-drawer test. This matches the current UX scope, in
   which mobile/tablet support beyond the navigation drawer is deferred.
6. **The e2e gate fans out by purpose.** `chromium-desktop` starts with
   **3 shards**, centralized for tuning. Firefox and WebKit smoke coverage
   runs in a separate smoke job, and all fan-out jobs feed the aggregate
   `e2e` gate. Coverage consolidation lands before sharding so
   shard sizing is measured against the cleaned suite rather than inherited
   narrow-viewport duplication.
7. **Docker speed work starts with cache locality, not publication.** The
   root and agent Dockerfiles are restructured manifest-first so source
   changes do not invalidate dependency layers, and Compose image builds use
   buildx/GitHub Actions cache. GHCR pre-publication of reusable workload
   images is deferred unless GitHub Actions cache measurements prove
   insufficient. Docker layer caching and pnpm/turbo caching remain separate
   cache systems; phase 1 does not attempt to unify the CI build graph and
   the image-build graph. Boot, seed, and enrollment fixed-cost optimization
   is deferred until the larger caching and sharding levers are measured.
8. **Measurement is part of the implementation.** CI timing instrumentation
   writes both a human-readable GitHub Step Summary and machine-readable
   JSON artifacts; no external observability system is added in phase 1.
   Formal before/after evaluation uses at least 10 representative PR runs
   per job type. Individual phase PRs may merge when correct and qualitatively
   faster in their own run, but the latency targets are not declared met
   until the larger sample exists.
9. **Latency is a report/review signal, never a correctness gate.** The
   phased targets are `check ≤ 8 minutes` and `e2e ≤ 12 minutes` first,
   then `check ≤ 5 minutes` and `e2e ≤ 10 minutes`. Wall-clock timing must
   not become a hard PR-gate failure by itself because hosted-runner
   variance would otherwise create false failures unrelated to correctness.
10. **Superseded PR runs may cancel; trunk evidence may not.** CI may cancel
    superseded pull-request runs for the same ref. It must never cancel push
    runs on `main` or `release/**`, because those runs are authoritative
    branch-head evidence for trunk health and release preparation.
11. **Implementation is split into small reversible features.** The approved
    sequence is: (1) `check` fan-out, backend integration sharding, timing
    instrumentation, and PR-run cancellation; (2) Docker manifest-first
    layering plus GitHub Actions build cache; (3) narrow-project elimination
    and viewport consolidation; (4) Playwright desktop sharding plus smoke
    fan-out. Each is implemented through its own speckit feature and PR to
    `main`; there is no umbrella or `develop` integration branch.

**Consequences**: More work runs concurrently on separate hosted runners,
so wall-clock latency improves at the cost of repeated checkout, install,
and workload fixed costs. The repository keeps stable branch-protection
contracts while the internal topology becomes more complex; aggregate-job
correctness therefore becomes safety-critical. Backend integration tests
still pay one migrated Postgres container per file inside each shard, but
the cost is divided across runners without changing test-isolation
semantics. Playwright fixed stack cost is duplicated per shard, making
Docker layer caching a prerequisite for efficient scaling. Narrow-viewport
coverage becomes smaller and explicit, which means broad responsive regressions
outside the supported shell/navigation scope are intentionally not gated.
Timing data accumulates in workflow summaries/artifacts rather than a central
observability system. If shard tuning reaches its ceiling, the deferred
testcontainer reuse/template-database and Playwright data-isolation redesigns
remain future decisions rather than hidden prerequisites.

**Rationale**: The fastest safe wins come from parallelizing independent
work across runners and preserving cache locality, not from weakening the
validation contract. Vitest and Playwright already provide standard shard
mechanisms; using them first avoids bespoke orchestration and produces
evidence about imbalance before investing in duration-aware assignment.
Keeping shard-per-stack parallelism respects the suite's realistic shared
state while avoiding a large isolation redesign. Stable aggregate gates let
the topology evolve without repeatedly changing branch rulesets or release
automation. Report-only latency measurement treats speed as an engineering
objective without confusing runner noise with product correctness.

**Alternatives considered**:

- **Keep the monolithic serial jobs**: rejected because current latency
  materially slows trunk iteration and the dominant costs are parallelizable
  across runners.
- **Selective impact-based testing or smoke-only PR validation**: rejected
  because it weakens the required validation contract and conflicts with the
  trunk model's need for `main` to remain releasable-intent.
- **Redesign backend testcontainers before sharding**: deferred. Reuse or
  template databases may eventually reduce fixed cost further, but they are
  riskier and harder to reverse than cross-runner sharding.
- **Parallelize Playwright inside one stack or namespace all test data**:
  deferred/rejected for this design because the shared-state migration and
  reconciliation journeys are intentional and the redesign cost is high.
- **Pre-publish reusable workload images to GHCR**: deferred because mutable
  image publication introduces additional supply-chain and lifecycle design
  before GitHub Actions cache effectiveness is known.
- **Merge-queue or auto-merge ergonomics**: rejected. ADR-134 deliberately
  requires a human merge click as an anti-automation control.
- **Hard wall-clock budget failures**: rejected because hosted-runner
  variance would make the PR gate flaky without improving correctness.

## Amendment 1 — Sub-`md` navigation-drawer viewport precision (2026-12-03)

**Context**: Decision 5 describes deliberate “768px coverage” moving into
`chromium-desktop`. ADR-108 defines the navigation drawer as the below-`md`
exception, and the implemented shell activates that drawer only when the
viewport is below 768 CSS pixels. A literal 768px viewport therefore remains
at the desktop/sidebar boundary and cannot exercise the drawer.

**Refinement**: “768px coverage” is narrow-boundary shorthand, not a
requirement that every responsive assertion run at exactly 768 CSS pixels.
Horizontal-overflow assertions exercise 768px explicitly inside
`chromium-desktop`. The targeted shell/navigation-drawer test exercises the
largest practical below-`md` viewport — currently 767px — because that is the
width at which ADR-108's drawer contract actually activates. This precision
does not expand mobile/tablet scope beyond the navigation drawer and does not
reintroduce a broad narrow-viewport project.

---

**Amended by ADR-141**: checks may be skipped when the changed files cannot
affect what they verify; pushes and schedules still run everything.

**Implementation note (spec 111-quick-wins-green-main):** measurements and
reviewer evidence after the initial shard implementation showed contiguous
built-in Playwright assignment clustering long journey files. Desktop lanes now
use deterministic line-weighted file assignment through
`scripts/ci/playwright-desktop-shard-files.mjs` while preserving the same full
spec inventory, serial in-stack execution, three-shard count, and aggregate
`e2e` contract. The Docker cache topology was also narrowed operationally:
all lanes read the four reusable `app`/`agent`/`mocks`/`runner` scopes, while
only desktop shard 1 on a `main` push writes them. This does not introduce
registry-backed reusable image publication or change decision 7's deferral of
cross-job image promotion.

**Implementation note (spec 112-template-database):** the deferred backend
template-database redesign is now implemented inside each configured backend
Vitest invocation. Vitest global setup starts one explicit
`postgres:16.11-alpine` container, migrates a dedicated scratch database once,
copies it into the non-connectable `componode_migrated_template`, and has each
zero-argument `startTestDb()` call clone that template into a uniquely named
disposable database. This supersedes the earlier consequence/observation that
every backend integration file still pays one migrated PostgreSQL container
inside its shard, but it does not change the invariant full inventory, stable
aggregate gates, six-shard backend topology, retry policy, report-only latency
treatment, or ADR-141's separate change-aware validation decision. Migration
tests that require empty or historical partial schema state still construct
their own direct containers outside the fully migrated fast path.
