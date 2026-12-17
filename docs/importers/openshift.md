---
title: OpenShift importer
description: What the OpenShift importer discovers, the read-only access it needs, and how to configure it.
---

# OpenShift

The OpenShift importer inventories a **Red Hat OpenShift cluster** — its
Projects, workloads, Routes and volume claims — over the cluster's read-only
REST API, using a ServiceAccount token. It runs on the Hub, or on an Import
Agent when the cluster is only reachable from inside your network.

It targets OpenShift Container Platform 4.x and compatible distributions
(OKD, ROSA, ARO, OpenShift Dedicated) that expose the standard cluster API.
Verify new releases against your cluster before relying on them; the guide
only claims what Red Hat currently supports.

## What it imports

| Kind | Category | Notes |
| --- | --- | --- |
| Cluster | `CONTAINER_ORCHESTRATION` | One per cluster. Carries cluster version and platform when readable. |
| Project | `CONTAINER_ORCHESTRATION` | One per OpenShift Project (namespace). |
| Deployment, StatefulSet, DaemonSet, CronJob | `CONTAINER` | One Component per workload. |
| DeploymentConfig | `CONTAINER` | Flagged `deprecated` — Red Hat deprecated it in OpenShift 4.14. |
| Route | `NETWORK` | Host, target Service and TLS termination mode. |
| PersistentVolumeClaim | `STORAGE` | **Metadata only** — storage class, requested size, phase. |

Each workload gets **one aggregate Instance** — pods are never imported as
Instances. Its operational status comes from replica availability:

- `RUNNING` — all desired replicas ready (a CronJob is `RUNNING` unless suspended).
- `ERROR` — desired replicas exist but none are ready, or the controller reports
  the workload unavailable.
- `STOPPED` — scaled to zero, or a suspended CronJob.

Component names for namespaced objects are `{project}/{name}`. Importing a
DeploymentConfig, Route or claim never reads application configuration:
**Secrets and ConfigMaps are never requested**, and the importer stores only an
allowlisted, size-bounded subset of labels and annotations.

### Not imported yet

Follow-up specs cover SBOM and declared dependency edges, observed topology,
Route TLS certificate tracking, and Operators / ImageStreams / BuildConfigs.

## Set up in OpenShift

1. **Create a ServiceAccount** in a project of your choice:

   ```bash
   oc create serviceaccount componode-importer -n componode
   ```

2. **Grant it read-only access.** The importer only ever issues `get` or
   `list` requests. Apply this ClusterRole and bind it to the ServiceAccount:

   ```yaml
   apiVersion: rbac.authorization.k8s.io/v1
   kind: ClusterRole
   metadata:
     name: componode-importer
   rules:
     - apiGroups: ["config.openshift.io"]
       resources: ["clusterversions", "infrastructures"]
       verbs: ["get", "list"]
     - apiGroups: ["project.openshift.io"]
       resources: ["projects"]
       verbs: ["list"]
     - apiGroups: ["apps"]
       resources: ["deployments", "statefulsets", "daemonsets"]
       verbs: ["list"]
     - apiGroups: ["apps.openshift.io"]
       resources: ["deploymentconfigs"]
       verbs: ["list"]
     - apiGroups: ["batch"]
       resources: ["cronjobs"]
       verbs: ["list"]
     - apiGroups: ["route.openshift.io"]
       resources: ["routes"]
       verbs: ["list"]
     - apiGroups: [""]
       resources: ["persistentvolumeclaims", "namespaces"]
       verbs: ["list"]
   ---
   apiVersion: rbac.authorization.k8s.io/v1
   kind: ClusterRoleBinding
   metadata:
     name: componode-importer
   roleRef:
     apiGroup: rbac.authorization.k8s.io
     kind: ClusterRole
     name: componode-importer
   subjects:
     - kind: ServiceAccount
       name: componode-importer
       namespace: componode
   ```

   There is deliberately **no rule for `secrets` or `configmaps`**.
   `namespaces` is **required**: the OpenShift `projects` API returns only the
   Projects the caller can read, which for a list-only token can be a small
   subset, so the importer lists every namespace and uses the Project object for
   the ones it can read. Bind the role with a `ClusterRoleBinding` (not a
   namespaced `RoleBinding`) whose `subjects[].namespace` matches the
   ServiceAccount's namespace.

3. **Create a token.** Use a bound, time-limited token and rotate it, or a
   long-lived token Secret if your policy requires one:

   ```bash
   oc create token componode-importer -n componode --duration=8760h
   ```

