# API changes (all under `/api/v1`, any authenticated role)

Shapes are in [data-model.md](../data-model.md).

| Route | Change |
| --- | --- |
| `GET /dashboard/attention` | New. ADR-130 envelope + top-level `importerIssues`. Params: `page`, `pageSize`, `sort=severity\|latest\|name` (default `severity`), `order` (default `asc`), `search` (label), `kind` (CSV of `ATTENTION_KINDS`). Role filtering before paging and totals. |
| `GET /dashboard/gaps` | New. Coverage and freshness counts. |
| `GET /dashboard/summary` | Inventory only. |
| `GET /importer-configs` | Row gains `freshness`, `lastRun`, `runHistory`, `credentials`; new `freshness` CSV filter. |
| `GET /importer-sources`, `/{id}` | `freshness`; list gains `freshness` CSV filter. |
| `GET /agents` | `status` accepts CSV. |
| `GET /products/{slug}` | Component refs enriched. |
| run / run-error reads | Non-ADMIN: `errorType` limited to `RUN_ERROR_TYPES`. |

For `sort=latest`, `order=desc` is newest first. `sort=severity&order=asc` is
the default order.
