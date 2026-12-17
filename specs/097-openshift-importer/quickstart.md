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

### Results

- **Automated**: unit/package, backend integration and the 18 Playwright tests
  (`pnpm e2e --grep openshift`) pass against the HTTPS mock cluster.
- **Real cluster — not yet verified.** No OpenShift cluster was available while
  implementing. The ClusterRole in `docs/importers/openshift.md` is derived
  from the exact requests the importer issues (`list` per kind, `get` on
  `clusterversions/version` and `infrastructures/cluster`) and is enforced only
  by the mock's request log, which proves no `secrets`/`configmaps`/`pods`
  request is made — not that the role is sufficient on a live API server.
  Before the first release, run the importer once from the Hub and once from an
  Import Agent against a real cluster, confirm both complete, and correct the
  documented ClusterRole if any request is denied.