4. **Find the API URL** (`https://api.<cluster-domain>:6443`):

   ```bash
   oc whoami --show-server
   ```

5. **Export the cluster CA if it is private.** If the API server certificate is
   not signed by a publicly trusted CA, save the CA bundle as PEM (for
   example from `oc get configmap kube-root-ca.crt -n openshift-config -o
   jsonpath='{.data.ca\.crt}'`). The importer **always verifies TLS** — there
   is no skip-verify option.

## Credentials

Create a credential (Settings → Credentials) with:

| Key | Required | Contents |
| --- | --- | --- |
| `token` | yes | The ServiceAccount token. |
| `caCert` | no | PEM CA bundle for a private CA. When set it **replaces** the system trust store for this connection, so include the full chain you need. |

The **Test** action sends one authenticated `GET /version`. Credentials are
encrypted at rest and write-only over the API. The token is only ever sent to
the configured `endpoint` host — redirects are never followed.

## Configuration

<!-- GENERATED:contract -->
**Secrets:** `token` (required), `caCert`
**Execution:** hub or Import Agent
**Source identity:** `context.reportSourceIdentity()`

| Field | Type | Required | Default | Description |
|---|---|---|---|---|
| `endpoint` | URL | yes | — | OpenShift API server URL (https only), e.g. https://api.cluster.example.com:6443 |
| `sourceKey` | string | no | — | Optional identity pin used when the cluster ID cannot be read; takes precedence over the endpoint |
| `projectInclude` | string[] | no | `[]` | Project name globs (`*`, `?`) to import; empty imports all Projects |
| `projectExclude` | string[] | no | `[]` | Project name globs to skip; exclusion wins over inclusion |
| `includeSystemProjects` | bool | no | `false` | Also import platform Projects (openshift-*, kube-*, default) |
| `environmentLabel` | string | no | `environment` | Label key read for environment mapping (object labels first, then its Project's labels) |
| `environmentMap` | record | no | `{}` | Map of label value to environment; unmapped values fall back to OTHER |
| `autoGroup` | bool | no | — | Automatically maintain ComponentGroups for this source and each Project (default true) |
<!-- /GENERATED:contract -->

### Scoping Projects

`projectInclude` / `projectExclude` take glob patterns (`*`, `?`); an empty
include list means *all Projects*, and exclusion wins. Platform Projects
(`openshift-*`, `kube-*` and `default`) are skipped unless
`includeSystemProjects` is `true`.

### Environments

Each Instance's environment is read from the `environmentLabel` label (default
`environment`) on the object, falling back to its Project, then mapped through
`environmentMap` (for example `{"prod": "PRODUCTION"}`). An unmapped or missing
value becomes `OTHER`.

## Source identity

The cluster is identified by the **ClusterVersion `spec.clusterID`**, so
re-pointing a configuration at a new API URL for the *same* cluster keeps the
same Source and updates components in place. If that object is not readable the
importer falls back to `sourceKey`, then to the canonical API URL, and records
a `capabilities` marker on the Cluster component. Identity is a private
Componode key — it is never shown as a cluster secret.

## Reconciliation and failure policy

A completed run retires every component the Source no longer reports, so the
importer is strict about incomplete data:

- **403 on any inventory kind** (Projects, workloads, Routes, claims) or a
  truncated list **fails the run**, and nothing is retired. Fix the RBAC rule
  and re-run.
- **404 on an API group** (for example a cluster without the Route API) is
  treated as *authoritatively empty*: that kind's components retire, and a
  `capabilities` marker records it.
- **403/404 on ClusterVersion or Infrastructure** only degrades identity and
  Cluster details — the run still completes.

Requests are bounded: pages of 500, a 30 second timeout, an 8 MiB response cap
and a per-run request budget.

## Groups

With the default `autoGroup: true` the importer maintains one **source group**
per cluster and one **app group per Project**, derived from what the cluster
reports. Set `autoGroup: false` to freeze them.

## Common failures

| Symptom | Cause | Fix |
| --- | --- | --- |
| `TLS verification failed` | Private CA not trusted | Add the CA bundle as `caCert`. |
| `Authentication failed (401)` | Expired or wrong token | Create a new token and update the credential. |
| `forbidden: cannot list <kind> in <project>` | Missing ClusterRole rule | Add the rule from the ClusterRole above. |
| `unexpected redirect` | API URL points at a proxy or console | Use the cluster API URL, not the web console. |
| Platform Projects missing | Filtered by default | Set `includeSystemProjects` to `true`. |
