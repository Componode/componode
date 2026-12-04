# Data Model: Component Topology Inspection

No database tables, columns, constraints, enums, or migrations are added. The feature reads the spec-091 claim tables and additively enriches the existing API response model.

## API entity changes

### `ObservedTopologyClaimItem` (additive)

| Field | Type | Change | Meaning |
| --- | --- | --- | --- |
| `relation` | `RUNS_ON` / `ATTACHED_TO` / `MOUNTS` | unchanged | Factual relation meaning |
| `subjectInstance` | instance reference | unchanged | Instance-scoped subject, including reported/effective environment and operational status |
| `subjectComponent` | Component reference | **added, required** | Owning Component of the subject instance; enables reverse-row identity and navigation without per-row lookups |
| `targetComponent` | Component reference | unchanged | Logical infrastructure target of the claim |
| `destination` | string/null | unchanged | Exact mount destination qualifier for `MOUNTS`; null otherwise |
| `provenance` | array of provenance entries | unchanged | Independent visible Source/run evidence for exact corroboration |

### Component reference shape

`subjectComponent` reuses the same shape as `ObservedTopologyComponentRef`:

| Field | Meaning |
| --- | --- |
| `id` | stable Component id |
| `name` | display name |
| `slug` | detail-route identity |
| `category` | controlled category |
| `provider` | controlled provider |
| `resourceType` | provider-native type |
| `lifecycle` | logical lifecycle |

## Read-side filtering and visibility (inherited, unchanged)

- Forward reads select claims whose subject instances belong to the focused Component.
- Reverse reads select claims whose target Component is the focused Component.
- Only currently visible Sources contribute rows: Source not retired, bound config present, and bound config currently topology-enabled.
- Retired target Components and gone subject instances are default-excluded; gone subjects require explicit `includeGone`.
- Hidden rows are counted in `visibility.hiddenClaimCount` but never serialized.

## View model additions

The frontend mapper converts the API response into a topology view model. No API contract type is read directly by JSX presentation code.

| View concept | Contents |
| --- | --- |
| `ObservedTopologyView` | focused Component, direction, rows, pagination, hidden claim count |
| `ObservedTopologyRow` | row key, relation phrase data, subject instance, subject Component, target Component, destination, provenance entries, latest observed time |
| `ObservedTopologyProvenanceView` | readable Source/importer identity, optional Source/run link ids, created and last-observed times |

Row keys combine relation, subject instance id, target Component id, and destination so exact corroboration remains grouped while distinct facts remain stable across pagination/refetch.

## State semantics

| State | Presentation rule |
| --- | --- |
| Loading | table-shaped skeleton inside the Topology panel |
| Visible rows | paginated table with hidden-count notice when count > 0 |
| Empty visible set | direction-specific honest empty state; hidden count still disclosed when present |
| Hidden rows | count only; no row target/subject/provenance leakage |
| Error | standard inline error with retry |
| Forbidden/not found | standard state; no fabricated empty topology |
| Gone excluded/default | control is off and gone subjects absent |
| Gone included | explicit control on; `GONE` status badge visible on affected rows |

## Persistence and write-path boundary

This feature performs no topology writes. Claim insertion, refresh, retirement, reconciliation, importer validation, Source lifecycle, and config binding remain owned by specs 091/092 and ADR-136/ADR-121.
