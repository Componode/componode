# Data Model: OpenShift Operators, ImageStreams and BuildConfigs

No schema change. New asset shapes (all `provider: OPENSHIFT`-equivalent, as existing importer assets):

| Kind | Category | resourceType | externalId (after identity qualifier) | Instances |
|---|---|---|---|---|
| Operator | CONTAINER_ORCHESTRATION | Operator | `Operator/{package}@{ns}` | 1 aggregate (status from CSV phase) |
| ImageStream | PACKAGE_REGISTRY | ImageStream | `{project}:ImageStream/{name}` | none |
| BuildConfig | JOB | BuildConfig | `{project}:BuildConfig/{name}` | none |

## details (allowlisted)
- **Operator**: `package`, `channel`, `catalogSource`, `catalogSourceNamespace`, `installedVersion?`, `phase?`, `namespace`, `installPlanApproval`, `catalogSourceHealthy` (bool|null).
- **ImageStream**: `project`, `tags[]` = `{name, sourceKind?, sourceRef?, digest?, resolved}`.
- **BuildConfig**: `project`, `strategy`, `triggers[]` (types only), `outputKind`, `outputImageStream?`, `inputImageStream?`, `gitSource?` (userinfo/query stripped), `lastVersion?`.
- **Workload** (extended): `managedBy?` (Operator name), `imageStreams?` (names).

## Relationships (declared edges, only with `importDeclaredEdges`)
workload→Operator, workload→ImageStream, BuildConfig→ImageStream (input and output, de-duplicated). All `DEPENDS_ON`; targets resolved only within the run.

## State
Operator instance: Succeeded→RUNNING; failed/transitional phases→ERROR; no installed CSV→STOPPED. Retirement follows core source-scoped reconciliation.

## Config
`importPlatformObjects: boolean` (default false). `importDeclaredEdges` refine additionally accepts it as an edge source.
