import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { uuidv7 } from "uuidv7";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import {
  loginAs,
  createPersonInDb,
  createSessionInDb,
  csrfCookie,
  csrfHeader,
  SESSION_COOKIE_NAME,
} from "../helpers/api.js";

/**
 * Spec 118: run failure text and Import Agent names are ADMIN-only data on
 * every read that carried them.
 */
const ADMIN_USERNAME = "admin";
const ADMIN_PASSWORD = "AdminPassword123!";

const AGENT_NAME = "zz-agent-name-7731";
const REVOKED_AGENT_NAME = "zz-revoked-agent-7732";
const CREDENTIAL_LABEL = "zz-credential-label-7733";

const QUOTING_MESSAGE = `Agent "${AGENT_NAME}" could not use credential "${CREDENTIAL_LABEL}"`;
const QUOTING_STACK = `Error: ${QUOTING_MESSAGE}\n    at run (${AGENT_NAME}:1:1)`;

const ids = {
  agent: uuidv7(),
  revokedAgent: uuidv7(),
  credential: uuidv7(),
  config: uuidv7(),
  source: uuidv7(),
  run: uuidv7(),
  runError: uuidv7(),
  component: uuidv7(),
  revokedComponent: uuidv7(),
  instance: uuidv7(),
  setup: uuidv7(),
  revokedSetup: uuidv7(),
  check: uuidv7(),
};

const now = () => new Date().toISOString();

const runPath = `/api/v1/importer-configs/${ids.config}/runs/${ids.run}`;

/** Every read in the spec table, with the assertion for a non-ADMIN body. */
const READS: Array<{
  name: string;
  url: string;
  redacted: (body: any) => void;
  full: (body: any) => void;
}> = [
  {
    name: "dashboard summary",
    url: "/api/v1/dashboard/summary",
    redacted: (b) =>
      expect(b.attention.find((a: any) => a.kind === "FAILED_RUN").detail).toBe("Credential problem"),
    full: (b) =>
      expect(b.attention.find((a: any) => a.kind === "FAILED_RUN").detail).toBe(
        `CREDENTIAL_REVOKED: ${QUOTING_MESSAGE}`,
      ),
  },
  {
    name: "importer config list",
    url: "/api/v1/importer-configs",
    redacted: (b) => {
      const config = b.data.find((c: any) => c.id === ids.config);
      expect(config.agent).toBeNull();
      expect(config.agentId).toBe(ids.agent);
      expect(config.agentIncompatible).toBe(false);
    },
    full: (b) =>
      expect(b.data.find((c: any) => c.id === ids.config).agent).toMatchObject({ name: AGENT_NAME }),
  },
  {
    name: "importer config detail",
    url: `/api/v1/importer-configs/${ids.config}`,
    redacted: (b) => {
      expect(b.config.agent).toBeNull();
      expect(b.config.agentId).toBe(ids.agent);
    },
    full: (b) => expect(b.config.agent).toMatchObject({ name: AGENT_NAME }),
  },
  {
    name: "run list",
    url: `/api/v1/importer-configs/${ids.config}/runs`,
    redacted: (b) =>
      expect(b.data[0]).toMatchObject({
        errorType: "CREDENTIAL_REVOKED",
        errorMessage: "Credential problem",
        errorStack: null,
        agentName: null,
        agentId: ids.agent,
      }),
    full: (b) =>
      expect(b.data[0]).toMatchObject({
        errorMessage: QUOTING_MESSAGE,
        errorStack: QUOTING_STACK,
        agentName: AGENT_NAME,
      }),
  },
  {
    name: "run detail",
    url: runPath,
    redacted: (b) =>
      expect(b.run).toMatchObject({
        errorType: "CREDENTIAL_REVOKED",
        errorMessage: "Credential problem",
        errorStack: null,
        agentName: null,
      }),
    full: (b) =>
      expect(b.run).toMatchObject({
        errorMessage: QUOTING_MESSAGE,
        errorStack: QUOTING_STACK,
        agentName: AGENT_NAME,
      }),
  },
  {
    name: "run errors",
    url: `${runPath}/errors`,
    redacted: (b) =>
      expect(b.data[0]).toMatchObject({
        errorType: "CREDENTIAL_REVOKED",
        errorMessage: "Credential problem",
        errorStack: null,
      }),
    full: (b) =>
      expect(b.data[0]).toMatchObject({ errorMessage: QUOTING_MESSAGE, errorStack: QUOTING_STACK }),
  },
  {
    name: "run changes errors",
    url: `${runPath}/changes`,
    redacted: (b) =>
      expect(b.errors[0]).toMatchObject({ errorMessage: "Credential problem", errorStack: null }),
    full: (b) =>
      expect(b.errors[0]).toMatchObject({ errorMessage: QUOTING_MESSAGE, errorStack: QUOTING_STACK }),
  },
  {
    name: "source runs",
    url: `/api/v1/importer-sources/${ids.source}/runs`,
    redacted: (b) =>
      expect(b.runs[0]).toMatchObject({ errorMessage: "Credential problem", errorStack: null }),
    full: (b) =>
      expect(b.runs[0]).toMatchObject({ errorMessage: QUOTING_MESSAGE, errorStack: QUOTING_STACK }),
  },
  {
    name: "monitoring setup",
    url: `/api/v1/components/${ids.component}/monitoring-setup`,
    redacted: (b) => {
      expect(b.setup.agentName).toBeNull();
      expect(b.setup.agentId).toBe(ids.agent);
    },
    full: (b) => expect(b.setup.agentName).toBe(AGENT_NAME),
  },
  {
    name: "url check list",
    url: `/api/v1/components/${ids.component}/url-checks`,
    redacted: (b) => expect(b.setup.agentName).toBeNull(),
    full: (b) => expect(b.setup.agentName).toBe(AGENT_NAME),
  },
  {
    name: "url check detail",
    url: `/api/v1/url-checks/${ids.check}`,
    redacted: (b) => expect(b.check.agentName).toBeNull(),
    full: (b) => expect(b.check.agentName).toBe(AGENT_NAME),
  },
  {
    name: "url check metrics",
    url: `/api/v1/url-checks/${ids.check}/metrics`,
    redacted: (b) => expect(b.agentName).toBeNull(),
    full: (b) => expect(b.agentName).toBe(AGENT_NAME),
  },
];

