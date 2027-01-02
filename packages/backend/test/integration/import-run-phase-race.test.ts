import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import type { Pool, PoolClient } from "pg";
import type { Importer, ImporterContext } from "@componode/core";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import { csrfCookie, csrfHeader, loginAs, SESSION_COOKIE_NAME } from "../helpers/api.js";

const ADMIN_USERNAME = "admin";
const ADMIN_PASSWORD = "AdminPassword123!";

process.env.COMPONODE_TEST_GITHUB_TOKEN ??= "test-github-token";

vi.mock("../../src/services/importer-registry.js", async () => {
  const actual = await vi.importActual("../../src/services/importer-registry.js");
  return {
    ...actual,
    getImporter: vi.fn(),
  };
});

import { getImporter } from "../../src/services/importer-registry.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeLatePhaseFailingImporter(): Importer {
  return {
    name: "github",
    version: "1.0.0",
    async *run(
      _config: Record<string, unknown>,
      _secrets: Record<string, string>,
      context: ImporterContext,
    ) {
      await context.reportSourceIdentity({ externalIdentity: "test-source" });
      void context.reportPhase("Late progress");
      throw new Error("forced importer failure");
    },
  };
}

function makeLatePhaseSucceedingImporter(): Importer {
  return {
    name: "github",
    version: "1.0.0",
    async *run(
      _config: Record<string, unknown>,
      _secrets: Record<string, string>,
      context: ImporterContext,
    ) {
      await context.reportSourceIdentity({ externalIdentity: "test-source" });
      void context.reportPhase("Late progress");
    },
  };
}

function makeGatedPhaseImporter(gate: Promise<void>): Importer {
  return {
    name: "github",
    version: "1.0.0",
    async *run(
      _config: Record<string, unknown>,
      _secrets: Record<string, string>,
      context: ImporterContext,
    ) {
      await context.reportSourceIdentity({ externalIdentity: "test-source" });
      await context.reportPhase("Waiting for test gate");
      await gate;
    },
  };
}

function isPhaseOnlyImportRunUpdate(text: unknown, values: unknown): boolean {
  return (
    typeof text === "string" &&
    text.startsWith('update "import_runs" set "currentPhase" = ') &&
    Array.isArray(values) &&
    values.length === 2
  );
}

interface PhaseWriteDelayer {
  release(): void;
  restore(): void;
  waitForCompletedWrites(count: number): Promise<void>;
}

function installPhaseWriteDelayer(pool: Pool): PhaseWriteDelayer {
  const originalConnect = pool.connect;
  const patchedClients = new WeakSet<PoolClient>();
  let delaying = true;
  let released = false;
  let releaseGate!: () => void;
  let completedWrites = 0;
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });

  const release = () => {
    if (!released) {
      released = true;
      releaseGate();
    }
  };

  pool.connect = (async () => {
    const client = await originalConnect.call(pool);
    if (!patchedClients.has(client)) {
      patchedClients.add(client);
      const originalQuery = client.query.bind(client);
      client.query = ((textOrConfig: unknown, valuesOrCallback?: unknown, callback?: unknown) => {
        const queryText =
          typeof textOrConfig === "string"
            ? textOrConfig
            : (textOrConfig as { text?: unknown } | null | undefined)?.text;
        const queryValues = Array.isArray(valuesOrCallback)
          ? valuesOrCallback
          : (textOrConfig as { values?: unknown } | null | undefined)?.values;

        if (
          delaying &&
          typeof valuesOrCallback !== "function" &&
          typeof callback !== "function" &&
          isPhaseOnlyImportRunUpdate(queryText, queryValues)
        ) {
          return new Promise((resolve, reject) => {
            const execute = () => {
              let result: Promise<unknown>;
              try {
                result = (originalQuery as (...args: unknown[]) => Promise<unknown>)(textOrConfig, valuesOrCallback);
              } catch (err) {
                completedWrites += 1;
                reject(err);
                return;
              }
              result.then(
                (value) => {
                  completedWrites += 1;
                  resolve(value);
                },
                (err) => {
                  completedWrites += 1;
                  reject(err);
                },
              );
            };
            if (released) execute();
            else void gate.then(execute);
          });
        }

        return (originalQuery as (...args: unknown[]) => unknown)(textOrConfig, valuesOrCallback, callback);
      }) as PoolClient["query"];
    }
    return client;
  }) as Pool["connect"];

  return {
    release,
    restore() {
      release();
      delaying = false;
      pool.connect = originalConnect;
    },
    async waitForCompletedWrites(count: number) {
      const deadline = Date.now() + 2000;
      while (Date.now() < deadline) {
        if (completedWrites >= count) return;
        await sleep(10);
      }
      throw new Error(`Timed out waiting for ${count} delayed phase write(s)`);
    },
  };
}

