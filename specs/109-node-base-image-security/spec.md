# Feature Specification: Node.js Base-Image Vulnerability Remediation & Security Reporting

**Feature Branch**: `109-node-base-image-security`

**Created**: 2026-12-30

**Status**: Shipped

**Input**: User description: "Check why the Node.js base-image vulnerability
was not reported by dependabot and add the reporting fixes together with the
vulnerability fixes." User constraint: **no new third-party scanning parties —
the reporting fixes must use what Dependabot already has in place.**
Investigation at authoring time established: the
production images pin `node:26.13.1-alpine`, which is vulnerable to
**CVE-2026-143945** (critical memory corruption in `JSON.parse()` —
demonstrated RCE, trivial unauthenticated crash; fixed in 26.15.1,
2026-12-17) and to the **December 9, 2026 security batch** (fixed in
26.15.0): CVE-2026-143941 (HTTP/2 use-after-free remote crash, high),
CVE-2026-143942 (TLS renegotiation certificate swap, high), CVE-2026-143943
(bracketed-IPv6 SAN bypass, high), CVE-2026-143948 (crypto PEM stdin-hang
DoS, high), plus mediums. The playwright mocks image pins
`node:24.22.2-alpine`, two security batches behind (24.22.3 and the Dec-9
24.24.0). Dependabot DID open PR #378 (node 26.13.1 → 26.15.1, root
Dockerfiles, digest included) on 2026-12-21 — but as an unlabeled routine
chore, because the GitHub Advisory Database does not index the contents of
Docker base images, so dependabot security alerts cannot fire for them; and
the `playwright/` Dockerfiles are not covered by dependabot at all.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Maintainer ships a runtime free of the critical JSON.parse CVE (Priority: P1)

Componode is a Fastify JSON API whose only unauthenticated endpoint
(`/api/v1/auth/login`) parses attacker-controlled JSON. CVE-2026-143945 is a
critical memory corruption in `JSON.parse()` affecting every Node 26.x
before 26.15.1: catching the `SyntaxError` does not help, the process
crashes at minimum, and the Node.js project reproduced RCE against a
minimal HTTP app. The production images (`Dockerfile`, `Dockerfile.agent`)
pin 26.13.1. The maintainer needs both production images on a patched
runtime, digest-pinned per the repo's supply-chain rules, before the next
release ships.

**Why this priority**: A critical, pre-auth, remotely-triggered crash (with
demonstrated RCE potential) in the production runtime is the most severe
open security issue in the repository — worse than every dev-tooling
finding combined.

**Independent Test**: both production Dockerfiles reference
`node:26.15.1-alpine` or later, each pinned to the multi-arch index digest
of that exact tag, and dependabot PR #378 (which carries the same bump) is
accounted for — absorbed or closed as superseded.

**Acceptance Scenarios**:

1. **Given** the current Dockerfiles at 26.13.1, **When** the change lands,
   **Then** every `FROM` line in `Dockerfile` and `Dockerfile.agent`
   references a Node.js version ≥ 26.15.1 with a valid `@sha256:` digest pin
   that resolves to the multi-arch index of that tag.
2. **Given** the patched images, **When** the image contents are inspected,
   **Then** the bundled Node.js runtime reports version ≥ 26.15.1 — the
   image tag is not merely cosmetic.
3. **Given** open dependabot PR #378 proposing the same bump, **When** the
   consolidation merges, **Then** #378 is closed with a pointer to this
   change (not left dangling or double-merged).

---

### User Story 2 - Maintainer patches the remaining container images (Priority: P2)

The playwright test-mock image (`playwright/Dockerfile.mocks`) pins
`node:24.22.2-alpine` — missing the 24.22.3 security release and the
December 9 batch (24.24.0). It is test-only infrastructure (no production
exposure; the 24.x line is unaffected by the JSON.parse CVE because it
ships an older V8), but it carries the same class of risk in CI and is
invisible to dependabot today. The maintainer needs it on the latest
patched 24.x, digest-pinned the same way.

**Why this priority**: Real vulnerabilities but test-only blast radius —
ships in the same change because the mechanics are identical.

**Independent Test**: `playwright/Dockerfile.mocks` references
`node:24.24.0-alpine` or later with a valid digest pin.

**Acceptance Scenarios**:

1. **Given** the mocks Dockerfile at 24.22.2, **When** the change lands,
   **Then** its `FROM` line references ≥ 24.24.0 with a valid multi-arch
   digest pin.
