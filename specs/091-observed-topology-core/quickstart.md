# Quickstart Validation: Observed Topology Core

## Prerequisites

- pnpm dependencies installed.
- Docker available for backend testcontainers.
- Repo branch `091-observed-topology-core`.

## Fast validation

```bash
pnpm --filter @componode/core test
pnpm --filter @componode/backend test:unit -- --run
pnpm --filter @componode/backend test:integration -- --run observed-topology
pnpm --filter @componode/backend typecheck
pnpm --filter @componode/backend build
```

## Documentation validation

```bash
pnpm --filter @componode/backend docs:api:check
pnpm --filter @componode/backend docs:importers:check
pnpm --filter @componode/backend docs:schema:check
pnpm --filter @componode/backend docs:sidebar:check
pnpm --filter @componode/backend docs:oracle:check
```

## Playwright workload validation

```bash
cd playwright
pnpm e2e -- --grep "observed topology"
```

## End-to-end scenarios covered by automated tests

1. Valid topology fixture writes one placement, one attachment, and one mount claim with provenance.
2. Re-reporting unchanged claims refreshes latest observation while retaining creation time.
3. Authoritative empty topology replaces prior claims with zero rows.
4. Absent topology fields preserve prior claims.
5. Failed/cancelled runs neither write nor retire claims.
6. Disappearing subjects lose claims even when `importObservedTopology` is disabled.
7. Disabled/unbound/retired-source claims are hidden; re-enablement reveals preserved rows.
8. Forward and reverse reads preserve instance attribution and paginate high fan-out with totals.
9. `GONE` subjects are default-excluded and explicit inclusion is labeled.
10. Existing relationships, Product health, and non-adopting importer behavior remain unchanged.
