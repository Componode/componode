# Data Model: Product Supporting Infrastructure UI

No database tables, columns, constraints, enums, or migrations are added. The feature derives read-only projections over the existing Product dependency scope and the spec-091 observed-topology claim tables.

## Existing authoritative inputs

| Input | Meaning | Use in this feature |
| --- | --- | --- |
| `product_depends_on_component` | Direct Product→Component `DEPENDS_ON` edges | Root of DIRECT reachability |
| `product_depends_on_component_group` + `component_group_members` | Product→group edges expanded at read time | Root of GROUP reachability |
| `product_composes` | Human-authored Product composition DAG | Determines INHERITED reachability through composed descendants |
| `component_instances` | Instance-scoped topology subjects | Instance attribution, environment, status, gone filtering |
| `observed_runs_on_claims` | Current placement claims | Factual support rows |
| `observed_attached_to_claims` | Current network attachment claims | Factual support rows |
| `observed_mounts_claims` | Current destination-qualified storage mount claims | Factual support rows |
| `importer_sources` + bound `importer_configs` | Provenance and visibility boundary | Current visibility and hidden counts |

## API model additions

### `ProductSupportingInfrastructureSummary`

Returned by `GET /products/:slug/supporting-infrastructure/summary`.

| Field | Type | Meaning |
| --- | --- | --- |
| `product` | `{id, name, slug}` | Focused Product identity |
| `includeGone` | boolean | Visibility mode used for the aggregate |
| `scope` | object | Product-scope coverage totals |
| `components` | array | One compact aggregate entry per reachable Component |

### `ProductSupportingInfrastructureScopeSummary`

| Field | Type | Meaning |
| --- | --- | --- |
| `reachableComponentCount` | integer | Deduplicated Components in the same scope as the Product Components tab |
| `componentsWithVisibleSupport` | integer | Reachable Components whose visible distinct-target count is greater than zero |
| `componentsWithoutVisibleSupport` | integer | Reachable Components with zero distinct visible targets; hidden claims may still exist |
| `hiddenClaimCount` | integer | Persisted claim rows hidden by Source/config visibility across the reachable scope, under the same gone/target filters as the detail read |

### `ProductSupportingInfrastructureComponentSummary`

| Field | Type | Meaning |
| --- | --- | --- |
| `component` | Component reference | Reachable Component identity (`id`, `name`, `slug`, `category`, `provider`, `resourceType`, `lifecycle`) |
| `depSources` | `DepSource[]` | Full reachability attribution from the existing Product scope |
| `visibleTargetCount` | integer | Count of distinct non-retired visible target Components across `RUNS_ON`, `ATTACHED_TO`, and `MOUNTS` for that Component's subject instances |
| `hiddenClaimCount` | integer | Persisted claim rows hidden by Source/config visibility for that Component, using detail-read visibility semantics |

`visibleTargetCount` deliberately counts distinct target Components, not claims, rows, destinations, instances, or provenance entries. A target involved in several relations or mounted at several destinations still counts once in the compact affordance.

## Detail rows reuse the existing model

Expanded rows use the unchanged `ObservedTopologyReadResult` contract from spec 093 in forward direction:

- one logical row per relation + subject instance + target + destination;
- exact corroboration grouped into one row with all provenance entries;
- target and subject Component references embedded;
- pagination and hidden counts supplied by the server;
- `RETIRED` targets excluded and gone subjects default-excluded.

No Product-specific fields are added to that canonical component read. Owning-Component context comes from the expanded Product row and the Product scope attribution.

## Derived visibility rules

The summary must mirror the detail read:

1. A visible claim requires a non-retired reporting Source, a currently bound config, and that config's current `importObservedTopology` opt-in.
2. Retired target Components are excluded from visible counts.
3. Gone subject instances are excluded unless `includeGone=true`.
4. Hidden counts count persisted claim rows affected by Source/config visibility; hidden rows are never serialized.
5. Claims are current one-hop facts only. No recursive traversal or inferred target is represented.

## Frontend view model additions

| View concept | Contents |
| --- | --- |
| `ProductSupportSummaryView` | Product identity, include-gone mode, scope totals, per-Component count map |
| `ProductComponentSupportSummary` | Component id, visible target count, hidden claim count |
| `ProductComponentRow` | Existing row plus visible reachability labels and expansion state |
| `SupportingInfrastructurePanel` | Lazy forward observed-topology view for one expanded Component |

## State semantics

| State | Presentation rule |
| --- | --- |
| Summary loading | compact skeleton/loading state above or within the Components card; existing Component rows remain intact |
| Summary error | inline error with retry; rows do not fabricate zero support counts |
| Component has visible targets | expandable affordance with distinct-target count |
| Component has no visible targets | expandable affordance/copy says no visible supporting infrastructure was reported |
| Hidden claims exist | informational count-only notice; no hidden rows exposed |
| Detail loading | table-shaped skeleton inside the expanded row |
| Detail error | inline error with retry scoped to that expanded section |
| Gone excluded/default | control off and gone subjects absent |
| Gone included | explicit control on; affected rows carry `GONE` status and factual last-observed context |

## Persistence and write-path boundary

This feature performs no writes. Product dependency edges, Product health, importer behavior, claim persistence, claim reconciliation, Source lifecycle, and bound configuration behavior remain unchanged.
