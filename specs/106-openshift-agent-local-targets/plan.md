# Implementation Plan: OpenShift Agent-Local Target Registry

**Branch**: `106-openshift-agent-local-targets` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/106-openshift-agent-local-targets/spec.md`

## Summary

Let an Agent-run OpenShift configuration carry `scope.targetId`, resolved on the
Agent from `${SECRETS_DIR}/openshift-targets.json` (the ADR-116 A5 registry
convention already used by Docker). The Hub validates only the ID's shape and
never sees the address. Mechanically this is four small changes on top of the
spec 104/105 plumbing, with **no protocol version bump** (lockstep handshake
already forces matching importer versions; the OpenShift manifest goes 1.7.0 →
1.8.0 so old Agents are refused at handshake):

1. **Core** — `agentTargetRefKey(manifest, scope)` becomes scope-aware: an
   *optional* reference is resolved on the Agent iff the scope carries it. The
   shared registry envelope makes `transport` optional so an OpenShift
   registry profile is the same strict `{ endpoint }` as a Hub target profile.
2. **Agent** — executor job preflight and credential-test preflight use the
   scope-aware helper (existing fail-closed `TARGET_RESOLUTION_FAILED` paths).
3. **Backend** — remove the "no `targetId` on Agent-bound OpenShift config"
   rule; the Hub dispatch gate (`jobGate`) uses the scope-aware helper; the
   spec 105 policy drops its Agent exemption and its non-compliant count
   covers both executors.
4. **Frontend + docs** — importer form shows a free-text target ID when an
   Agent is selected; policy flags/count cover Agent configs; guides, OpenAPI
   descriptions, ADR amendments, roadmap.

## Technical Context

**Language/Version**: TypeScript (Node 22), React 19/Vite

**Primary Dependencies**: Zod, Kysely, Fastify, TanStack Query (all existing; no new dependencies)

**Storage**: No schema change, no migration. Policy count is derived from `importer_configs.scope`.

**Testing**: Vitest (core, agent, importer-openshift, backend unit/integration, frontend unit), Playwright (`playwright/tests`)

**Target Platform**: Docker Compose Hub + Import Agent container

**Project Type**: pnpm monorepo web service + agent

**Performance Goals**: N/A (registry file read once per job, same as Docker)

**Constraints**: Hub never stores/logs Agent-resolved addresses; fail closed with non-secret messages; GET routes side-effect free; no new permission

**Scale/Scope**: ~6 source files changed, 1 manifest bump, docs + 2 ADR amendments

## Constitution Check

| Principle | Result |
| --- | --- |
| I Single-org | No tenant concepts. Pass. |
| II Importer-first | Importer still pull-only, reads only via `context.resolveTarget`; depends only on core. Pass. |
| III–V Taxonomy / env-as-instance / identity | Untouched. Source identity stays cluster ID (ADR-138 A9 item 4). Pass. |
| VI Test-first | Tasks put failing tests before each change; Playwright tracked. Pass. |
| VII Docs/ADR fidelity | Registry envelope contract (`transport` optional) extends an ADR-116 A5 closed surface → ADR-116 Amendment 10 + ADR-138 Amendment 11 with back-pointers. Pass. |
| Security (ADR-084–102) | No `sql.raw`; error messages non-secret; Agent registry is allowlist. Pass. |

Post-design re-check: pass; no complexity violations.

## Project Structure

### Documentation (this feature)

```text
specs/106-openshift-agent-local-targets/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── agent-registry-file.md
│   └── importer-config-and-policy.md
├── checklists/requirements.md
└── tasks.md   (/speckit-tasks)
```

### Source Code (touched)

```text
packages/core/src/importer-target-ref.ts        # scope-aware agentTargetRefKey
packages/core/src/utils/target-registry.ts      # transport optional in envelope
packages/core/test/                             # helper + envelope tests
packages/importer-openshift/src/{manifest,config}.ts   # 1.8.0, targetId describe text
packages/importer-openshift/test/               # agent-profile + manifest tests
packages/agent/src/{executor,client}.ts         # scope-aware preflight
packages/agent/test/                            # openshift registry resolve/fail-closed
packages/backend/src/services/importer-config-service.ts   # drop assertNoHubTargetOnAgent
packages/backend/src/services/openshift-policy-service.ts  # drop Agent exemption, count both
packages/backend/src/services/remote-run-service.ts        # scope-aware jobGate key
packages/backend/test/                          # config, policy, dispatch tests
packages/frontend/src/ux/components/importers/importer-form.tsx
packages/frontend/src/ux/lib/importer-policy.ts (+ list/detail flag surfaces)
playwright/tests/importers/                     # agent target + policy flows
docs/importers/openshift.md, docs/deployment.md, docs/openapi.yaml (+ api.md regen),
docs/roadmap.md, researches/adrs/ADR-116, ADR-138, architecture-decisions.md
```

**Structure Decision**: existing monorepo packages; no new package or file kind.

## Complexity Tracking

None.
