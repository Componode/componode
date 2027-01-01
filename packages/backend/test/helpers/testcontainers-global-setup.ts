import { performance } from "perf_hooks";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Client, Pool } from "pg";
import { Kysely, PostgresDialect } from "kysely";
import type { TestProject } from "vitest/node";
import type { DB } from "../../src/db/types.js";
import { runAllMigrations } from "./migrations.js";
import {
  MAINTENANCE_DATABASE_NAME,
  TEMPLATE_DATABASE_NAME,
  TEST_DB_CONTEXT_KEYS,
  TEST_DB_IMAGE,
  postgresConnectionUri,
  quoteIdentifier,
  type SharedTestDbContext,
} from "./testcontainers-template-context.js";

const SCRATCH_DATABASE_NAME = "componode_migration_scratch";

export interface SharedTemplateRuntime {
  container: StartedPostgreSqlContainer;
  context: SharedTestDbContext;
  timings: {
    containerMs: number;
    migrationMs: number;
    templateMs: number;
    totalMs: number;
    migrationCount: number;
  };
}

function maintenanceUri(container: StartedPostgreSqlContainer): string {
  return postgresConnectionUri(
    {
      host: container.getHost(),
      port: container.getPort(),
      username: container.getUsername(),
      password: container.getPassword(),
      templateDatabase: TEMPLATE_DATABASE_NAME,
      image: TEST_DB_IMAGE,
    },
    MAINTENANCE_DATABASE_NAME,
  );
}

export async function startSharedTemplateServer(): Promise<SharedTemplateRuntime> {
  const totalStart = performance.now();
  const containerStart = performance.now();
  const container = await new PostgreSqlContainer(TEST_DB_IMAGE).start();
  const containerMs = performance.now() - containerStart;

  let admin: Client | null = null;
  let scratchDb: Kysely<DB> | null = null;
  let migrationMs = 0;
  let templateMs = 0;
  let migrationCount = 0;

  try {
    admin = new Client({ connectionString: maintenanceUri(container) });
    await admin.connect();

    await admin.query(`CREATE DATABASE ${quoteIdentifier(SCRATCH_DATABASE_NAME)}`);

    const scratchUri = postgresConnectionUri(
      {
        host: container.getHost(),
        port: container.getPort(),
        username: container.getUsername(),
        password: container.getPassword(),
        templateDatabase: TEMPLATE_DATABASE_NAME,
        image: TEST_DB_IMAGE,
      },
      SCRATCH_DATABASE_NAME,
    );
    const scratchPool = new Pool({ connectionString: scratchUri });
    scratchPool.on("error", () => {});
    scratchDb = new Kysely<DB>({ dialect: new PostgresDialect({ pool: scratchPool }) });

    const migrationStart = performance.now();
    migrationCount = await runAllMigrations(scratchDb as unknown as Kysely<unknown>);
    migrationMs = performance.now() - migrationStart;

    await scratchDb.destroy();
    scratchDb = null;

    const templateStart = performance.now();
    await admin.query(
      `CREATE DATABASE ${quoteIdentifier(TEMPLATE_DATABASE_NAME)} WITH TEMPLATE ${quoteIdentifier(SCRATCH_DATABASE_NAME)} OWNER ${quoteIdentifier(container.getUsername())}`,
    );
    await admin.query(`ALTER DATABASE ${quoteIdentifier(TEMPLATE_DATABASE_NAME)} WITH ALLOW_CONNECTIONS false`);
    await admin.query(`ALTER DATABASE ${quoteIdentifier(TEMPLATE_DATABASE_NAME)} WITH IS_TEMPLATE true`);
    await admin.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(SCRATCH_DATABASE_NAME)} WITH (FORCE)`);
    templateMs = performance.now() - templateStart;

    await admin.end();
    admin = null;

    const context: SharedTestDbContext = {
      host: container.getHost(),
      port: container.getPort(),
      username: container.getUsername(),
      password: container.getPassword(),
      templateDatabase: TEMPLATE_DATABASE_NAME,
      image: TEST_DB_IMAGE,
    };

    return {
      container,
      context,
      timings: {
        containerMs,
        migrationMs,
        templateMs,
        totalMs: performance.now() - totalStart,
        migrationCount,
      },
    };
  } catch (error) {
    if (scratchDb) {
      await scratchDb.destroy().catch(() => {});
    }
    if (admin) {
      await admin.end().catch(() => {});
    }
    await container.stop().catch(() => {});
    throw error;
  }
}

export async function setup(project: TestProject): Promise<() => Promise<void>> {
  let runtime: SharedTemplateRuntime | null = null;
  try {
    runtime = await startSharedTemplateServer();
    project.provide(TEST_DB_CONTEXT_KEYS.host, runtime.context.host);
    project.provide(TEST_DB_CONTEXT_KEYS.port, runtime.context.port);
    project.provide(TEST_DB_CONTEXT_KEYS.username, runtime.context.username);
    project.provide(TEST_DB_CONTEXT_KEYS.password, runtime.context.password);
    project.provide(TEST_DB_CONTEXT_KEYS.templateDatabase, runtime.context.templateDatabase);
    project.provide(TEST_DB_CONTEXT_KEYS.image, runtime.context.image);

    return async () => {
      await runtime?.container.stop();
    };
  } catch (error) {
    await runtime?.container.stop().catch(() => {});
    throw error;
  }
}
