# Tasks: Node.js Base-Image Vulnerability Remediation & Security Reporting

**Input**: Design documents from `/specs/109-node-base-image-security/`
**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, quickstart.md

**Tests**: No test tasks — no application-code surface (house shape per
specs 082/108); verification is probes + the existing repository gate.

**Organization**: Tasks grouped by user story. US1 and US3 are both P1;
together they form the MVP. US2 (P2) rides along — trivial mechanics.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)
- Exact file paths included in descriptions

---

## Phase 1: Setup

**Purpose**: Re-verify mutable registry facts before editing

- [x] T001 Re-verify both target tags and multi-arch index digests against Docker Hub (`docker buildx imagetools inspect node:26.15.1-alpine` and `node:24.24.0-alpine`); confirm they still match research.md R6. If a newer patched 26.x/24.x tag has appeared since planning (2026-12-30), use it instead and update research.md/spec references in the same commit — the spec floor is "or later", never downgrade below 26.15.1/24.24.0.

---

## Phase 2: User Story 1 — Runtime free of the critical JSON.parse CVE (Priority: P1) 🎯 MVP

**Goal**: Both production Dockerfiles on `node:26.15.1-alpine` (or later), digest-pinned.

**Independent Test**: `grep '^FROM' Dockerfile Dockerfile.agent` shows the patched tag+digest; `docker run` probe reports `v26.15.1` or later.

- [x] T002 [US1] Bump `Dockerfile` line 5 FROM to `node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33` (per T001 verification).
- [x] T003 [US1] Bump `Dockerfile.agent` line 15 FROM identically in `Dockerfile.agent`.
- [x] T004 [US1] Verify: no `26.13.1` reference remains outside `specs/`; run `docker run --rm node:26.15.1-alpine@sha256:5f34ae84… node --version` and confirm `v26.15.1` (or the T001-superseding version).

**Checkpoint**: US1 independently complete — production runtime patched.

---

## Phase 3: User Story 3 — Dependabot detection layer complete and unmissable (Priority: P1) 🎯 MVP

**Goal**: Dependabot covers every Dockerfile directory, proposes base-image updates daily, labels them unmissably, and the triage policy is written.

**Independent Test**: `.github/dependabot.yml` carries both docker entries with daily cadence + both labels + accurate comments + playwright ignore rule; `gh label list` shows `base-image`; AGENTS.md carries the triage rule.

