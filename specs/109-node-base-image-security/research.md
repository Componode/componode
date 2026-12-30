# Research: Node.js Base-Image Vulnerability Remediation & Security Reporting

**Date**: 2026-12-30 | **Spec**: [spec.md](./spec.md)

## R1 — Detection mechanism: Dependabot-native, no third-party scanners

**Decision**: All reporting fixes stay within Dependabot's existing feature
set (directory coverage, labels, cadence, ignore rules) plus repository
policy in AGENTS.md. No scanning service, action, or tool is added.

**User constraint** (2026-12-30): "Do not add new parties to scan docker
files, use what dependabot has in place."

**Why this is coherent**: the incident's root failure was not absence of
detection — Dependabot DID detect the node bump and opened PR #378 within
four days of the 26.15.1 release. The failures were (a) coverage —
`playwright/` is not scanned at all, and (b) triage prominence — the PR was
indistinguishable from routine hygiene and sat for nine days. Both are
fixable inside Dependabot's feature set. The residual limitation — no CVE
severity on docker PRs, because the GitHub Advisory Database does not index
image contents — is a platform property no in-repo mechanism can change;
it is mitigated by policy (treat base-image PRs as security-relevant) rather
than tooling.

**Rejected alternative — container scanning (Trivy/Grype/etc.)**: besides
violating the user constraint, empirical testing during planning weakened
the case for it: a Trivy scan of the vulnerable `node:26.13.1-alpine` image
found 43 CRITICAL/HIGH vulnerabilities in OS packages and bundled npm
dependencies but **zero in the Node.js runtime binary itself** — the very
CVE-2026-143945 that motivated the scan was invisible to it. Scanner-based
detection of runtime-binary CVEs depends on binary cataloguers with uneven
coverage; it would have added a third party, CI cost, and noise for weaker
detection than assumed.

## R2 — Dependabot docker semantics (evidence-based)

**File matching**: the root docker entry's PR #378 modified both
`Dockerfile` and `Dockerfile.agent` in one PR — proving the docker
ecosystem matches `Dockerfile*` names, not just the literal `Dockerfile`,
and that one directory entry covers all such files in that directory.
Therefore a single `directory: "/playwright"` entry covers both
`playwright/Dockerfile.mocks` and `playwright/Dockerfile.runner`.

**Non-recursive**: entries match exactly one directory — `/` never saw the
playwright Dockerfiles (empirically: no dependabot PR has ever touched
them).

**Digest handling**: PR #378 carried both the tag bump (26.13.1 → 26.15.1)
and the replacement multi-arch digest in correct `image@sha256:` form —
dependabot's docker updates are digest-aware, so the repo's pinning
discipline survives future automated bumps.

## R3 — Labels: existence is a precondition; custom lists replace defaults

**Evidence**: the current configuration already references a `ci` label on
the github-actions entry, but `gh label list` shows no such label exists in
the repository — dependabot silently applies only existing labels. A
configured-but-missing label is a silent no-op, so creating the label is
part of the change, not an assumption.

**Decision**: create a `base-image` label (description: updates to container
base images — security-relevant per repository policy) and configure docker
entries with `labels: ["dependencies", "base-image"]`. The `dependencies`
label must be kept explicitly because a custom `labels` list **replaces**
the defaults rather than extending them.

## R4 — Cadence: daily for docker

**Decision**: `interval: "daily"` on both docker entries.

**Rationale**: npm entries run weekly (Monday). The spec floor is "no slower
than npm," but the incident argues for the fast end: a critical runtime
patch published the day after a weekly run waits up to seven days for a PR
even before human triage. Docker base-image tags move rarely (node patch
releases every few weeks), so daily checks cost nothing in noise — PR count
is unchanged, only detection latency drops (worst case ~24h + triage
instead of ~7d + triage). Tunable downward without re-specifying if noise
ever materializes.

## R5 — `Dockerfile.runner` (mcr.microsoft.com/playwright): ignore rule, not coverage

**Decision**: the `/playwright` docker entry gets
`ignore: [{ dependency-name: "mcr.microsoft.com/playwright" }]` with an
explanatory comment.

**Rationale**: `Dockerfile.runner` pins the Microsoft playwright image in
lockstep with `@playwright/test` in `playwright/package.json` (the file's
own comment mandates the coupling). An independent dependabot base-image
bump would desynchronize the runner image from the test framework — the
update would be wrong by construction. Detection for this image already
arrives through the npm ecosystem (`@playwright/test` updates), with the
pin sync applied manually at that time (pre-existing process, unchanged).
The node mocks image has no such coupling and is covered normally.

**Currency assessment** (spec US2 acceptance scenario 2): pinned
`v1.64.1-noble` matches `@playwright/test` 1.64.1 exactly — internally
consistent. Latest published playwright is 1.66.1, but upgrading the
framework is a versioned dependency decision under the repo's
majors/release-notes rules, out of scope here; the deferral reasoning is
recorded in the PR body as the spec requires.

## R6 — Target image versions and digests (verified at planning time)

| Dockerfile | From | To | Multi-arch index digest |
|---|---|---|---|
| `Dockerfile` | `node:26.13.1-alpine` | `node:26.15.1-alpine` | `sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33` |
| `Dockerfile.agent` | same | same | same |
| `playwright/Dockerfile.mocks` | `node:24.22.2-alpine` | `node:24.24.0-alpine` | `sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f` |

The 26.15.1 digest is byte-identical to the one dependabot computed in
PR #378 — independent corroboration. Both digests are the multi-arch index
(manifest list) digests per the spec-082 pinning pattern, not single-arch
image digests. Re-verify at implementation time before editing (registry
tags are mutable in principle).

Fix coverage: 26.15.1 carries CVE-2026-143945 (critical JSON.parse memory
corruption) plus the December 9 batch (CVE-2026-143941/2/3/8 et al., fixed
in 26.15.0). 24.24.0 carries the December 9 batch for the 24.x line;
24.x is not affected by the JSON.parse CVE (older V8).

## R7 — Dependabot PR #378 disposition

**Decision**: absorb the bump into this branch (the edits are byte-identical
in effect) and close #378 as superseded with a pointer comment when this
spec's PR opens — not merge it, which would split verification, and not
leave it open, which would double-merge on top.

## R8 — Policy placement: AGENTS.md § Dependency & supply chain

The triage rule belongs in the existing dependabot bullet cluster of
AGENTS.md ("Dependabot and security-update PRs…") because that is where
agents and maintainers already look for supply-chain rules, and the
documentation impact gate routes readers there. No `docs/` operator page
documents dependabot today (verified: zero mentions in
`docs/deployment.md`); the detection model is repository-maintenance
policy, not operator-facing truth, so no `docs/` page change is required —
FR-010 is satisfied vacuously and this reasoning is recorded in the PR body.

## R9 — Verification shape

No `packages/**` changes → the intelligent-verification minimal path: root
`pnpm build` + all five `docs:*:check` scripts. Base-image verification
adds two cheap honest checks: (a) static grep of the `FROM` lines for tag +
digest, and (b) `docker run --rm <pinned-ref> node --version` against the
two new pinned references — proving the digest resolves and the bundled
runtime is the patched version (US1 acceptance scenario 2) without a full
application image build, which is the release pipeline's job. Local Docker
is available (v29.9.3, verified during planning).
