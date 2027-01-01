# Contract: Backend Test Database Helper and Vitest Lifecycle

**Feature**: `112-template-database`  
**Date**: 2027-01-01

This is an internal test-infrastructure contract. It is not a public API and
does not change `docs/openapi.yaml`.

## Public helper contract consumed by tests

```ts
export interface TestDb {
  db: Kysely<DB>;
  container: StartedPostgreSqlContainer;
  cleanup: () => Promise<void>;
}

export function startTestDb(): Promise<TestDb>;
```

### Required compatibility

1. `startTestDb` remains callable with zero arguments.
2. The returned object continues to expose `db`, `container`, and `cleanup`.
3. `container.getConnectionUri()` returns the connection URI tests should put
   in `DATABASE_URL`.
4. In shared-template mode that URI points at the helper call's unique clone.
5. Existing test files require no adoption edits.
6. The legacy behavior remains available when the helper is used outside a
   Vitest invocation that provides the template context.

## Shared-template behavior contract

### Setup visibility

When running through the checked-in backend Vitest configs, Vitest global
setup makes these facts available to workers through the supported
provide/inject mechanism:

- host
- port
- username
- password
- template database name
- image identity

The context is internal. Tests must not need to read it directly, and helpers
must not log it because it contains the disposable test password.

### Allocation

For each call in shared mode, the helper MUST:

1. generate a unique controlled database identifier;
2. create that database with the migrated template as its source;
3. connect the returned `db` pool to that database;
4. return a handle whose `container.getConnectionUri()` matches that database.

The helper MUST NOT return a connection to the migration scratch database or
template database.

### Container handle facade

Because the actual Testcontainers object lives in the Vitest main process, in
shared mode `container` is a lightweight facade over the shared server and
clone database. The required runtime surface is:

- `getConnectionUri(): string` — clone URI;
- `getDatabase(): string` — clone name;
- `getHost(): string` — shared server host;
- `getPort(): number` — shared server mapped port;
- `getUsername(): string` — test username;
- `getPassword(): string` — test password;
- `stop(): Promise<void>` — no-op in shared mode.

Rationale: every current repository test uses only `getConnectionUri()`. The
shared container's lifecycle belongs exclusively to Vitest global teardown, so
allowing an individual test to stop it would break unrelated tests.

### Cleanup

`cleanup()` MUST be idempotent for one returned handle and MUST:

1. destroy the returned clone's Kysely pool;
2. close the application-level connection pool when it was opened;
3. stop the scheduler when it was started;
4. drop the helper call's clone with `WITH (FORCE)` in shared mode;
5. leave the shared container running for other tests.

Cleanup MUST NOT stop the shared container in shared mode.

In legacy fallback mode, cleanup preserves the old behavior: close the known
connections/services and stop that call's private container.

## Template lifecycle contract

1. One container starts per configured Vitest invocation.
2. The current migration set runs once against the dedicated
   `componode_migration_scratch` database.
3. The migration connection closes before template creation.
4. `componode_migrated_template` is created with connections disabled and the
   template flag enabled.
5. The template is never mutated by tests.
6. Every new Vitest invocation rebuilds the template from the current migration
   files; no cross-run stale template is reused.
7. Global teardown stops the container after all workers finish.

## Failure contract

1. Container, migration, template, or clone creation failure is an explicit
   test-infrastructure failure.
2. Setup failure performs best-effort cleanup of partially created resources
   before rethrowing.
3. No failure is hidden by adding retries or skipping tests.
4. Clone cleanup uses force so a missed disposable-test connection does not
   turn cleanup into a false product failure.

## Migration-test compatibility contract

1. Fully migrated schema tests can continue to use the standard helper without
   changes.
2. Tests that rewind or reapply migration state mutate only their clone.
3. Tests that require an empty or partially migrated historical schema may
   continue to construct their own container outside the helper.
4. No migration assertion is removed or weakened to accommodate cloning.

## Non-goals

- No change to application runtime configuration or `DATABASE_URL` behavior.
- No change to application migrations or schema.
- No cross-process reusable container cache.
- No change-based test skipping.
- No reduction of the backend integration inventory or shard-count boundary.
