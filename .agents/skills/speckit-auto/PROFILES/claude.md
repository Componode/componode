# Claude Code profile

Agents live in `.claude/agents/`: `speckit-worker` (Sonnet),
`speckit-reviewer` (Haiku, read-only), `speckit-shipper` (Haiku).
Exact model ids are marked `VERIFY` in each file.

| Stage | Owner | Model |
| ----- | ----- | ----- |
| 1-3 specify, clarify, plan, tasks | parent | Sonnet |
| 4 implement | `speckit-worker` | Sonnet |
| 5 converge | parent; read-only diff audits → `speckit-reviewer`; `tasks_appended` execution → `speckit-worker` | Sonnet / Haiku |
| 6 review | both `code-review` axes → `speckit-reviewer`; findings injected by the parent; fixes → `speckit-worker` | Haiku audit, Sonnet fixes |
| 7 sanity converge | parent; `tasks_appended` → `speckit-worker`, then re-enter Stage 5 | Sonnet |
| 8 ship | `speckit-shipper` | Haiku |

`speckit-reviewer` has no write tools; it never edits files.
