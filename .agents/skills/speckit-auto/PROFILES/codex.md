# Codex profile

Agents live in `.codex/agents/`: `speckit-worker` (`gpt-6.2-sol`, medium
reasoning) and `speckit-shipper` (`gpt-6-luna`). Exact model ids are marked
`VERIFY` in each file.

| Stage | Owner | Model |
| ----- | ----- | ----- |
| 1-3 specify, clarify, plan, tasks | parent | `gpt-6.2-sol`, medium or high |
| 4 implement | `speckit-worker` | `gpt-6.2-sol`, medium |
| 5 converge | parent; `tasks_appended` execution → `speckit-worker` | `gpt-6.2-sol`, medium |
| 6 review | parent runs `code-review` (it fans out its own sub-agents); findings injected by the parent; remediation → `speckit-worker` | `gpt-6.2-sol`, medium |
| 7 sanity converge | parent; `tasks_appended` → `speckit-worker`, then re-enter Stage 5 | `gpt-6.2-sol`, medium |
| 8 ship | `speckit-shipper` | `gpt-6-luna` |
