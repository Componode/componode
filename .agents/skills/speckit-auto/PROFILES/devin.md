# Devin profile

Parent model: the session model (Claude Sonnet 5.5 Medium). Worker:
`speckit-worker` (`.devin/agents/speckit-worker.md`), started with
`run_subagent`.

| Stage | Owner | Notes |
| ----- | ----- | ----- |
| 1-3 specify, clarify, plan, tasks | parent | |
| 4 implement | `speckit-worker` | one brief per `/speckit-implement` pass |
| 5 converge | parent | parent owns the cumulative counter; `tasks_appended` execution → worker |
| 6 review | parent runs `code-review` | it fans out its own sub-agents and a subagent cannot nest; findings injected by the parent, remediation → worker |
| 7 sanity converge | parent | `tasks_appended` → worker, then re-enter Stage 5 |
| 8 ship | `speckit-worker`, foreground | exit checks, changed-package `pnpm` verification, `docs:*:check`, `git commit -F`, `git push`, `gh pr create --body-file`; parent reports the PR URL only after seeing it in the result |

Run the ship worker in the foreground: background subagents auto-deny
unapproved tools, and push and PR creation need approval.