2. **Given** the playwright Dockerfile.runner (Microsoft playwright image),
   **When** the change is reviewed, **Then** its currency has been assessed
   and either it is bumped or the decision to leave it is recorded in the
   PR body with reasoning.

---

### User Story 3 - Dependabot becomes a complete and unmissable base-image detection layer (Priority: P1)

The structural gap this incident exposed, and its honest shape: **the
GitHub Advisory Database does not index Docker image contents, so
Dependabot security alerts can never fire for base images** — an accepted
platform limitation, not a fixable bug. What Dependabot CAN do (and did):
detect that a newer base-image tag exists and open a version-update PR.
Two failures defeated even that:

1. **Coverage**: the docker entry covers only `directory: "/"` —
   `playwright/Dockerfile.mocks` and `playwright/Dockerfile.runner` receive
   no version-update PRs at all; the entry's comment still claims the
   images track "node:24.x.y" although production moved to Node 26 in spec
   083.
2. **Prominence & triage**: PR #378 (the critical 26.13.1 → 26.15.1 bump)
   arrived as an unlabeled routine chore on the shared weekly cadence,
   indistinguishable from npm hygiene noise, and sat in the queue for nine
   days while critical — nothing in the configuration or the repository's
   documented policy treats base-image updates as security-relevant.

The maintainer needs Dependabot — the detection layer already in place —
hardened within its own feature set: complete directory coverage, a cadence
fast enough for security-relevant updates, labels that make base-image PRs
instantly distinguishable, and a documented triage policy stating that
docker base-image update PRs are security-relevant by default because
Dependabot cannot carry severity for them. No new third-party scanning
parties are introduced.

**Why this priority**: Without it, every future base-image CVE repeats this
exact failure mode — detected late or never, and triaged as chore. It is
the half of the work the user explicitly asked for and is as important as
the patch itself.

**Independent Test**: `.github/dependabot.yml` docker entries enumerate
every directory containing Dockerfiles with accurate comments, docker
entries carry a distinguishing label and a cadence no slower than the npm
entries, and the repository's agent/policy documentation states the
security-relevant triage rule for base-image update PRs.

**Acceptance Scenarios**:

1. **Given** a dependabot run after the change, **When** a newer node 24.x
   patch exists, **Then** a version-update PR is proposed for
   `playwright/Dockerfile.mocks` just as it is for the root Dockerfiles.
2. **Given** the updated configuration, **When** a reader inspects it,
   **Then** comments accurately describe what each entry covers, and docker
   entries carry labels that distinguish base-image updates from routine
   dependency chores.
3. **Given** the documented policy, **When** a maintainer or agent triages
   a docker base-image update PR, **Then** the written rule tells them to
   treat it as security-relevant (verify prompt merge, not indefinite
   deferral) precisely because no severity signal exists for this class.
4. **Given** the cadence for docker entries, **When** a base-image patch is
   published, **Then** dependabot's next run occurs within the configured
   docker interval — no slower than the existing npm cadence.

---

### Edge Cases

- Dependabot PR #378 already carries the exact root-Dockerfile bump with a
  correct digest; absorbing it means reproducing its change in this branch
  and closing it as superseded on merge — not merging it separately, which
  would split verification.
- The pinned digest must be the **multi-arch index digest** of the tag
  (spec 082 pattern), not a single-arch image digest — verified with
  registry inspection at implementation time.
- Dependabot applies configured labels only if they exist in the
  repository — label creation is part of the change, not an assumed
  precondition.
- Node 26 vs 24 divergence (`.nvmrc`/`engines` on 24, images on 26) is a
  documented, deliberate state carried since spec 083 — this spec does not
  settle it.
- A faster docker cadence means dependabot checks more often, not more
  PRs — base-image tags move slowly; noise increase is negligible, but if
  it proves otherwise the cadence is tunable without re-specifying.
- If a patched image tag does not exist on Docker Hub at implementation
  time (registry lag), the spec blocks — do not downgrade to a partial fix.
  (Pre-check at authoring time: both `node:26.15.1-alpine` and
  `node:24.24.0-alpine` exist.)

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `Dockerfile` and `Dockerfile.agent` MUST reference
  `node:26.15.1-alpine` or a later patched 26.x tag, each pinned to the
  multi-arch index digest of that exact tag (`image@sha256:...` form
  preserved).
