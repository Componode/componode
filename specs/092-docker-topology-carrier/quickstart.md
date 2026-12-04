# Quickstart Validation: Docker Topology Carrier

## Prerequisites

- Repository dependencies installed with `pnpm install`.
- Docker available for Testcontainers-backed backend integration tests.
- No live Docker Engine fixture is required for unit validation; dockerode is mocked.

## Focused validation commands

```bash
pnpm --filter @componode/importer-docker test
pnpm --filter @componode/importer-docker typecheck
pnpm --filter @componode/backend test -- docker-import.test.ts remote-run.test.ts
pnpm --filter @componode/frontend test -- importer-form-scope.test.tsx
pnpm --filter @componode/backend docs:importers:check
```

## Playwright validation

```bash
cd playwright
pnpm e2e -- --grep "docker observed topology"
```

## Scenarios that must prove true

1. **Default off** — a Docker run without `importObservedTopology` emits no
   `observedTopology` field and preserves existing inventory behavior/call order.
2. **Container carrier on** — an enabled fixture with a container on the engine,
   attached to one network, and mounting one volume yields `RUNS_ON`,
   `ATTACHED_TO`, and destination-qualified `MOUNTS`; every asset passes
   `validateDiscoveredAsset`.
3. **Exactness** — ambiguous same-name networks, missing network targets,
   container-namespace networking, and the special `none` network do not produce
   partial or invented attachment topology.
4. **Volume boundary** — named/provider-generated Docker volume mounts emit;
   bind and tmpfs mounts do not; raw host paths never appear in emitted JSON.
5. **Swarm limit** — service-spec networks emit as `ATTACHED_TO` only when
   exactly resolvable; no service `RUNS_ON`, node/task placement, or service
   `MOUNTS` appears.
6. **Hub ingestion** — a completed Docker-shaped Hub run persists claims visible
   through the spec-091 observed-topology read.
7. **Remote ingestion** — the same declaration shape completes through the
   remote-agent path with equivalent claims.
8. **Rollout** — disabling the config hides but preserves existing rows through
   core visibility semantics and stops further writes.
9. **UX/docs** — the ordinary importer form exposes the boolean off by default,
   and the Docker guide accurately documents facts, exclusions, and rollback.
