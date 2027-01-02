# Data model: spec 119

No schema change. All shapes are derived and live in `packages/core`.

## SourceFreshness
`{ state, lastCompletedRunAt: string | null }`
`state`: `FRESH | STALE | UNSCHEDULED | NEVER_IMPORTED | UNMONITORED`
(`SOURCE_FRESHNESS_STATES`). First match wins:

| Condition | State |
| --- | --- |
| Source `RETIRED` | `null` (no freshness) |
| Source `UNMONITORED` or no bound config | `UNMONITORED` |
| no `COMPLETED` run | `NEVER_IMPORTED` |
| config disabled, no schedule, or unevaluable cron | `UNSCHEDULED` |
| second scheduled time after the last completed run < now | `STALE` |
| otherwise | `FRESH` |

Source freshness uses runs with its `sourceId`; config freshness uses runs with
its `configId` (never `UNMONITORED`). Last completed = max `completedAt`.

## AttentionItem
`{ key, kind, kinds[], label, detail, href, at, failureCount, owner, affectedProducts }`

- `key`: `<itemType>:<id>`; one item per key.
- `ATTENTION_KINDS` in rank order: `FAILED_RUN`, `PRODUCT_ERROR`,
  `INSTANCE_ERROR`, `INSTANCE_GONE`, `STALE_SOURCE`, `OFFLINE_AGENT`,
  `CREDENTIAL_EXPIRING`, `CERTIFICATE_CHANGED`, `SUNSET_OVERDUE_PRODUCT`,
  `SUNSET_OVERDUE_COMPONENT`.
- `kind` is the highest-ranked of `kinds`; `detail`, `href`, `failureCount`
  describe `kind`. `at` is the newest time across the item's reasons (FR-010).
- Libraries are left out of counts (FR-003), not of attention: a library with
  failing instances still raises a row.
- `owner`: `{ type: "TEAM" | "LOB", name } | null` (team first).
- `affectedProducts`: component items only, else `null`:
  `{ total, items: [{ name, slug }] }` (first 3 by name; non-retired products
  depending directly or through a group).

| Item | Kind | Rule | failureCount | at |
| --- | --- | --- | --- | --- |
| Importer config | `FAILED_RUN` | failed runs newer than its newest completed run | number of them | latest |
| Importer config | `STALE_SOURCE` | config freshness `STALE` and no failed row | null | last completed |
| Component (`ACTIVE`) | `INSTANCE_ERROR` / `INSTANCE_GONE` | instances in that status | that count | newest `lastSeenAt` |
| Component | `CERTIFICATE_CHANGED` | unacknowledged change (ADR-137) | null | `changedAt` |
| Component (coverage population) | `SUNSET_OVERDUE_COMPONENT` | `sunsetAt` past | null | `sunsetAt` |
| Product (not retired) | `PRODUCT_ERROR` | ADR-112 headline `ERROR` | source components with an `ERROR` instance | newest such `lastSeenAt` |
| Product (`ACTIVE`) | `SUNSET_OVERDUE_PRODUCT` | `sunsetAt` past | null | `sunsetAt` |
| Agent (ADMIN) | `OFFLINE_AGENT` | `OFFLINE` with bound configs | null | `lastSeenAt` |
| Credential (ADMIN) | `CREDENTIAL_EXPIRING` | `ACTIVE`, expires within 30 days | null | `expiresAt` |

Default order: rank, then `at` newest first (sunsets and expiry oldest first),
then `key`.

`importerIssues` = items whose `kind` is `FAILED_RUN`, `STALE_SOURCE` or
`OFFLINE_AGENT`.

## Dashboard inventory
`{ products: {total, byType}, components: {total, libraries}, instances:
{total, byStatus: {RUNNING, STOPPED, ERROR}, gone}, deltas, activeImporters,
lastImportAt }`, populations per FR-003.

## Dashboard gaps
`{ coverage: CatalogCoverage, freshness: { sources: Record<state, number>,
neverImportedConfigs: number } }`.

## List enrichments
- Importer config list row: `freshness`, `lastRun: {id,status,completedAt,assetsProcessed} | null`,
  `credentials: {id,label}[] | null` (`null` for non-ADMIN),
  `runHistory: {day,created,updated,failed}[]` (14 days). The cards read
  run aggregates once per row before, which FR-015 forbids.
- Config freshness is `null` when every Source bound to the config is
  `RETIRED`, matching the Source read; such a config raises no `STALE_SOURCE`.
- Importer source list and detail: `freshness | null`.
- Product detail component ref: `provider`, `resourceType`, `instanceCount`
  (non-`GONE`), `componentGroups: {name}[]`, `lastSeenAt` — as the components
  list computes them.
