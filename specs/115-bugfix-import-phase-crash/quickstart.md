# Quickstart Validation: Import-Run Phase Telemetry Terminal Race

## Prerequisites

- Docker available for Testcontainers.
- Workspace dependencies installed with `pnpm install` at the repository root.

## Focused regression validation

Run from the repository root:

```bash
pnpm --filter @componode/backend test:integration -- test/integration/import-run-phase-race.test.ts
```

Expected outcome:

1. The forced-race tests reach terminal `FAILED` and `COMPLETED` states.
2. No `unhandledRejection` is captured.
3. The terminal rows keep their terminal phases: `currentPhase = "Failed"`
   with the original error type/message on the failure path, and
   `currentPhase = "Completed"` with null error fields on the completion path.
4. The active-phase test observes the test phase while the run is `RUNNING`.

## Package verification

```bash
cd packages/backend
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Documentation checks

```bash
pnpm --filter @componode/backend docs:api:check
pnpm --filter @componode/backend docs:importers:check
pnpm --filter @componode/backend docs:schema:check
pnpm --filter @componode/backend docs:sidebar:check
pnpm --filter @componode/backend docs:oracle:check
```

## Workload-level validation

No browser or API surface changes. The applicable end-to-end validation is
existing importer/catalog coverage. When Docker resources permit, run a
targeted existing importer smoke lane, for example:

```bash
cd playwright
pnpm e2e -- --grep "importers"
```

The expected result is that the linked failure mode — backend disappearance
followed by repeated Caddy `lookup app` 502 errors — does not occur.
