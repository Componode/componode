# Contract: OpenShift importer assets

## Manifest

```ts
{
  name: "openshift", label: "OpenShift",
  description: "Import OpenShift clusters, Projects, workloads, Routes and volume claims.",
  version: "1.0.0", implPath: "@componode/importer-openshift/importer",
  reportsSourceIdentity: true, autoGroups: "source", autoAppGroups: true,
  configSchema, secrets: [
    { key: "token", label: "ServiceAccount token", required: true },
    { key: "caCert", label: "CA certificate (private CA, PEM)", required: false },
  ],
}
```

No `targetRefKey`, `targetProfileSchema`, `declaredEdgesConfigKey` or `requiresAgent`.

## Run order

1. `reportPhase("Initializing")`; parse config; require `secrets.token`.
2. `reportPhase("Resolving cluster")` → read `ClusterVersion`; compute identity; `await context.reportSourceIdentity({ externalIdentity, label })` **before the first yield**.
3. `reportPhase("Listing projects")` → list, filter.
4. Per Project (`reportPhase("Processing {project}")`): Project, workloads, Routes, PVCs; then yield the **Cluster last** so its `capabilities` markers reflect everything the run observed.
5. `reportPhase("Completed")`.

Every asset passes `validateDiscoveredAsset` before yield.

## Identity

`identity = clusterID ?? sourceKey ?? canonical(endpoint)`;
`externalId = qualifyExternalId(canonicalizeSourceIdentity(identity), local)`.

## Errors (thrown, non-secret)

| Condition | Message shape | Effect |
| --- | --- | --- |
| Missing token | `openshift importer requires a token credential` | run fails |
| TLS verification failure | `TLS verification failed for {host}` | run fails |
| 401 | `authentication failed (401)` | run fails |
| 403 on inventory kind | `forbidden: cannot list {kind} in {project\|cluster}` | run fails |
| 404 on API group | — | kind empty, `capabilities.{kind}=UNAVAILABLE` |
| Incomplete list | `incomplete list for {kind}` | run fails |
| Request budget exceeded | `request budget exceeded` | run fails |

Messages never contain the token, response bodies, or full URLs with credentials.

## `testSecrets`

`GET /version` with the token and optional CA; returns `{ ok }` or a non-secret `error`.
