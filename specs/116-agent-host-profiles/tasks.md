# Tasks: Agent Host Profiles for speckit-auto

**Input**: Design documents from `/specs/116-agent-host-profiles/`

**Prerequisites**: plan.md, spec.md, research.md

**Tests**: No executable behavior; verification tasks are structural checks. No Playwright surface (plan.md, Constitution Check).

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [X] T001 Confirm `.gitignore` does not ignore `.devin/agents/`, `.claude/agents/`, `.codex/agents/` (`git check-ignore -v`)

---

## Phase 2: User Story 4 - One pipeline, three thin profiles (Priority: P1)

**Goal**: Neutral skill with delegation contract and a single profile pointer.

**Independent Test**: Pipeline stages, budgets and abort text unchanged; pointer names three profiles.

- [X] T002 [US4] Edit `.agents/skills/speckit-auto/SKILL.md`: add a "Host profiles" pointer (load `PROFILES/devin.md`, `claude.md` or `codex.md` for the matching host; no match means run every stage in the parent) and a "Delegation contract" section (brief: feature dir, `tasks.md` path, stage, task IDs; result: tasks done, tasks blocked, files touched; blocked means STOP; parent owns cumulative round counters and the `## Phase N: Review` injection). Leave Stages 1-8, budgets and abort conditions unchanged.
- [X] T003 [P] [US1] Create `.agents/skills/speckit-auto/PROFILES/devin.md`: stage 1-8 owner/model table per spec US1; `code-review` in parent (no nesting); ship worker foreground.
- [X] T004 [P] [US2] Create `.agents/skills/speckit-auto/PROFILES/claude.md`: stage table per spec US2; both `code-review` axes use `speckit-reviewer`; Stage 8 uses `speckit-shipper`.
- [X] T005 [P] [US3] Create `.agents/skills/speckit-auto/PROFILES/codex.md`: stage table per spec US3; worker for Stages 4, 5, 7 and Stage 6 remediation; `speckit-shipper` for Stage 8.

---

## Phase 3: User Story 1 - Devin worker (Priority: P1)

- [X] T006 [US1] Create `.devin/agents/speckit-worker.md` (frontmatter `name`, `description`, `model` pinned to the parent Sonnet 5.5 alias, `allowed-tools` read/write/edit/exec/grep/glob; prompt: execute briefed tasks, mark `[X]`, return the fixed result, stop on blocker; Stage 8 duties: AGENTS.md exit checks, changed-package pnpm verification, `docs:*:check`, `git commit -F`, `git push`, `gh pr create --body-file`).

## Phase 4: User Story 2 - Claude agents (Priority: P2)

- [X] T007 [P] [US2] Create `.claude/agents/speckit-worker.md` (model Sonnet, `VERIFY` marker for exact id).
- [X] T008 [P] [US2] Create `.claude/agents/speckit-reviewer.md` (model Haiku with `VERIFY`, read-only tools: Read, Grep, Glob, Bash for `git diff`/`git log`).
- [X] T009 [P] [US2] Create `.claude/agents/speckit-shipper.md` (model Haiku with `VERIFY`; Stage 8 duties as in T006).

## Phase 5: User Story 3 - Codex agents (Priority: P2)

- [X] T010 [P] [US3] Create `.codex/agents/speckit-worker.toml` (`gpt-6.2-sol`, `model_reasoning_effort = "medium"`, `VERIFY` comment, `developer_instructions`).
- [X] T011 [P] [US3] Create `.codex/agents/speckit-shipper.toml` (`gpt-6-luna` with `VERIFY` comment; Stage 8 duties).

---

## Phase 6: Polish & Cross-Cutting

- [X] T012 Mirror `.agents/skills/speckit-auto/` (SKILL.md and PROFILES/) into `.claude/skills/speckit-auto/` and confirm identical (`diff -r`).
- [X] T013 [P] Add a note to `docs/contributing.md` (near the existing agent/skills text) that the two speckit-auto copies and the host agent files must stay in sync.
- [X] T014 Structural verification: every stage 1-8 has one owner and model in each profile; every agent file has valid frontmatter/TOML and no secrets; `git diff` of SKILL.md shows Stage 1-8 text unchanged.
- [X] T015 Run `pnpm --filter @componode/backend docs:sidebar:check` and `docs:oracle:check`; fix any failure.

---

## Dependencies & Execution Order

- T001 first. T002-T005 then T006-T011 (profiles reference agent names). T012 after T002-T005. T014-T015 last.
- T003-T005, T007-T009, T010-T011 are parallel (distinct files).
- Ship stage (Stage 8) flips spec `Status` to `Shipped` and adds the `docs/roadmap.md` entry.

---

## Phase 7: Review

- [X] T016 [US2] Give Claude Stage 4 a single owner (`speckit-worker`) in `PROFILES/claude.md` (code-review: spec, HIGH; code-review: standards, HIGH)
- [X] T017 [US4] State in the SKILL.md Delegation contract that the Stage 8 delegate runs foreground where the host distinguishes it and the parent reports a PR URL only after seeing it in the result (FR-010) (code-review: spec, MEDIUM)
- [X] T018 [US4] Align every Stage 8 agent file and the contract on one result shape: the three lists, plus checks run and the PR URL (code-review: standards, MEDIUM)
- [X] T019 [US2] Pin `tools` on `.claude/agents/speckit-worker.md` (code-review: spec, LOW)
- [X] T020 Add the three `agents/` directories to the AGENTS.md Project Structure tree (code-review: standards, LOW)
