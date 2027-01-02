# Validation: spec 119

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm --filter @componode/backend docs:api:check
pnpm --filter @componode/backend docs:oracle:check
pnpm --filter @componode/backend docs:sidebar:check
cd playwright && pnpm e2e
```

Scenarios: spec.md user stories 1-4. Request bounds: the Playwright dashboard,
importer list and product detail specs record every `/api/v1` request.

## Baseline after the change (FR-018)

Filled in at verification. Before-figures: [research.md](./research.md).