- **FR-002**: `playwright/Dockerfile.mocks` MUST reference
  `node:24.24.0-alpine` or a later patched 24.x tag, digest-pinned the same
  way.
- **FR-003**: Dependabot PR #378 MUST be closed as superseded by this
  change (or merged-then-adapted) — its version bump MUST NOT land
  independently of this spec's verification.
- **FR-004**: `.github/dependabot.yml` MUST cover every directory in the
  repository that contains Dockerfiles (at minimum `/` and `/playwright`),
  and its comments MUST accurately describe the tracked state.
- **FR-005**: Dependabot docker entries MUST carry a distinguishing label
  (e.g. `base-image`) so base-image update PRs are visually and
  programmatically distinguishable from routine dependency chores; any
  label the configuration references MUST exist in the repository.
- **FR-006**: Dependabot docker entries MUST run on a cadence no slower
  than the repository's npm entries, so base-image updates are proposed
  promptly rather than batching behind a slower cycle.
- **FR-007**: The repository's supply-chain policy (AGENTS.md § Dependency
  & supply chain) MUST gain the triage rule this incident proved
  necessary: docker base-image version-update PRs are security-relevant by
  default — because Dependabot cannot carry CVE severity for image
  contents — and MUST be triaged and merged promptly rather than deferred
  as routine hygiene. The platform limitation (no advisory-database
  coverage for Docker image contents, hence no security alerts for base
  images) MUST be documented alongside the rule.
- **FR-008**: No new third-party scanning services, actions, or tools MUST
  be introduced; the reporting mechanism stays within Dependabot's
  existing feature set plus repository policy.
- **FR-009**: The change MUST pass the repository verification gate
  appropriate to its file surface (no `packages/**` changes expected) plus
  the documentation consistency checks.
- **FR-010**: Operator-facing documentation MUST gain whatever truth the
  hardened detection model introduces where operators encounter it (e.g.
  how base-image currency is maintained) — per the AGENTS.md documentation
  impact gate.

### Key Entities

- **Pinned base image**: a `FROM image:tag@sha256:digest` reference — the
  unit of both remediation and update detection; the digest is the
  multi-arch index of the tag.
- **Detection layer**: Dependabot's docker version updates — the only
  in-place mechanism that observes base-image currency; it carries no
  severity, which is why coverage, cadence, labels, and triage policy
  compensate.
- **Image inventory**: the complete set of Dockerfiles in the repository
  (root pair, playwright pair) that dependabot coverage must enumerate.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: After merge, 100% of Dockerfiles in the repository reference
  base images that include every Node.js security release published as of
  the change date — CVE-2026-143945 and the December 2026 batches are
  closed in the shipped images.
- **SC-002**: Every directory containing Dockerfiles is covered by a
  dependabot docker entry — verified by enumerating the inventory against
  the configuration. Under the old configuration, the same check fails for
  `playwright/`.
- **SC-003**: The time-to-detection property changes categorically: a
  base-image patch published tomorrow produces a labeled, distinguishable
  update PR within the docker cadence — for every Dockerfile in the repo —
  with a written policy requiring prompt triage, versus the current state
  where it produces at most an unlabeled chore PR after up to a week (or
  nothing, for `playwright/`).
- **SC-004**: Zero application-source changes under `packages/**`; zero new
  third-party scanning dependencies introduced — the dependabot.yml,
  policy, and documentation diffs are auditable in minutes.

## Assumptions

- The deployed runtime behind Caddy blunts the demonstrated RCE's exact
  exploit path (no direct connection), but the unauthenticated crash works
  regardless — patching is non-negotiable; no compensating-control argument
  downgrades the severity.
- The `.nvmrc`/`engines` vs image-node divergence (24 vs 26) is deliberate
  and out of scope.
- Dependabot's docker version updates detect new tags by tag comparison
  against the registry; digest-pinned references are updated in the same
  PRs (proven by PR #378, which carried both the tag bump and the new
  digest).
- Dependabot security alerts cannot represent Docker image contents
  because the GitHub Advisory Database has no ecosystem for them; this is
  a stable platform limitation, accepted per user decision — the
  mitigation is complete coverage + cadence + labels + triage policy, not
  a new scanning party.
- The microsoft playwright runner image is test-only infrastructure; its
  update cadence is tied to the playwright version, not the node line, and
  it is acceptable to leave it on its current pin with documented reasoning.
