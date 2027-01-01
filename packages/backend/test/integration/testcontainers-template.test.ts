import { describe, it, expect, afterEach } from "vitest";
import { inject, type ProvidedContext } from "vitest";
import { sql } from "kysely";
import { Client } from "pg";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { down as down042 } from "../../src/db/migrations/042_hub_targets_rename.js";

const TEMPLATE_DATABASE = "componode_migrated_template";

type TemplateContext = {
  host: string;
  port: number;
  username: string;
  password: string;
  templateDatabase: string;
  image: string;
};

function requiredInject<K extends keyof ProvidedContext & string>(key: K): ProvidedContext[K] {
  const value = inject(key) as ProvidedContext[K] | undefined;
  expect(value, `Vitest provided context ${key}`).toBeDefined();
  return value as ProvidedContext[K];
}

function templateContext(): TemplateContext {
  return {
    host: requiredInject("componodeTestDbHost"),
    port: requiredInject("componodeTestDbPort"),
    username: requiredInject("componodeTestDbUsername"),
    password: requiredInject("componodeTestDbPassword"),
    templateDatabase: requiredInject("componodeTestDbTemplateDatabase"),
    image: requiredInject("componodeTestDbImage"),
  };
}

function postgresUri(context: TemplateContext, database: string): string {
  const uri = new URL("postgres://");
  uri.hostname = context.host;
  uri.port = String(context.port);
  uri.username = context.username;
  uri.password = context.password;
  uri.pathname = database;
  return uri.toString();
}

function databaseName(connectionUri: string): string {
  return decodeURIComponent(new URL(connectionUri).pathname.slice(1));
}

async function maintenanceClient(context: TemplateContext): Promise<Client> {
  const client = new Client({ connectionString: postgresUri(context, "postgres") });
  await client.connect();
  return client;
}

const active = new Set<TestDb>();

async function start(): Promise<TestDb> {
  const testDb = await startTestDb();
  active.add(testDb);
  return testDb;
}

async function cleanup(testDb: TestDb): Promise<void> {
  await testDb.cleanup();
  active.delete(testDb);
}

afterEach(async () => {
  const pending = [...active];
  active.clear();
  for (const testDb of pending) {
    await testDb.cleanup().catch(() => {});
  }
});

describe("template-backed test database helper", () => {
  it("preserves the zero-argument TestDb shape and gives calls distinct databases on one server", async () => {
    const first = await start();
    const second = await start();

    expect(first.db).toBeDefined();
    expect(first.container).toBeDefined();
    expect(typeof first.cleanup).toBe("function");
    expect(second.db).toBeDefined();
    expect(second.container).toBeDefined();
    expect(typeof second.cleanup).toBe("function");

    const firstUri = new URL(first.container.getConnectionUri());
    const secondUri = new URL(second.container.getConnectionUri());
    expect(firstUri.hostname).toBe(secondUri.hostname);
    expect(firstUri.port).toBe(secondUri.port);
    expect(databaseName(first.container.getConnectionUri())).not.toBe(databaseName(second.container.getConnectionUri()));
    expect(first.container.getDatabase()).toBe(databaseName(first.container.getConnectionUri()));
    expect(second.container.getDatabase()).toBe(databaseName(second.container.getConnectionUri()));
  });

  it("isolates rows and schema objects between clones", async () => {
    const first = await start();
    const second = await start();

    await sql`CREATE TABLE helper_marker (id integer PRIMARY KEY)`.execute(first.db);
    await sql`INSERT INTO helper_marker (id) VALUES (1)`.execute(first.db);

    const firstRows = await sql<{ count: string }>`SELECT count(*)::text AS count FROM helper_marker`.execute(first.db);
    expect(firstRows.rows[0]?.count).toBe("1");
    const secondTables = await sql<{ count: string }>`
      SELECT count(*)::text AS count
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'helper_marker'
    `.execute(second.db);
    expect(secondTables.rows[0]?.count).toBe("0");
  });

  it("supports concurrent calls with unique usable databases", async () => {
    const clones = await Promise.all([start(), start(), start()]);
    const names = clones.map((clone) => databaseName(clone.container.getConnectionUri()));
    expect(new Set(names).size).toBe(clones.length);

    for (const clone of clones) {
      const result = await sql<{ value: number }>`SELECT 1 AS value`.execute(clone.db);
      expect(result.rows[0]?.value).toBe(1);
    }
  });

  it("creates a protected non-connectable template that tests never receive", async () => {
    const context = templateContext();
    expect(context.image).toBe("postgres:16.11-alpine");
    expect(context.templateDatabase).toBe(TEMPLATE_DATABASE);

    const admin = await maintenanceClient(context);
    try {
      const result = await admin.query(
        "SELECT datistemplate, datallowconn FROM pg_database WHERE datname = $1",
        [TEMPLATE_DATABASE],
      );
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0]).toEqual({ datistemplate: true, datallowconn: false });
    } finally {
      await admin.end();
    }

    const testDb = await start();
    const current = await sql<{ name: string }>`SELECT current_database() AS name`.execute(testDb.db);
    expect(current.rows[0]?.name).toBeTruthy();
    expect(current.rows[0]?.name).not.toBe(TEMPLATE_DATABASE);

    const forbidden = new Client({ connectionString: postgresUri(context, TEMPLATE_DATABASE) });
    await expect(forbidden.connect()).rejects.toThrow();
    await forbidden.end().catch(() => {});
  });

  it("confines migration rewind experiments to their own clone", async () => {
    const first = await start();
    await down042(first.db as never);

    const firstTables = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('docker_targets', 'hub_targets')
    `.execute(first.db);
    const firstNames = firstTables.rows.map((row) => row.table_name);
    expect(firstNames).toContain("docker_targets");
    expect(firstNames).not.toContain("hub_targets");

    const second = await start();
    const secondTables = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('docker_targets', 'hub_targets')
    `.execute(second.db);
    const secondNames = secondTables.rows.map((row) => row.table_name);
    expect(secondNames).toContain("hub_targets");
    expect(secondNames).not.toContain("docker_targets");
  });

  it("drops a clone during idempotent cleanup while the shared server remains usable", async () => {
    const context = templateContext();
    const first = await start();
    const firstUri = first.container.getConnectionUri();
    const firstName = databaseName(firstUri);

    await cleanup(first);
    await expect(first.cleanup()).resolves.toBeUndefined();

    const admin = await maintenanceClient(context);
    try {
      const result = await admin.query("SELECT count(*)::int AS count FROM pg_database WHERE datname = $1", [firstName]);
      expect(result.rows[0]?.count).toBe(0);
    } finally {
      await admin.end();
    }

    const second = await start();
    const secondUri = new URL(second.container.getConnectionUri());
    const originalUri = new URL(firstUri);
    expect(secondUri.hostname).toBe(originalUri.hostname);
    expect(secondUri.port).toBe(originalUri.port);
    const result = await sql<{ value: number }>`SELECT 1 AS value`.execute(second.db);
    expect(result.rows[0]?.value).toBe(1);
  });
});