- [x] T005 [US3] Create the `base-image` repository label: `gh label create base-image --repo Componode/componode --description "Updates to container base images — security-relevant per repository policy"` (pick a color consistent with the `dependencies` family); verify with `gh label list`.
- [x] T006 [US3] Edit `.github/dependabot.yml` docker `/` entry: change schedule to `interval: "daily"` (drop the now-irrelevant `day`), set `labels: ["dependencies", "base-image"]`, and replace the stale node-24 comment with a truthful one (production images track node 26.x since spec 083; covers `Dockerfile` + `Dockerfile.agent`).
- [x] T007 [US3] Add the `/playwright` docker entry in `.github/dependabot.yml`: daily interval, same labels, comment describing coverage of `Dockerfile.mocks` (node 24.x line) and `Dockerfile.runner`, plus `ignore: - dependency-name: "mcr.microsoft.com/playwright"` with a comment explaining the lockstep coupling to `@playwright/test` in `playwright/package.json` (framework upgrades arrive via the npm entry; independent image bumps would desynchronize the runner).
- [x] T008 [US3] Add the triage-policy paragraph to AGENTS.md § Dependency & supply chain (adjacent to the existing dependabot bullet): platform limitation (Advisory Database does not index container image contents → security alerts never fire for base images; the version-update PR is the only signal) + rule (docker base-image update PRs — labeled `base-image` — are security-relevant by default; triage and merge promptly, never defer as routine hygiene; check the runtime's security-release notes when in doubt).
- [x] T009 [US3] Validate `.github/dependabot.yml` YAML parses cleanly and every label referenced anywhere in the file exists in the repo (`gh label list` vs. the yaml — note the pre-existing phantom `ci` label on the github-actions entry; fix it by creating the `ci` label or removing the reference, recording the choice in the PR body).

**Checkpoint**: US3 independently complete — the next base-image patch produces a labeled, prompt, policy-backed PR for every Dockerfile directory.

---

## Phase 4: User Story 2 — Remaining container images patched (Priority: P2)

**Goal**: Mocks image on `node:24.24.0-alpine` (or later), digest-pinned; runner currency assessed.

**Independent Test**: `grep '^FROM' playwright/Dockerfile.mocks` shows the patched tag+digest; `docker run` probe reports `v24.24.0` or later.

- [x] T010 [US2] Bump `playwright/Dockerfile.mocks` line 5 FROM to `node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f` (per T001 verification); verify no `24.22.2` reference remains outside `specs/`.
- [x] T011 [US2] Run the probe `docker run --rm node:24.24.0-alpine@sha256:deb5d667… node --version` confirming `v24.24.0` (or the T001-superseding version), and record the Dockerfile.runner assessment for the PR body: pinned `v1.64.1-noble` matches `@playwright/test` 1.64.1 exactly (internally consistent); latest upstream is newer but upgrading the framework is a dependency decision under the repo's own-PR/release-notes rules — deferred, detection already arrives via the npm ecosystem per research R5.

**Checkpoint**: US2 independently complete — all node-based images patched.

---

## Phase 5: Polish & Cross-Cutting Concerns

- [x] T012 Run the documentation impact audit against the final diff per AGENTS.md § Documentation (expect: no operator-facing surface — record the FR-010 vacuous-satisfaction reasoning for the PR body per research R8) and confirm zero `packages/**` changes and zero phantom CRLF docs modifications staged (`git diff --stat` on docs files must be empty before staging).
- [x] T013 Run the verification gate: `pnpm build` plus all five `pnpm --filter @componode/backend docs:*:check` scripts (docs:api, docs:importers, docs:schema, docs:sidebar, docs:oracle) — all must pass.
- [ ] T014 Close dependabot PR #378 as superseded with a comment pointing to this spec's PR (do not merge it) once this spec's PR is open — per research R7.

---

## Dependencies & Execution Order

- **T001** blocks everything (registry facts gate all edits).
- **US1 (T002–T004), US3 (T005–T009), US2 (T010–T011)**: mutually independent — disjoint files. Priority order US1 → US3 → US2; any order valid in practice.
- **T012–T013** require all stories complete. **T014** requires the PR to exist (executes during ship).
- No parallelizable `[P]` tasks within stories: T002/T003 technically disjoint (could parallelize) but each is a one-line edit — sequencing cost is nil.

## Parallel Example

```text
# After T001, the three story chains could run concurrently in principle:
US1: T002 → T003 → T004        (production Dockerfiles)
US3: T005 → T006 → T007 → T008 → T009   (dependabot + policy)
US2: T010 → T011               (mocks Dockerfile)
# In practice: a few one-line edits each — sequential execution is fine.
```

## Implementation Strategy

### MVP First (User Stories 1 + 3 Only)

1. T001 registry verification.
2. US1 — production images patched (the critical CVE closes).
3. US3 — detection layer hardened (the recurrence closes).
4. **STOP and validate**: both independent tests pass — the spec's two P1
   outcomes are independently deliverable at this point.

### Full Delivery

US2 + polish ride in the same PR per the spec (identical mechanics, one
verification gate, one ship).

### Notes

- Exact digests in T002/T003/T010 assume T001 confirms research.md R6; if
  T001 supersedes them, the newer values win and the spec artifacts are
  updated in the same commit.
- Windows caution from spec 108: docs regeneration produces phantom CRLF
  modifications — never stage docs files whose `git diff` is empty.

---

## Phase 6: Review

Findings injected by the code-review loop (round 1):

- [x] T015 [code-review: spec] HIGH — the `/playwright` dependabot.yml comment overclaims: "the image pin is synced at that time" asserts a manual invariant as if it were a mechanism, violating FR-004's truthful-comments requirement. Reword to state plainly that the pin must be synced manually when `@playwright/test` is bumped.
- [x] T016 [code-review: spec] MEDIUM — FR-010 partial: `docs/deployment.md` § Upgrading is an operator-facing surface where the hardened detection model is encountered. Add the operator-facing truth: release images are built from digest-pinned base images whose currency is tracked daily by dependabot, so upgrading to the latest release carries the current runtime patches — no operator-side base-image maintenance exists or is needed.
