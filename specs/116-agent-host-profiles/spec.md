# Feature Specification: Agent Host Profiles for speckit-auto

**Feature Branch**: `116-agent-host-profiles`

**Created**: 2027-01-02

**Status**: Shipped

**Input**: User description: "Customize the speckit-auto pipeline per agent host (Devin, Claude Code, Codex) so each tool's strengths are used: which stages stay in the parent session, which are delegated to a worker subagent, which model runs each stage, and who runs final verification and shipping. The pipeline stays a single source of truth; per-host differences live in short host profiles plus subagent definition files."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Devin runs the pipeline with delegated implementation (Priority: P1)

A maintainer runs `speckit-auto` in Devin. Specify, clarify, plan and tasks stay in the parent session. Implementation passes (initial implement, converge-appended tasks, review remediation) are handed to a `speckit-worker` subagent. Converge and code-review stay in the parent, which owns the cumulative round counters. Ship verification and PR creation are handed to the worker in the foreground.

**Why this priority**: Devin is the host the maintainer uses now; it proves the profile mechanism end to end.

**Independent Test**: Run the pipeline on a trivial spec in Devin and confirm from the transcript that Stages 4, 5/6/7 remediation and 8 each invoke `speckit-worker`, that converge and code-review run in the parent, and that a PR URL is reported.

**Acceptance Scenarios**:

1. **Given** a Devin session, **When** `speckit-auto` reaches Stage 4, **Then** the parent delegates implementation to `speckit-worker` with a brief naming the feature directory, `tasks.md` path, stage, and task IDs, and receives tasks done, tasks blocked and files touched.
2. **Given** converge reports `tasks_appended`, **When** the parent continues, **Then** the worker executes only the appended tasks and the parent increments the cumulative round counter.
3. **Given** `code-review` reports findings, **When** the parent continues, **Then** it appends a `## Phase N: Review` section to `tasks.md` with sequential `T{M+1:03d}` IDs and delegates remediation to the worker.
4. **Given** Stage 8, **When** the worker pushes and opens the PR, **Then** it runs in the foreground so approvals can be granted, and the parent reports a PR URL only after seeing one in the worker's result.
5. **Given** a worker task is blocked, **When** the worker returns, **Then** the pipeline stops and surfaces the blocker.

---

### User Story 2 - Claude Code runs the pipeline with a cheap read-only reviewer (Priority: P2)

A maintainer runs `speckit-auto` in Claude Code. Stages 1-4 run on the Sonnet model, review audits run through a read-only Haiku `speckit-reviewer`, fixes stay on Sonnet, and Stage 8 runs on Haiku.

**Why this priority**: Second host to exercise the same mechanism with a different delegation shape.

**Independent Test**: Read the Claude profile and subagent files and confirm each stage maps to the stated model and that the reviewer has no write tools.

**Acceptance Scenarios**:

1. **Given** a Claude Code session, **When** `code-review` runs, **Then** both of its axes use `speckit-reviewer`, which cannot edit files.
2. **Given** review findings, **When** remediation runs, **Then** it runs on the Sonnet worker, not the reviewer.
3. **Given** Stage 8, **When** verification and shipping run, **Then** they run on the Haiku-backed worker.

---

### User Story 3 - Codex runs the pipeline with a delegated worker (Priority: P2)

A maintainer runs `speckit-auto` in Codex. Stages 1-3, converge and code-review run in the parent at medium reasoning. Implementation passes (Stages 4, 5, 7 and Stage 6 remediation) go to a `speckit-worker`. Stage 8 verification and shipping go to a lighter model.

**Why this priority**: Completes the three-host matrix and closes the gap that the Codex notes left on who fixes review findings.

**Independent Test**: Read the Codex profile and agent definitions and confirm every stage has exactly one owner.

**Acceptance Scenarios**:

1. **Given** a Codex session, **When** review findings exist, **Then** the parent injects them into `tasks.md` and the worker remediates.
2. **Given** Stage 8, **When** it runs, **Then** a lighter-model worker performs verification, commit, push and PR creation.

---

### User Story 4 - One pipeline, three thin profiles (Priority: P1)

A maintainer editing the pipeline changes a stage once in `SKILL.md`. Host differences are confined to one short profile per host, loaded only by the matching host. A host with no profile, or an unknown host, runs the pipeline entirely in the parent session exactly as today.

**Why this priority**: Prevents forked copies drifting apart and protects existing behavior.

