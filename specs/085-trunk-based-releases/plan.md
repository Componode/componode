# Implementation Plan: Trunk-Based Branching and Tag Releases

**Branch**: `085-trunk-based-releases` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/085-trunk-based-releases/spec.md`

## Summary

Migrate the repository from the spec-084 two-branch release operating model
(`develop` integration, `main` release-only) to the trunk model ratified in
ADR-134: `main` is the only long-lived integration branch; normal merges may
remain unreleased; immutable `v*` tags plus GHCR/GitHub Release artifacts are
the production state; `release/X.Y` branches are exceptional patch lines.
Release preparation uses one least-privilege GitHub App to open version PRs.
Publication uses a second, production-environment-scoped GitHub App to create
protected tags only after owner approval. The migration changes workflows,
repository automation configuration, docs, agent instructions, and the
owner-run settings script. It does not touch application code under
`packages/**`.

## Technical Context

**Language/Version**: YAML (GitHub Actions workflows), Bash settings/validation
scripts, JSON configuration, Markdown documentation. No TypeScript application
code changes.

**Primary Dependencies**: GitHub Actions, GitHub Rulesets API, GitHub
Environments, GitHub Apps, changesets, GHCR, GitHub Releases, GitHub Pages,
`actions/create-github-app-token` v3.4.0
(`f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc`),
`actions/attest-build-provenance` v4.2.2
(`4d101475d8b20a2381f78447822ac1eab6504dd8`), existing SHA-pinned Docker,
Node, pnpm, CodeQL, Scorecard, and Pages actions.

**Storage**: N/A — repository configuration and documentation only.

**Testing**: This feature is repository automation. Validation combines:
static workflow/config inspection, shellcheck-style careful review of Bash,
the repository's existing CI/docs checks on the migration PR, targeted grep
oracle checks for stale branch references, and owner-executed post-cutover
smoke/negative tests in `quickstart.md`. The constitution's Playwright mandate
applies to product-surface changes; this feature changes no product surface or
application package, so Playwright coverage is not applicable. This exception
is explicit rather than silent.

**Target Platform**: GitHub Actions hosted runners (`ubuntu-latest`), GitHub
repository settings/rulesets/environments, GHCR, GitHub Pages.

**Project Type**: Repository infrastructure / CI-CD release automation.

**Performance Goals**: Release preparation should complete in under 10 minutes
when dependencies are cached; publication adds only the existing build/publish
cost plus one attestation step. No polling loop may hold a runner for the
duration of PR checks.

**Constraints**: No application code under `packages/**`; no secrets or private
keys in the repository; workflow actions remain SHA-pinned; permissions remain
least-privilege; no weakening of lint, typecheck, test, build, e2e, audit,
dependency review, CodeQL, Scorecard, or docs checks; migration remains
reversible until the owner merges the migration PR on the trunk.

**Scale/Scope**: 9 existing workflow files reduced/reworked to 7 total
workflow files (CI, CodeQL, Scorecard, Docs, Release, Release Publish, and any
unrelated existing automation if present); `.github/dependabot.yml`;
`.changeset/config.json`; settings script; release/branching/security docs;
README/contributor references; `AGENTS.md`; spec and ADR artifacts.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Application | Verdict |
|-----------|-------------|---------|
| I. Single-organization/self-hosted | N/A — repository automation only. | PASS |
| II. Importer-first | N/A — no importer contract or importer package changes. | PASS |
| III. Two-level taxonomy | N/A — no taxonomy change. | PASS |
| IV. Environment-as-instance | N/A — GitHub Environments here are deployment protection surfaces, not catalog environments. Terminology is kept distinct in docs. | PASS |
| V. Factual vs. meaning layer | N/A — no catalog graph or importer-authored meaning changes. | PASS |
| VI. Test-first | Adapted for infrastructure: validation scenarios are designed before implementation in `quickstart.md`; the migration PR must pass existing CI. No product surface changes means no Playwright spec is applicable. | PASS (explicit adaptation) |
| VII. Observability | N/A for runtime telemetry; workflows must fail loudly and emit concise operational messages for release state, no secret leakage. | PASS |
| Documentation rules | Branching/release/security/contributor/agent docs update in the same change; generated docs are not hand-edited. | PASS |
| Dependency/supply-chain rules | New workflow actions are official GitHub actions, pinned by full SHA, published more than 7 days before use; no package dependencies added. | PASS |
| ADR fidelity | ADR-134 is already written, registered, and back-linked from ADR-031. Implementation must not contradict it. | PASS |

No violations requiring justification.

## Project Structure

### Documentation (this feature)

```text
specs/085-trunk-based-releases/
├── plan.md              # This file
├── research.md          # Decision and verification log
├── data-model.md        # Branch/tag/release process states and invariants
├── quickstart.md        # Cutover, validation, negative-test, rollback runbook
├── contracts/
│   └── pipelines.md     # Workflow, credential, ruleset, environment contracts
└── tasks.md             # (/speckit-tasks output)
```

### Source Code (repository root)

```text
.github/workflows/
├── ci.yml                  # MODIFIED — main + release/** triggers; remove main-guard
├── codeql.yml              # MODIFIED — main + release/** triggers
├── scorecard.yml           # MODIFIED — main + release/** triggers
├── docs.yml                # MODIFIED — prod docs from latest v* tag; dev docs from main
├── release.yml             # REWRITTEN — same-branch version PR preparation
├── release-publish.yml     # NEW — approval-gated tag + artifact publication
├── promote.yml             # DELETED
├── backmerge.yml           # DELETED
├── tag.yml                 # DELETED (folded into release-publish.yml)
└── publish.yml             # DELETED (folded into release-publish.yml)

.github/dependabot.yml      # MODIFIED — main target/default
.changeset/config.json      # MODIFIED — baseBranch: main
scripts/
├── cutover-branch-settings.sh # DELETED/REPLACED
└── trunk-branch-settings.sh   # NEW — owner-run idempotent settings script

docs/
├── branching-and-releasing.md # REWRITTEN
├── release.md                 # REWRITTEN/UPDATED
├── security.md                # UPDATED if it references branch/support flow
└── other live references      # UPDATED per inventory

SECURITY.md                 # UPDATED — latest-minor support policy
README.md                   # UPDATED — branch/release references
CONTRIBUTING.md or docs/contributing.md # UPDATED — trunk contribution flow
AGENTS.md                   # UPDATED — trunk instructions for agents
researches/adrs/ADR-134-*   # ALREADY ADDED — ratified decision record
researches/branch-release-strategy_research.md # UPDATED — grilling outcome brief
```

**Structure Decision**: All changes are repository-root infrastructure,
documentation, or configuration. No `packages/**` application code is
modified. The migration is prepared in one PR against `develop`, retargeted
to `main` during the owner cutover, and merged as the first trunk PR.

## Phase 0 research summary

See [research.md](research.md). There are no unresolved `NEEDS CLARIFICATION`
items: the owner settled all material decisions in two grilling rounds, and
implementation facts were verified against the GitHub API/documentation.

## Phase 1 design artifacts

- [data-model.md](data-model.md) — process entities, state transitions, and invariants
- [contracts/pipelines.md](contracts/pipelines.md) — workflow, credential, ruleset, environment contracts
- [quickstart.md](quickstart.md) — owner cutover, validation, negative-test, and rollback runbook

## Post-design Constitution Check

| Gate | Result |
|------|--------|
| No application/package surface changed | PASS by design |
| Test/validation surface defined before implementation | PASS — quickstart validation scenarios are pre-written |
| No secrets in repository or logs | PASS — only variable/secret names are documented |
| SHA pinning and least privilege | PASS — exact action SHAs and permissions are contractual |
| ADR fidelity | PASS — plan implements ADR-134 without changes |

## Complexity Tracking

No constitution violations — table omitted.
