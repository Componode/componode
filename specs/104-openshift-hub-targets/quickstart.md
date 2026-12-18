# Quickstart: validating Hub-managed OpenShift targets

Prereqs: `pnpm install`; Postgres per `docs/deployment.md`; an ADMIN session.

1. **Unit/integration**: `pnpm --filter @componode/core test`, `pnpm --filter @componode/importer-openshift test`, `pnpm --filter @componode/backend test -- openshift-targets docker-targets importer-config`.
2. **Register**: `POST /api/v1/openshift-targets` with `{targetId:"prod", label:"Prod", profile:{endpoint:"https://api.cluster.example:6443"}}` → 201; list shows `kind: OPENSHIFT`.
3. **Select**: create an OpenShift config with `scope.targetId = "prod"` and a STORED credential holding `token`; run against the stubbed cluster used by the importer tests → same Source/Components as an address-carrying config.
4. **Guards**: both `endpoint` and `targetId` → 400; delete while referenced → 409 `TARGET_IN_USE`; disable during a run → run cancelled `TARGET_DISABLED`.
5. **Docs/gates**: `pnpm --filter @componode/backend docs:api:check docs:importers:check docs:oracle:check docs:sidebar:check`.
6. **E2E**: `cd playwright && pnpm e2e --grep "openshift targets"`.

Contracts: [openshift-targets-api](contracts/openshift-targets-api.md), [importer-config](contracts/importer-config.md). Model: [data-model](data-model.md).
