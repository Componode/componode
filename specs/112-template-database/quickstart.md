# Quickstart: Validate Template Database Test Infrastructure

**Feature**: `112-template-database`  
**Date**: 2027-01-01

This runbook validates the feature end-to-end after implementation. It assumes
the repository is checked out on `112-template-database` and dependencies are
installed.

## Prerequisites

- Node.js 24+
- pnpm 9+
- Docker running locally
- `postgres:16.11-alpine` pullable or already present
- Backend dependencies installed with `pnpm install`

## 1. Inspect the stable helper contract

Confirm that the helper remains zero-argument and returns the same semantic
shape described in [contracts/test-db-helper.md](contracts/test-db-helper.md):

```bash
rg -n "export interface TestDb|export async function startTestDb" packages/backend/test/helpers/testcontainers.ts
```

Expected:

- `startTestDb()` has no required parameters;
- `TestDb` still exposes `db`, `container`, and `cleanup`.

## 2. Run focused helper coverage

```bash
pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts test/integration/testcontainers-template.test.ts
```

Expected outcomes:

- two helper calls use the same shared server endpoint but distinct databases;
- concurrent helper calls do not collide;
- writes and migration rollbacks are isolated to their clones;
- the template exists but is non-connectable and is never returned to a test;
- cleanup drops clones while leaving the shared server usable.

## 3. Run migration-focused regression suites

```bash
pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts \
  test/integration/migrations.test.ts \
  test/integration/metadata-migration.test.ts \
  test/integration/bom-suggestions-migration.test.ts \
  test/integration/edge-provenance-migration.test.ts \
  test/integration/observed-topology-migration.test.ts \
  test/integration/hub-targets-kind-migration.test.ts \
  test/integration/hub-targets-rename-migration.test.ts \
  test/integration/openshift-provider-migration.test.ts \
  test/integration/component-group-membership.test.ts \
  test/integration/purl-identity.test.ts
```

Expected outcomes:

- final-schema migration assertions pass against template clones;
- rollback/re-application assertions still pass;
- the migration 030 and migration 034 historical-backfill suites still
  construct their own pre-migration database paths and pass.

## 4. Measure the current helper path

```bash
pnpm --filter @componode/backend exec tsx scripts/profile-test-db.ts --mode current --samples 3
```

The repeatable pre-change baseline mode remains available for comparison when
needed:

```bash
pnpm --filter @componode/backend exec tsx scripts/profile-test-db.ts --mode legacy --samples 3
```

Expected output is JSON or JSON-lines evidence with at least:

- mode/sample identifiers;
- public helper setup time;
- public helper cleanup time;
- where applicable, shared one-time container/template initialization reported
  separately from repeated clone setup.

Compare the result with the baseline in
[research.md](research.md#empirical-baseline-collected-before-implementation)
and record the final observations in `specs/112-template-database/evidence.md`.

## 5. Run representative integration files

```bash
pnpm --filter @componode/backend exec vitest run --config vitest.integration.config.ts \
  test/integration/auth.test.ts \
  test/integration/components.test.ts \
  test/integration/import-reconciliation.test.ts
```

Expected outcomes:

- existing tests run without adoption edits;
- `DATABASE_URL` consumers still receive a working clone URI through
  `testDb.container.getConnectionUri()`;
- no test depends on mutating the template or stopping the shared container.

## 6. Run the full backend integration lane

```bash
pnpm --filter @componode/backend test:integration
```

Expected outcomes:

- the complete integration inventory runs with no change-based skipping;
- no migration assertion is deleted or bypassed;
- the process exits without hanging on open database pools or containers.

## 7. Run repository validation checks relevant to the change

```bash
pnpm --filter @componode/backend lint
pnpm --filter @componode/backend typecheck
pnpm --filter @componode/backend test
pnpm --filter @componode/backend build
node scripts/ci/validate-ci-speed-config.mjs
pnpm --filter @componode/backend docs:api:check
pnpm --filter @componode/backend docs:importers:check
pnpm --filter @componode/backend docs:schema:check
pnpm --filter @componode/backend docs:sidebar:check
pnpm --filter @componode/backend docs:oracle:check
```

Expected outcomes:

- package verification passes;
- the CI speed validator still proves exact backend test inventory coverage
  and the 6–8 shard boundary;
- generated documentation checks remain clean.

## Evidence requirements for the PR

The PR evidence must include:

1. the pre-change baseline already recorded in `research.md`;
2. after-change repeated helper measurements using the same categories where
   observable;
3. whether template creation/copying remained free of open-connection errors;
4. whether CI timing was actually observed or remains unmeasured;
5. confirmation that shard count, required checks, retries, and test inventory
   did not change.
