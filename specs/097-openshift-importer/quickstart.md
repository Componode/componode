# Quickstart: validating the OpenShift importer

## Prerequisites

`pnpm install`; Docker for the Playwright stack. No real cluster is needed for
the automated checks; a real cluster is needed once for the manual RBAC task.

## 1. Unit and package checks

```bash
pnpm --filter @componode/importer-openshift lint typecheck test build
pnpm --filter @componode/core test
pnpm --filter @componode/backend test:unit
```

Expected: `validateDiscoveredAsset` exercised for every kind; status table,
glob filter, identity fallback, redaction and failure-policy tests pass.

## 2. Docs generation

```bash
pnpm --filter @componode/backend docs:importers
pnpm --filter @componode/backend docs:importers:check docs:sidebar:check docs:oracle:check
```

## 3. End-to-end (mock cluster)

```bash
cd playwright && pnpm e2e --grep openshift
```

Scenarios: inventory happy path (groups, environments, instance status, Route URL,
no pod instances, no Secret requests), `no-route-api` (404 → empty + marker),
`forbidden-routes` (403 → run fails, prior inventory intact), untrusted TLS
(fails, no skip option), cluster-ID identity surviving an endpoint change.

## 4. Manual (once)

On a real OpenShift cluster: create the ServiceAccount and ClusterRole from the
guide, run the importer from the Hub, confirm the catalog, then repeat via an
Import Agent. Record the verified RBAC in the guide.
