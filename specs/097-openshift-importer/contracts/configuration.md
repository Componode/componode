# Contract: OpenShift configuration, credentials and RBAC

## Config scope (zod, `.strict()` per ADR-095)

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `endpoint` | https URL | — (required) | no userinfo, no query/fragment; canonicalized for identity |
| `sourceKey` | string | — | optional identity pin; precedes `endpoint` in the fallback chain |
| `projectInclude` | string[] | `[]` | globs `*`/`?`; empty = all |
| `projectExclude` | string[] | `[]` | exclusion wins |
| `includeSystemProjects` | boolean | `false` | when false, `openshift-*`, `kube-*`, `default` skipped |
| `environmentLabel` | string | `environment` | read from object then Project labels |
| `environmentMap` | record<string, Environment> | `{}` | unmapped → `OTHER` |
| `autoGroup` | boolean | `true` | `false` freezes auto groups |

Refinement: `endpoint` must be `https:`. Frontend renders the form from this
schema; `environmentMap`, `sourceKey`, `environmentLabel` sit under "Advanced".

## Credentials

`token` (required) and `caCert` (optional PEM). Stored AES-256-GCM in `credentials`,
write-only over the API (ADR-107).

## Minimal read-only RBAC (documented in `docs/importers/openshift.md`)

`list` only — no `get`/`watch` on workloads, and nothing on `secrets`/`configmaps`:

| apiGroup | resources |
| --- | --- |
| `config.openshift.io` | `clusterversions`, `infrastructures` (get/list) |
| `project.openshift.io` | `projects` |
| `apps` | `deployments`, `statefulsets`, `daemonsets` |
| `apps.openshift.io` | `deploymentconfigs` |
| `batch` | `cronjobs` |
| `route.openshift.io` | `routes` |
| `""` (core) | `persistentvolumeclaims`, `namespaces` (fallback only) |

Exact verbs/binding scope are validated against a real cluster in a manual task;
the Playwright mock cannot prove RBAC.

## Documentation contract

`docs/importers/openshift.md` covers: what is/is not imported, cluster-side setup
(ServiceAccount, token, ClusterRole + binding), credentials, every config field
(generated `contract` region), the failure policy, grouping, environment mapping,
common failures. Sidebar: **Importers → OpenShift**.
