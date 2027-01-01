# Data Model: Template Database Test Infrastructure

**Feature**: `112-template-database`  
**Date**: 2027-01-01

This feature does not add application entities or persistent product data. Its
entities are disposable test-infrastructure objects. They exist only for one
Vitest invocation unless explicitly described as documentation/evidence.

## Entities

### Shared test container

Represents the single PostgreSQL server lifecycle owned by Vitest global
setup/teardown for one test invocation.

| Field | Meaning | Rules |
| --- | --- | --- |
| image | Container image identity | Exactly `postgres:16.11-alpine` unless the repository-wide test image changes in a separate decision |
| host | Hostname or address exposed by Testcontainers | Serializable and passed to workers |
| port | Host-mapped PostgreSQL port | Serializable and passed to workers |
| username | PostgreSQL user created by the container | Current Testcontainers default (`test`) unless the container API changes |
| password | PostgreSQL password created by the container | Passed only inside the local test process context; never logged |
| lifecycle | `starting → ready → tearing_down → stopped` | Setup failure best-effort stops the container; tests never own stopping it in shared mode |

Invariants:

- Exactly one shared container lifecycle exists per configured Vitest invocation.
- Separate CI shards/processes do not share it.
- Helper cleanup must not stop it.

### Migration scratch database

Represents the dedicated scratch database used once to apply the current
ordered migration set.

| Field | Meaning | Rules |
| --- | --- | --- |
| name | Fixed database name | `componode_migration_scratch` |
| migrationFiles | Ordered migration module names | Same lexicographic `.ts`/`.js` ordering as the existing helper |
| state | `empty → migrated → copied → dropped` | No test receives a connection to it from the standard helper |

Invariants:

- Migration execution happens once per shared container lifecycle.
- The migration connection is destroyed before template creation.
- Fresh invocations always re-read the current migration file set; no stale
  cross-run template is reused.

### Template database

Represents the immutable schema source for standard helper clones.

| Field | Meaning | Rules |
| --- | --- | --- |
| name | Fixed database name | `componode_migrated_template` |
| source | Migration scratch database | Copied once after migrations complete |
| isTemplate | PostgreSQL `datistemplate` flag | `true` |
| allowConnections | PostgreSQL `datallowconn` flag | `false` |
| contents | Fully migrated schema and migration-owned seed/static rows only | No test data may be written to it |

Invariants:

- No standard test connection targets this database.
- Because connections are disabled, PostgreSQL's no-active-source-connections
  rule for copying is structurally preserved.
- Template immutability is enforced by connection denial and by never exposing
  its URI through the helper.

### Test database clone

Represents the isolated database allocated to one `startTestDb()` call.

| Field | Meaning | Rules |
| --- | --- | --- |
| name | Generated database identifier | Lowercase, controlled alphabet, unique within the shared server, well below 63 bytes |
| templateName | Source template | Always `componode_migrated_template` in shared mode |
| connectionUri | URI returned through `container.getConnectionUri()` | Points at this clone, not the template or scratch database |
| state | `creating → active → dropped` or `creation_failed` | Creation failure is explicit; cleanup drops active clones with force |
| owner | PostgreSQL role | Same test user supplied by the container |

Invariants:

- Two simultaneous helper calls never receive the same name.
- Data, schema rewrites, migration rollbacks, and test mutations are confined
  to this clone.
- After successful cleanup, the clone no longer exists.

### Shared template context

Represents the serializable values passed from Vitest global setup to worker
processes.

| Field | Type | Rules |
| --- | --- | --- |
| host | string | Required |
| port | number | Required |
| username | string | Required |
| password | string | Required, process-local only |
| templateDatabase | string | Required |
| image | string | Required for diagnostics/evidence |

Invariants:

- Contains no container object, callback, socket, pool, or other non-serializable value.
- Is absent outside supported Vitest lanes, causing the legacy fallback.
- Is never logged wholesale because it includes the test password.

### TestDb public handle

Represents the existing helper return contract consumed by test files.

| Field | Meaning | Rules |
| --- | --- | --- |
| db | `Kysely<DB>` connected to the clone | Same semantic type as before |
| container | PostgreSQL container handle facade | `getConnectionUri()` returns the clone URI; shared-mode `stop()` is a lifecycle no-op |
| cleanup | Async function | Idempotent for the returned handle; closes known pools/services and drops the clone |

Invariants:

- `startTestDb` remains callable with zero arguments.
- Existing test files require no adoption edits.
- Direct use outside configured Vitest lanes still works through the legacy
  fallback, although without shared-template speedup.

### Timing evidence

Represents durable measurement records in the feature artifacts and PR.

| Field | Meaning | Rules |
| --- | --- | --- |
| mode | `legacy` or `current` | Comparable across before/after |
| sampleCount | Number of repeated samples | At least 3 for representative evidence |
| containerMs | Container startup phase | Required for legacy phase breakdown; may be shared/one-time in current mode |
| migrationMs | Migration phase | Required for legacy phase breakdown; may be shared/one-time in current mode |
| setupMs | Public helper setup total | Required |
| cleanupMs | Public helper cleanup total | Required |
| environment | Local/CI and relevant platform notes | Required to avoid overclaiming |

Invariants:

- Timing is evidence, never a correctness gate.
- Unavailable CI measurements are marked unmeasured rather than inferred.

## State transitions

### Shared-mode standard helper call

```text
provided context available
  → generate unique clone name
  → CREATE DATABASE clone WITH TEMPLATE componode_migrated_template
  → connect Kysely pool to clone
  → active TestDb handle returned
  → cleanup requested
  → helper pool destroyed
  → app pool closed / scheduler stopped
  → clone dropped WITH (FORCE)
```

### Global invocation lifecycle

```text
Vitest global setup
  → container starting
  → scratch database migrated once
  → migration connection closed
  → template created non-connectable
  → serializable context provided
  → workers run test files against clones
  → Vitest global teardown
  → shared container stopped
```

### Fallback lifecycle

```text
no provided context
  → start a new container for this call
  → migrate its default database
  → return active handle
  → cleanup closes connections/services and stops that container
```

## Validation rules

1. A clone name must be unique even for concurrent calls in one worker.
2. Template creation must happen before any provided context is visible.
3. A clone whose creation fails must not return a partially usable handle.
4. Cleanup must not fail closed merely because a clone has an unexpected open
   connection; force-drop is permitted inside the disposable server.
5. Migration-controlled tests that bypass the helper remain free to create a
   separate empty/partially migrated container.
6. No entity in this model changes application schema, migrations, runtime
   configuration, or persistent product data.
