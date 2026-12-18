# Quickstart: validating storage and placement topology

## Prerequisites

- `pnpm install`; Docker available for the Playwright stack.
- Data shapes: [data-model.md](data-model.md).

## Unit and integration

```bash
cd packages/importer-openshift
pnpm test -- storage-topology observed-topology rbac-coverage importer
pnpm lint && pnpm typecheck && pnpm build
```

Expected: mounts with destinations, one `RUNS_ON` per workload, non-claim volumes ignored, unresolved claim omits only that workload, degraded read omits the Project's workloads, option-off output has no `observedTopology`, RBAC coverage unchanged.

## End to end

```bash
cd playwright
pnpm e2e --grep openshift
```

Expected: after a run with `importObservedTopology` on, a workload's Topology tab lists its Cluster placement and claim mounts with paths; the claim's and Cluster's reverse views list the workload.

## Documentation gates

```bash
pnpm --filter @componode/backend docs:importers:check
pnpm --filter @componode/backend docs:oracle:check
pnpm --filter @componode/backend docs:sidebar:check
```
