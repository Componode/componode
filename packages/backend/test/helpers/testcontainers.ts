import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client, Pool } from "pg";
import { Kysely, PostgresDialect, sql } from "kysely";
import { inject } from "vitest";
import type { DB } from "../../src/db/types.js";
import { runAllMigrations } from "./migrations.js";
import {
  MAINTENANCE_DATABASE_NAME,
  TEMPLATE_DATABASE_NAME,
  TEST_DB_CONTEXT_KEYS,
  TEST_DB_IMAGE,
  getProcessSharedTestDbContext,
  newCloneDatabaseName,
  postgresConnectionUri,
  quoteIdentifier,
  type SharedTestDbContext,
} from "./testcontainers-template-context.js";

// Postgres containers terminate active connections during teardown, which can
// emit a 57P01 FATAL error on the pg client stream after the pool has ended.
// This is harmless test-cleanup noise; log and ignore it, but rethrow any
// other uncaught exception so real failures are not masked.
process.on("uncaughtException", (err) => {
  if (typeof err === "object" && err !== null && (err as { code?: string }).code === "57P01") {
    return;
  }
  console.error("Uncaught exception in test process:", err);
  process.exit(1);
});

export interface TestDb {
  db: Kysely<DB>;
  container: StartedPostgreSqlContainer;
  cleanup: () => Promise<void>;
}

function readSharedContext(): SharedTestDbContext | null {
  let injected: Array<string | number | undefined>;
  try {
    injected = [
      inject(TEST_DB_CONTEXT_KEYS.host) as string | undefined,
      inject(TEST_DB_CONTEXT_KEYS.port) as number | undefined,
      inject(TEST_DB_CONTEXT_KEYS.username) as string | undefined,
      inject(TEST_DB_CONTEXT_KEYS.password) as string | undefined,
      inject(TEST_DB_CONTEXT_KEYS.templateDatabase) as string | undefined,
      inject(TEST_DB_CONTEXT_KEYS.image) as string | undefined,
    ];
  } catch {
    return getProcessSharedTestDbContext();
  }

  const [host, port, username, password, templateDatabase, image] = injected;
  if (injected.every((value) => value === undefined)) {
    return getProcessSharedTestDbContext();
  }
  if (
    typeof host !== "string" ||
    typeof port !== "number" ||
    typeof username !== "string" ||
    typeof password !== "string" ||
    typeof templateDatabase !== "string" ||
    typeof image !== "string"
  ) {
    throw new Error("Incomplete shared test database context provided by Vitest global setup");
  }
  if (templateDatabase !== TEMPLATE_DATABASE_NAME || image !== TEST_DB_IMAGE) {
    throw new Error("Shared test database context does not match the expected template image/database identity");
  }

  return { host, port, username, password, templateDatabase, image };
}

async function closeApplicationResources(): Promise<void> {
  // Close the app-level connection pool (imported lazily so this helper can be
  // used by tests that never build a Fastify app) before database teardown;
  // otherwise the pool's open sockets keep the worker process alive or emit
  // late errors when Postgres terminates them.
  try {
    const { closeDb } = await import("../../src/db/connection.js");
    await closeDb();
  } catch {
    // connection.js was not loaded or DATABASE_URL was not set.
  }

  try {
    const { stopScheduler } = await import("../../src/services/scheduler-service.js");
    stopScheduler();
  } catch {
    // scheduler-service.js was not loaded or DATABASE_URL was not set.
  }
}

async function withMaintenanceClient(
  context: SharedTestDbContext,
  operation: (client: Client) => Promise<void>,
): Promise<void> {
  const admin = new Client({
    connectionString: postgresConnectionUri(context, MAINTENANCE_DATABASE_NAME),
  });
  await admin.connect();
  try {
    await operation(admin);
  } finally {
    await admin.end().catch(() => {});
  }
}