**Independent Test**: Diff `SKILL.md` stage text against the previous version and confirm the pipeline steps, budgets and abort conditions are unchanged; confirm the `.agents` and `.claude` copies are identical.

**Acceptance Scenarios**:

1. **Given** the updated skill, **When** a host without a profile runs it, **Then** every stage runs in the parent session with no delegation.
2. **Given** the updated skill, **When** it is read, **Then** it contains a single pointer naming the three profiles and the condition for loading each.
3. **Given** both skill copies, **When** compared, **Then** they are byte-identical, including the profile files.

---

### Edge Cases

- A subagent cannot spawn further subagents by default, so `code-review`, which fans out its own sub-agents, runs in the parent on Devin and Codex.
- A background subagent cannot request approvals, so the ship stage worker runs in the foreground.
- A model identifier in a profile cannot be confirmed by the maintainer: the profile carries a visible `VERIFY` marker and the pipeline still runs on the host's default model.
- The worker reports a blocked task or failed checklist gate: the pipeline stops; it is never forced past.
- Re-entry from Stage 7 to Stage 5 does not reset the cumulative 8-round budgets, which the parent owns.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The pipeline skill MUST remain the single source of truth for stage order, round budgets (8 each, cumulative), abort conditions and ship checks.
- **FR-002**: The skill MUST point to one host profile each for Devin, Claude Code and Codex, each loaded only when running on that host.
- **FR-003**: A host without a profile MUST run every stage in the parent session.
- **FR-004**: Each profile MUST state, for every stage 1-8, its owner (parent or worker/reviewer) and the model it runs on.
- **FR-005**: A `speckit-worker` subagent definition MUST exist for each host, with a focused prompt, write-capable tools, and a pinned model where the host allows it.
- **FR-005a**: Where a host runs Stage 8 on a different model than the implementation worker (Claude Code, Codex), a separate `speckit-shipper` subagent definition MUST exist for it; Devin's worker also performs Stage 8.
- **FR-006**: A `speckit-reviewer` read-only subagent definition MUST exist for Claude Code only; Devin and Codex run `code-review` in the parent.
- **FR-007**: Every delegation MUST use a fixed brief (feature directory, `tasks.md` path, stage, task IDs) and a fixed result (tasks done, tasks blocked, files touched).
- **FR-008**: The parent MUST own the cumulative round counters and the injection of review findings into `tasks.md` as a `## Phase N: Review` section with sequential zero-padded task IDs tagged by source.
- **FR-009**: A blocked task or failed gate reported by a worker MUST stop the pipeline and be surfaced to the user.
- **FR-010**: The ship stage worker MUST run in the foreground and the parent MUST see a PR URL before reporting completion.
- **FR-011**: Model identifiers that could not be verified MUST be marked `VERIFY` in the profile or agent file, with the reason.
- **FR-012**: The `.agents/skills/speckit-auto/` and `.claude/skills/speckit-auto/` copies MUST remain identical, and contributor documentation MUST say so.
- **FR-013**: Agent definition files MUST follow each host's documented format and location.

### Key Entities

- **Host profile**: A short per-host document mapping each pipeline stage to an owner and model.
- **Worker subagent**: A per-host write-capable delegate that executes tasks from `tasks.md` and ship steps.
- **Reviewer subagent**: A Claude-only read-only delegate used by `code-review`.
- **Delegation brief/result**: The fixed message shapes exchanged between parent and worker.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: For each of the three hosts, 8 of 8 stages have a single named owner and model in the profile.
- **SC-002**: The pipeline stage list, budgets and abort conditions in the skill are unchanged from before this feature.
- **SC-003**: A maintainer can find which stages a host delegates in under 1 minute by opening one file.
- **SC-004**: Zero drift between the two skill copies, verified by a file comparison.
- **SC-005**: Running on a host with no profile behaves identically to the pre-feature pipeline.

## Assumptions

- The maintainer approved the design in a grilling session: neutral skill plus per-host profiles (option c), agent files in `.devin/agents`, `.claude/agents` and `.codex/agents`, Claude-only reviewer, parent-owned counters, foreground ship worker.
- The exact Claude and Codex model identifiers were not supplied; they are marked `VERIFY` until confirmed. The Devin worker pins the parent's Sonnet 5.5 model.
- No ADR and no `researches/` document are produced; the decision is tooling, easy to reverse, and recorded here.
- No product code, API, schema or importer changes; roadmap and OpenAPI checks do not apply beyond the roadmap shipped entry.
