# Claude Code profile

Agents live in `.claude/agents/`, each pinning its model and effort:
`speckit-worker` (`claude-sonnet-5-6`, medium), `speckit-reviewer`
(`claude-haiku-5-5`, high), `speckit-shipper` (`claude-haiku-5-5`, high).
The parent keeps the session's model (recommended `claude-sonnet-5-6`).

| Stage | Owner | Model |
| ----- | ----- | ----- |
| 1-3 specify, clarify, plan, tasks | parent | session model |
| 4 implement | `speckit-worker` | Sonnet |
| 5 converge | parent; read-only diff audits → `speckit-reviewer`; `tasks_appended` execution → `speckit-worker` | session model; Haiku audit, Sonnet fixes |
| 6 review | both `code-review` axes → `speckit-reviewer`; findings injected by the parent; fixes → `speckit-worker` | Haiku audit, Sonnet fixes |
| 7 sanity converge | parent; `tasks_appended` → `speckit-worker`, then re-enter Stage 5 | session model; Sonnet fixes |
| 8 ship | `speckit-shipper` | Haiku |

`speckit-reviewer` has no Write or Edit tools; its prompt limits Bash to
read-only git commands.
