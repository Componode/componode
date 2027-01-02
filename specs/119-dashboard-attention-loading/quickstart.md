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

Measured 2027-01-02. Before-figures: [research.md](./research.md).

| Measure | Before | After |
| --- | --- | --- |
| Entry JS chunk (`index-*.js`) | 1,391.50 kB (386.05 kB gzip), the only chunk | 804.60 kB (244.83 kB gzip); page code is in per-route chunks |
| CSS | 143.45 kB (22.04 kB gzip) | 143.13 kB (22.02 kB gzip) |
| Dashboard and shell reads (ADMIN) | 3 endpoints plus 2 badge endpoints; two of them swept every page | 7 requests, one per endpoint, no sweep |

After-figures for the ADMIN dashboard, from `journeys/dashboard-attention.spec.ts`
in a full Playwright run (decoded JSON bytes). The before-reads were not
measured in bytes.

| Request under `/api/v1` | Bytes |
| --- | --- |
| `/auth/session` | 116 |
| `/dashboard/attention?pageSize=10` | 2,256 |
| `/dashboard/gaps` | 291 |
| `/dashboard/summary` | 376 |
| `/audit/activity?pageSize=5` | 2,526 |
| `/agents?pageSize=1&status=OFFLINE%2CNEVER_CONNECTED` | 644 |
| `/suggestions?status=PENDING&page=1&pageSize=1` | 605 |
| **Total (7 requests)** | **6,814** |

The before dashboard reads, listed in research.md, were `/dashboard/summary`,
every page of `/importer-configs` and `/audit/activity`, plus the badge reads
`/suggestions` and every page of `/agents`.
