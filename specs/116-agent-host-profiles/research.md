# Research: Agent Host Profiles for speckit-auto

## D1 - Neutral skill plus per-host profiles

Decision: keep `SKILL.md` neutral; disclose per-host detail in `PROFILES/*.md` behind one pointer.
Rationale: one source of truth for the pipeline; only the matching host pays the context cost (progressive disclosure per the `writing-for-agents` skill).
Alternatives: inline host branches (bloats every run), three forked skills (drift).

## D2 - Agent file locations and formats

- Devin: `.devin/agents/<name>.md`, frontmatter `name`, `description`, `model`, `allowed-tools`, `max-nesting`. `model:` is the only way to run a write-capable subagent off the parent's model; the default is the router-selected subagent model, not the parent's. Source: Devin CLI `subagents.mdx` (Custom Subagents).
- Claude Code: `.claude/agents/<name>.md`, Markdown with YAML frontmatter including `model`. Source: code.claude.com sub-agents doc.
- Codex: `.codex/agents/<name>.toml` with `name`, `description`, `developer_instructions`, optional `model`, `model_reasoning_effort`. Source: developers.openai.com Codex subagents.

## D3 - Nesting

Devin subagents cannot spawn subagents unless `max-nesting` is set. `code-review` fans out Standards and Spec sub-agents, so it runs in the parent on Devin and Codex. On Claude the reviewer agent is what `code-review` sub-agents use.

## D4 - Approvals

Devin background subagents auto-deny unapproved tools; the ship worker runs in the foreground so `git push` and `gh pr create` can be approved.

## D5 - Model identifiers

Supplied names: `claude-sonnet-5-6`, `claude-haiku-5-5`, `gpt-6.2-sol`, `gpt-6-luna`. These could not be verified from primary documentation and Devin's `model:` takes its own aliases. Files carry `VERIFY` markers; Devin's worker pins the parent's Sonnet 5.5.
