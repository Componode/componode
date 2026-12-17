# Quickstart: validating OpenShift observed topology

Validation guide only — task-level detail lives in `tasks.md`; contracts in [contracts/importer-config.md](./contracts/importer-config.md), shapes in [data-model.md](./data-model.md).

## Prerequisites

- `pnpm install` done; Docker available for the Playwright stack.
- Work from `packages/importer-openshift` for unit tests and `playwright/` for e2e.

## 1. Unit and contract tests

```bash
pnpm --filter @componode/importer-openshift lint
pnpm --filter @componode/importer-openshift typecheck
pnpm --filter @componode/importer-openshift test
```

Expect: config accepts/rejects `importObservedTopology`; the resolver covers primary/alternate backends, zero weight, selector-less and `ExternalName` Services, terminated pods, unowned pods, multi-workload Services, multi-Route workloads; every emitted asset passes `validateDiscoveredAsset`; Service/pod failures omit the field and add markers; the ClusterRole coverage test passes with the option on; redaction tests pass.

## 2. Backend ingestion (Hub and remote-agent paths)

```bash
pnpm --filter @componode/backend test:integration -- observed-topology
```

Expect: an OpenShift-shaped declaration (workload instance → Route component) is written, refreshed, replaced, and cleared on both completion paths.

## 3. End-to-end

```bash
cd playwright
pnpm e2e --grep "openshift observed topology"
```

Scenario outline against the mock cluster (`topology` scenario):
1. Create an OpenShift importer config with `importObservedTopology` off; run; the workload's Topology tab is empty.
2. Enable the option; run again.
3. Workload Component → **Topology** → forward instance topology lists the Route with provenance.
4. Route Component → **Topology** → observed workloads lists the workload(s).
5. A Product depending on the workload → **Components** → Supporting infrastructure shows the Route as a distinct target.
6. Switch the mock to `services-forbidden`; run again; the run succeeds, prior rows remain, the Cluster shows the `observedTopology` marker.

## 4. Documentation gates

```bash
pnpm --filter @componode/backend docs:importers:check
pnpm --filter @componode/backend docs:oracle:check
pnpm --filter @componode/backend docs:sidebar:check
```

## Expected outcomes

- Option off: no `services` request, no topology, inventory unchanged.
- Option on: ATTACHED_TO facts only through Route → Service → live pod → workload; scaled-to-zero workloads report none.
- No Secrets/ConfigMaps requests; no changes to `docs/openapi.yaml`.