async function dropCloneDatabase(context: SharedTestDbContext, database: string): Promise<void> {
  await withMaintenanceClient(context, async (admin) => {
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(database)} WITH (FORCE)`);
  });
}

async function createCloneDatabase(context: SharedTestDbContext, database: string): Promise<void> {
  await withMaintenanceClient(context, async (admin) => {
    await admin.query(
      `CREATE DATABASE ${quoteIdentifier(database)} WITH TEMPLATE ${quoteIdentifier(context.templateDatabase)} OWNER ${quoteIdentifier(context.username)}`,
    );
  });
}

function createIdempotentCleanup(performCleanup: () => Promise<void>): () => Promise<void> {
  let cleanupPromise: Promise<void> | null = null;
  return async () => {
    if (!cleanupPromise) {
      cleanupPromise = performCleanup().catch((error: unknown) => {
        cleanupPromise = null;
        throw error;
      });
    }
    await cleanupPromise;
  };
}

async function startSharedTestDb(context: SharedTestDbContext): Promise<TestDb> {
  const database = newCloneDatabaseName();
  const connectionUri = postgresConnectionUri(context, database);
  await createCloneDatabase(context, database);

  const pool = new Pool({ connectionString: connectionUri });

  // Swallow late Postgres errors during clone teardown to avoid unhandled
  // exception warnings in Vitest output.
  pool.on("error", () => {});

  const db = new Kysely<DB>({
    dialect: new PostgresDialect({ pool }),
  });

  try {
    await sql`SELECT 1`.execute(db);
  } catch (error) {
    await db.destroy().catch(() => {});
    await dropCloneDatabase(context, database).catch(() => {});
    throw error;
  }

  const performCleanup = async () => {
    let firstError: unknown;
    const attempt = async (operation: () => Promise<void>) => {
      try {
        await operation();
      } catch (error) {
        firstError ??= error;
      }
    };

    await attempt(() => drainImportRunWorkers());

    await attempt(() => db.destroy());

    // Close app-level connections before dropping the clone. The application
    // pool is separate from the helper pool and would otherwise hold sockets
    // open or emit late errors when PostgreSQL terminates them.
    await closeApplicationResources();

    await attempt(() => dropCloneDatabase(context, database));

    if (firstError !== undefined) {
      throw firstError;
    }
  };

  const cleanup = createIdempotentCleanup(performCleanup);

  const containerFacade = {
    getConnectionUri: () => connectionUri,
    getDatabase: () => database,
    getHost: () => context.host,
    getPort: () => context.port,
    getUsername: () => context.username,
    getPassword: () => context.password,
    stop: async () => {},
  } as unknown as StartedPostgreSqlContainer;

  return { db, container: containerFacade, cleanup };
}

// Spec 114 / issue #410: import workers keep writing post-completion
// artifacts after the terminal status write. Cleanup must quiesce the queue
// before destroying connection pools or dropping the clone — otherwise the
// surviving workers hit destroyed drivers and dead databases, which is the
// teardown half of the flake this spec eliminates. The import is dynamic and
// env-guarded: suites that never boot the app have no workers to drain, and
// loading the service without DATABASE_URL would throw at module scope.
async function drainImportRunWorkers(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  const { drainImportRunQueue } = await import("../../src/services/import-run-service.js");
  await drainImportRunQueue();
}

async function startLegacyTestDb(): Promise<TestDb> {
  const container = await new PostgreSqlContainer(TEST_DB_IMAGE).start();

  const pool = new Pool({
    connectionString: container.getConnectionUri(),
  });

  // Swallow late Postgres errors during container teardown to avoid unhandled
  // exception warnings in Vitest output.
  pool.on("error", () => {});

  const db = new Kysely<DB>({
    dialect: new PostgresDialect({ pool }),
  });

  // Run migrations
  await runAllMigrations(db as unknown as Kysely<unknown>);

  const performCleanup = async () => {
    await drainImportRunWorkers();
    await db.destroy();
    await closeApplicationResources();
    await container.stop();
  };

  const cleanup = createIdempotentCleanup(performCleanup);

  return { db, container, cleanup };
}

export async function startTestDb(): Promise<TestDb> {
  const sharedContext = readSharedContext();
  if (sharedContext) {
    return startSharedTestDb(sharedContext);
  }
  return startLegacyTestDb();
}
