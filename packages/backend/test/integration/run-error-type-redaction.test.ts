import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { uuidv7 } from "uuidv7";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import {
  loginAs,
  createPersonInDb,
  createSessionInDb,
  SESSION_COOKIE_NAME,
} from "../helpers/api.js";

/**
 * Spec 119 FR-019/FR-020: `errorType` is free text when an Import Agent
 * supplies it, so non-ADMIN reads only pass recognised types, and they never
 * order or filter by a value they cannot see.
 */
const AGENT_NAME = "zz-agent-name-8841";
const OTHER_UNKNOWN = "aa-unknown-type";

const ids = {
  config: uuidv7(),
  source: uuidv7(),
  run: uuidv7(),
  // Ascending, so the id tie-break is predictable.
  errors: [uuidv7(), uuidv7(), uuidv7(), uuidv7()],
};

const base = `/api/v1/importer-configs/${ids.config}/runs`;

describe("run error types for non-ADMIN callers", () => {
  let testDb: TestDb;
  let app: any;
  const sessions: Record<string, string> = {};
  const originalEnv = { ...process.env };

  beforeAll(async () => {
    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    process.env.BOOTSTRAP_ADMIN_USERNAME = "admin";
    process.env.BOOTSTRAP_ADMIN_PASSWORD = "AdminPassword123!";

    const { bootstrapAdmin } = await import("../../src/services/bootstrap-service.js");
    await bootstrapAdmin();
    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();

    sessions.ADMIN = (await loginAs(app, "admin", "AdminPassword123!"))!;
    for (const role of ["VIEWER", "EDITOR"]) {
      const userId = await createPersonInDb(testDb.db, { username: role.toLowerCase(), role });
      sessions[role] = (await createSessionInDb(testDb.db, userId)).token;
    }

    const insert = (table: string, values: Record<string, unknown>) =>
      testDb.db.insertInto(table as never).values(values as never).execute();
    const now = new Date().toISOString();

    await insert("importer_configs", {
      id: ids.config,
      importerName: "github",
      label: "org-scan",
      scope: {},
      enabled: true,
      createdAt: now,
      updatedAt: now,
    });
    await insert("importer_sources", {
      id: ids.source,
      importerName: "github",
      externalIdentity: "org/repo",
      status: "ACTIVE",
      boundConfigId: ids.config,
      createdAt: now,
      updatedAt: now,
    });
    await insert("import_runs", {
      id: ids.run,
      configId: ids.config,
      sourceId: ids.source,
      status: "FAILED",
      completedAt: now,
      assetsProcessed: 0,
      assetsCreated: 0,
      assetsUpdated: 0,
      instancesOrphaned: 0,
      componentsRetired: 0,
      errorType: AGENT_NAME,
      errorMessage: "remote run failed",
      createdAt: now,
    });
    // Stored order by type: unknown, recognised, unknown; by message: 2, 3, 0, 1.
    const rows: Array<[string, string]> = [
      [AGENT_NAME, "m-3"],
      ["VALIDATION_FAILED", "m-4"],
      [OTHER_UNKNOWN, "m-1"],
      ["CREDENTIAL_REVOKED", "m-2"],
    ];
    for (const [i, [errorType, errorMessage]] of rows.entries()) {
      await insert("import_run_errors", {
        id: ids.errors[i],
        runId: ids.run,
        errorType,
        errorMessage,
        createdAt: now,
      });
    }
  });

  afterAll(async () => {
    await app?.close();
    await testDb?.cleanup();
    process.env = originalEnv;
  });

  const get = async (role: string, url: string) => {
    const res = await app.inject({
      method: "GET",
      url,
      cookies: { [SESSION_COOKIE_NAME]: sessions[role] },
    });
    expect(res.statusCode).toBe(200);
    return res;
  };
  const errorIds = async (role: string, query: string) =>
    (await get(role, `${base}/${ids.run}/errors?${query}`)).json().data.map((e: any) => e.id);
  const at = (...indexes: number[]) => indexes.map((i) => ids.errors[i]);

  for (const role of ["VIEWER", "EDITOR"]) {
    describe(role, () => {
      it.each([
        ["run list", base, (b: any) => b.data[0]],
        ["run detail", `${base}/${ids.run}`, (b: any) => b.run],
        ["source runs", `/api/v1/importer-sources/${ids.source}/runs`, (b: any) => b.runs[0]],
      ])("%s replaces an unrecognised run type", async (_name, url, pick) => {
        const res = await get(role, url);
        expect(res.body).not.toContain(AGENT_NAME);
        expect(pick(res.json()).errorType).toBe("RUNTIME_ERROR");
      });

      it.each([
        ["run errors", `${base}/${ids.run}/errors`, (b: any) => b.data],
        ["run changes", `${base}/${ids.run}/changes`, (b: any) => b.errors],
      ])("%s replaces unrecognised types and keeps recognised ones", async (_name, url, pick) => {
        const res = await get(role, url);
        expect(res.body).not.toContain(AGENT_NAME);
        expect(res.body).not.toContain(OTHER_UNKNOWN);
        expect(pick(res.json()).map((e: any) => e.errorType).sort()).toEqual([
          "CREDENTIAL_REVOKED",
          "RUNTIME_ERROR",
          "RUNTIME_ERROR",
          "VALIDATION_FAILED",
        ]);
      });

      it("sorts by the replaced type, not the stored one", async () => {
        // CREDENTIAL_REVOKED, RUNTIME_ERROR (0), RUNTIME_ERROR (2), VALIDATION_FAILED
        expect(await errorIds(role, "sort=errorType&order=asc")).toEqual(at(3, 0, 2, 1));
      });

      it("sorts by the shown reason, not the hidden message", async () => {
        // "Credential problem" (3), "Import failed" (0, 2), "Invalid data …" (1)
        expect(await errorIds(role, "sort=errorMessage&order=asc")).toEqual(at(3, 0, 2, 1));
      });

      it("filters on the replaced type", async () => {
        expect((await errorIds(role, "errorType=RUNTIME_ERROR")).sort()).toEqual(at(0, 2));
        expect(await errorIds(role, `errorType=${AGENT_NAME}`)).toEqual([]);
      });
    });
  }

  it("serves an ADMIN the stored types, order and filter", async () => {
    expect((await get("ADMIN", base)).json().data[0].errorType).toBe(AGENT_NAME);
    expect(await errorIds("ADMIN", "sort=errorMessage&order=asc")).toEqual(at(2, 3, 0, 1));
    expect(await errorIds("ADMIN", `errorType=${AGENT_NAME}`)).toEqual(at(0));
  });
});