describe("role redaction of run failure text and agent names", () => {
  let testDb: TestDb;
  let app: any;
  const sessions: Record<string, string> = {};
  const originalEnv = { ...process.env };

  beforeAll(async () => {
    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    process.env.BOOTSTRAP_ADMIN_USERNAME = ADMIN_USERNAME;
    process.env.BOOTSTRAP_ADMIN_PASSWORD = ADMIN_PASSWORD;

    const { bootstrapAdmin } = await import("../../src/services/bootstrap-service.js");
    await bootstrapAdmin();
    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();

    sessions.ADMIN = (await loginAs(app, ADMIN_USERNAME, ADMIN_PASSWORD))!;
    for (const role of ["VIEWER", "EDITOR"]) {
      const userId = await createPersonInDb(testDb.db, { username: role.toLowerCase(), role });
      sessions[role] = (await createSessionInDb(testDb.db, userId)).token;
    }

    const insert = (table: string, values: Record<string, unknown>) =>
      testDb.db.insertInto(table as never).values(values as never).execute();

    await insert("import_agents", { id: ids.agent, name: AGENT_NAME, status: "OFFLINE" });
    await insert("import_agents", {
      id: ids.revokedAgent,
      name: REVOKED_AGENT_NAME,
      status: "OFFLINE",
      revokedAt: now(),
    });
    await insert("credentials", {
      id: ids.credential,
      slug: CREDENTIAL_LABEL,
      label: CREDENTIAL_LABEL,
      status: "ACTIVE",
      kind: "STORED",
      encryptedPayload: { token: "not-real" },
      keyVersion: 1,
      keyHints: {},
      createdAt: now(),
      updatedAt: now(),
    });
    await insert("importer_configs", {
      id: ids.config,
      importerName: "github",
      label: "org-scan",
      scope: {},
      enabled: true,
      agentId: ids.agent,
      createdAt: now(),
      updatedAt: now(),
    });
    await insert("importer_sources", {
      id: ids.source,
      importerName: "github",
      externalIdentity: "org/repo",
      status: "ACTIVE",
      boundConfigId: ids.config,
      createdAt: now(),
      updatedAt: now(),
    });
    await insert("import_runs", {
      id: ids.run,
      configId: ids.config,
      sourceId: ids.source,
      agentId: ids.agent,
      status: "FAILED",
      completedAt: now(),
      assetsProcessed: 0,
      assetsCreated: 0,
      assetsUpdated: 0,
      instancesOrphaned: 0,
      componentsRetired: 0,
      errorType: "CREDENTIAL_REVOKED",
      errorMessage: QUOTING_MESSAGE,
      errorStack: QUOTING_STACK,
      createdAt: now(),
    });
    await insert("import_run_errors", {
      id: ids.runError,
      runId: ids.run,
      errorType: "CREDENTIAL_REVOKED",
      errorMessage: QUOTING_MESSAGE,
      errorStack: QUOTING_STACK,
      createdAt: now(),
    });

    for (const id of [ids.component, ids.revokedComponent]) {
      await insert("components", {
        id,
        name: `comp-${id.slice(-8)}`,
        slug: `comp-${id.slice(-8)}`,
        category: "REPOSITORY",
        provider: "GITHUB",
        resourceType: "repo",
        lifecycle: "ACTIVE",
        createdAt: now(),
        updatedAt: now(),
      });
    }
    await insert("component_instances", {
      id: ids.instance,
      componentId: ids.component,
      environment: "PRODUCTION",
      externalId: "ext-1",
      slug: "inst-role-redaction",
      status: "RUNNING",
      createdAt: now(),
      updatedAt: now(),
    });
    await insert("component_monitoring_setups", {
      id: ids.setup,
      componentId: ids.component,
      vantage: "AGENT",
      agentId: ids.agent,
    });
    await insert("component_monitoring_setups", {
      id: ids.revokedSetup,
      componentId: ids.revokedComponent,
      vantage: "AGENT",
      agentId: ids.revokedAgent,
    });
    await insert("url_checks", {
      id: ids.check,
      setupId: ids.setup,
      componentInstanceId: ids.instance,
      name: "health",
      url: "https://example.com/health",
      createdAt: now(),
      updatedAt: now(),
    });
  });

  afterAll(async () => {
    await app?.close();
    await testDb?.cleanup();
    process.env = originalEnv;
  });

  const get = (role: string, url: string) =>
    app.inject({ method: "GET", url, cookies: { [SESSION_COOKIE_NAME]: sessions[role] } });

  const put = (role: string, componentId: string, payload: Record<string, unknown>) =>
    app.inject({
      method: "PUT",
      url: `/api/v1/components/${componentId}/monitoring-setup`,
      cookies: { ...csrfCookie, [SESSION_COOKIE_NAME]: sessions[role] },
      headers: csrfHeader,
      payload,
    });

  const expectNoAdminNames = (body: string) => {
    expect(body).not.toContain(AGENT_NAME);
    expect(body).not.toContain(REVOKED_AGENT_NAME);
    expect(body).not.toContain(CREDENTIAL_LABEL);
  };

  for (const role of ["VIEWER", "EDITOR"]) {
    describe(role, () => {
      for (const read of READS) {
        it(`${read.name} carries no admin-only names`, async () => {
          const res = await get(role, read.url);
          expect(res.statusCode).toBe(200);
          expectNoAdminNames(res.body);
          read.redacted(res.json());
        });
      }
    });
  }

  describe("ADMIN", () => {
    for (const read of READS) {
      it(`${read.name} is unchanged`, async () => {
        const res = await get("ADMIN", read.url);
        expect(res.statusCode).toBe(200);
        read.full(res.json());
      });
    }
  });

  it("omits the agent name from the PUT monitoring setup response for an EDITOR", async () => {
    const res = await put("EDITOR", ids.component, { cadenceSeconds: 600 });
    expect(res.statusCode).toBe(200);
    expectNoAdminNames(res.body);
    expect(res.json().setup.agentName).toBeNull();
  });

  it("omits the agent name from the revoked-agent error for an EDITOR", async () => {
    const res = await put("EDITOR", ids.revokedComponent, {
      vantage: "AGENT",
      agentId: ids.revokedAgent,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("AGENT_INCOMPATIBLE");
    expect(res.json().message ?? res.json().detail).toContain("has been revoked");
    expectNoAdminNames(res.body);
  });

  it("names the agent in the revoked-agent error for an ADMIN", async () => {
    const res = await put("ADMIN", ids.revokedComponent, {
      vantage: "AGENT",
      agentId: ids.revokedAgent,
    });
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain(REVOKED_AGENT_NAME);
  });

  const history = (entityType: string, entityId: string) =>
    `/api/v1/audit/entities/${entityType}/${entityId}`;

  for (const role of ["VIEWER", "EDITOR"]) {
    it(`refuses agent and credential history to ${role}`, async () => {
      for (const url of [
        history("import_agent", ids.agent),
        history("credential", ids.credential),
      ]) {
        const res = await get(role, url);
        expect(res.statusCode).toBe(403);
        expect(res.json().code).toBe("AUTH_FORBIDDEN");
        expectNoAdminNames(res.body);
      }
      expect((await get(role, history("component", ids.component))).statusCode).toBe(200);
    });
  }

  it("serves agent and credential history to an ADMIN", async () => {
    for (const url of [
      history("import_agent", ids.agent),
      history("credential", ids.credential),
    ]) {
      expect((await get("ADMIN", url)).statusCode).toBe(200);
    }
  });

  it("leaves the stored failure text unchanged", async () => {
    const row = await testDb.db
      .selectFrom("import_runs" as never)
      .select(["errorMessage", "errorStack"] as never)
      .where("id" as never, "=", ids.run as never)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ errorMessage: QUOTING_MESSAGE, errorStack: QUOTING_STACK });
  });
});
