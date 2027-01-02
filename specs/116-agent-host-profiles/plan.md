# Implementation Plan: Agent Host Profiles for speckit-auto

**Branch**: `116-agent-host-profiles` | **Date**: 2027-01-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/116-agent-host-profiles/spec.md`

## Summary

Keep `speckit-auto/SKILL.md` as the single neutral pipeline. Add a shared
"Delegation contract" (brief and result shapes, parent-owned counters) and one
pointer to three short host profiles under `PROFILES/`. Ship per-host subagent
definitions in each tool's native location. No application code changes.

## Technical Context

**Language/Version**: Markdown, YAML frontmatter, TOML (Codex agent files)

**Primary Dependencies**: None (agent host documentation formats only)

**Storage**: N/A

**Testing**: Structural checks by file comparison and frontmatter review; no app test surface

**Target Platform**: Devin CLI/Desktop, Claude Code, Codex CLI

**Project Type**: Agent tooling / documentation

**Performance Goals**: N/A

**Constraints**: `.agents/skills/speckit-auto` and `.claude/skills/speckit-auto` stay byte-identical; pipeline stages, budgets and abort conditions unchanged; no secrets in any file

**Scale/Scope**: 3 profiles, 8 agent files, 2 skill copies, 1 docs note

## Constitution Check

- I-V (product principles): not touched; no product code, schema, or API.
- VI Test-First: no executable behavior is added. The verifiable artifacts are structural (stage ownership table complete, copies identical, frontmatter valid); tasks verify these.
- VII Observability: N/A.
- Spec-Driven Workflow: followed via `speckit-auto`.
- AGENTS.md Playwright rule: the change set touches no UI, API, importer, or catalog data, so there is no Playwright surface to cover. Recorded as a deliberate exemption.
- ADR fidelity: no contract surface is extended; no ADR needed (decision recorded in spec Assumptions).

Gate: pass.

## Design decisions (see research.md)

- D1: Neutral `SKILL.md` + `PROFILES/{devin,claude,codex}.md`, loaded on host match.
- D2: Agent files in `.devin/agents/`, `.claude/agents/`, `.codex/agents/`.
- D3: `code-review` runs in the parent on Devin and Codex (nesting); Claude uses a read-only reviewer.
- D4: Ship worker foreground on Devin.
- D5: Parent owns round counters; fixed brief/result contract.

## Project Structure

### Documentation (this feature)

```text
specs/116-agent-host-profiles/
├── spec.md
├── plan.md
├── research.md
├── tasks.md
└── checklists/requirements.md
```

### Source (repository root)

```text
.agents/skills/speckit-auto/
├── SKILL.md                 # edited: delegation contract + profile pointer
└── PROFILES/
    ├── devin.md
    ├── claude.md
    └── codex.md
.claude/skills/speckit-auto/ # byte-identical mirror of the above
.devin/agents/speckit-worker.md
.claude/agents/speckit-worker.md
.claude/agents/speckit-reviewer.md
.claude/agents/speckit-shipper.md
.codex/agents/speckit-worker.toml
.codex/agents/speckit-shipper.toml
docs/contributing.md         # note: keep skill copies in sync
docs/roadmap.md              # shipped entry at ship time
```

**Structure Decision**: Agent tooling lives beside existing skills; no package changes.

## Complexity Tracking

No constitution violations.