describe("import-run phase race", () => {
  let testDb: TestDb | null = null;
  let app: any;
  let adminSession: string | undefined;
  let originalDbUrl: string | undefined;
  let originalNodeEnv: string | undefined;
  let originalBootstrapUsername: string | undefined;
  let originalBootstrapPassword: string | undefined;

  beforeEach(async () => {
    originalDbUrl = process.env.DATABASE_URL;
    originalNodeEnv = process.env.NODE_ENV;
    originalBootstrapUsername = process.env.BOOTSTRAP_ADMIN_USERNAME;
    originalBootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;

    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    process.env.BOOTSTRAP_ADMIN_USERNAME = ADMIN_USERNAME;
    process.env.BOOTSTRAP_ADMIN_PASSWORD = ADMIN_PASSWORD;
    vi.resetModules();
    vi.clearAllMocks();

    const { bootstrapAdmin } = await import("../../src/services/bootstrap-service.js");
    await bootstrapAdmin();

    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();

    adminSession = await loginAs(app, ADMIN_USERNAME, ADMIN_PASSWORD);
  });

  afterEach(async () => {
    if (app) await app.close();
    if (testDb) await testDb.cleanup();
    if (originalDbUrl !== undefined) process.env.DATABASE_URL = originalDbUrl;
    else delete process.env.DATABASE_URL;
    if (originalNodeEnv !== undefined) process.env.NODE_ENV = originalNodeEnv;
    else delete process.env.NODE_ENV;
    if (originalBootstrapUsername !== undefined) process.env.BOOTSTRAP_ADMIN_USERNAME = originalBootstrapUsername;
    else delete process.env.BOOTSTRAP_ADMIN_USERNAME;
    if (originalBootstrapPassword !== undefined) process.env.BOOTSTRAP_ADMIN_PASSWORD = originalBootstrapPassword;
    else delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
    vi.resetModules();
  });

  async function waitForRun(configId: string, runId: string): Promise<Record<string, any>> {
    for (let i = 0; i < 100; i++) {
      const res = await app.inject({
        method: "GET",
        url: `/api/v1/importer-configs/${configId}/runs/${runId}`,
        cookies: { [SESSION_COOKIE_NAME]: adminSession },
      });
      const body = JSON.parse(res.payload);
      if (["COMPLETED", "FAILED", "CANCELLED", "INTERRUPTED"].includes(body.run.status)) {
        return body.run;
      }
      await sleep(25);
    }
    throw new Error("Run did not reach terminal state in time");
  }

  async function waitForActivePhase(configId: string, runId: string, phase: string): Promise<Record<string, any>> {
    for (let i = 0; i < 100; i++) {
      const res = await app.inject({
        method: "GET",
        url: `/api/v1/importer-configs/${configId}/runs/${runId}`,
        cookies: { [SESSION_COOKIE_NAME]: adminSession },
      });
      const body = JSON.parse(res.payload);
      if (body.run.status === "RUNNING" && body.run.currentPhase === phase) {
        return body.run;
      }
      await sleep(25);
    }
    throw new Error(`Run did not expose active phase ${phase} in time`);
  }

  async function createConfig(): Promise<{ id: string }> {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/importer-configs",
      cookies: { [SESSION_COOKIE_NAME]: adminSession, ...csrfCookie },
      headers: csrfHeader,
      payload: {
        importerName: "github",
        label: "GitHub",
        scope: { org: "testorg" },
        secretRefs: [{ key: "token", env: "COMPONODE_TEST_GITHUB_TOKEN" }],
      },
    });
    expect(res.statusCode).toBe(201);
    return JSON.parse(res.payload).config;
  }

  async function triggerRun(configId: string): Promise<string> {
    const res = await app.inject({
      method: "POST",
      url: `/api/v1/importer-configs/${configId}/trigger`,
      cookies: { [SESSION_COOKIE_NAME]: adminSession, ...csrfCookie },
      headers: csrfHeader,
    });
    expect(res.statusCode).toBe(202);
    return JSON.parse(res.payload).runId;
  }

  async function readRunRow(runId: string): Promise<Record<string, any>> {
    const row = await testDb!.db
      .selectFrom("import_runs")
      .select(["status", "currentPhase", "errorType", "errorMessage", "completedAt"])
      .where("id", "=", runId)
      .executeTakeFirstOrThrow();
    return row;
  }

  it("discards a fire-and-forget phase write that loses to terminal bookkeeping without crashing", async () => {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValue(makeLatePhaseFailingImporter());
    const { pool } = await import("../../src/db/connection.js");
    const delayer = installPhaseWriteDelayer(pool);
    const unhandledRejections: unknown[] = [];
    const captureUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on("unhandledRejection", captureUnhandled);

    try {
      const config = await createConfig();
      const runId = await triggerRun(config.id);
      const run = await waitForRun(config.id, runId);

      expect(run.status).toBe("FAILED");
      const terminalSnapshot = await readRunRow(runId);

      delayer.release();
      await delayer.waitForCompletedWrites(1);
      const afterLateWrite = await readRunRow(runId);
      const health = await app.inject({ method: "GET", url: "/api/v1/health" });
      const apiRun = await app.inject({
        method: "GET",
        url: `/api/v1/importer-configs/${config.id}/runs/${runId}`,
        cookies: { [SESSION_COOKIE_NAME]: adminSession },
      });

      expect(health.statusCode).toBe(200);
      expect(apiRun.statusCode).toBe(200);
      expect(unhandledRejections).toEqual([]);
      expect(afterLateWrite.status).toBe("FAILED");
      expect(afterLateWrite.currentPhase).toBe("Failed");
      expect(afterLateWrite.errorType).toBe("RUNTIME_ERROR");
      expect(afterLateWrite.errorMessage).toBe("forced importer failure");
      expect(afterLateWrite.completedAt).toEqual(terminalSnapshot.completedAt);
    } finally {
      process.removeListener("unhandledRejection", captureUnhandled);
      delayer.restore();
    }
  });

  it("discards a fire-and-forget phase write that loses to successful completion", async () => {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValue(makeLatePhaseSucceedingImporter());
    const { pool } = await import("../../src/db/connection.js");
    const delayer = installPhaseWriteDelayer(pool);
    const unhandledRejections: unknown[] = [];
    const captureUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on("unhandledRejection", captureUnhandled);

    try {
      const config = await createConfig();
      const runId = await triggerRun(config.id);
      const run = await waitForRun(config.id, runId);

      expect(run.status).toBe("COMPLETED");
      const terminalSnapshot = await readRunRow(runId);

      delayer.release();
      await delayer.waitForCompletedWrites(1);
      const afterLateWrite = await readRunRow(runId);

      expect(unhandledRejections).toEqual([]);
      expect(afterLateWrite.status).toBe("COMPLETED");
      expect(afterLateWrite.currentPhase).toBe("Completed");
      expect(afterLateWrite.errorType).toBeNull();
      expect(afterLateWrite.errorMessage).toBeNull();
      expect(afterLateWrite.completedAt).toEqual(terminalSnapshot.completedAt);
    } finally {
      process.removeListener("unhandledRejection", captureUnhandled);
      delayer.restore();
    }
  });

  it("still exposes importer phase telemetry while the run is active", async () => {
    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValue(makeGatedPhaseImporter(gate));

    const config = await createConfig();
    const runId = await triggerRun(config.id);
    const activeRun = await waitForActivePhase(config.id, runId, "Waiting for test gate");

    expect(activeRun.status).toBe("RUNNING");
    expect(activeRun.currentPhase).toBe("Waiting for test gate");

    releaseGate();
    const terminalRun = await waitForRun(config.id, runId);
    expect(terminalRun.status).toBe("COMPLETED");
  });
});
