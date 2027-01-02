import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import type { DiscoveredAsset, Importer, ImporterContext } from "@componode/core";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import {
  loginAs,
  SESSION_COOKIE_NAME,
  csrfCookie,
  csrfHeader,
  truncateImportTables,
} from "../helpers/api.js";
import { uuidv7 } from "uuidv7";

// Spec 114 (issue #410) — import workers keep writing after the terminal
// status write (post-completion passes run inside the worker). These tests
// pin the drain seam and the race-free truncation contract:
//
// 1. after terminal status + drainImportRunQueue(), post-completion artifacts
//    are fully materialized — the drain waits for the WHOLE worker;
// 2. truncateImportTables cannot overlap a live worker: a gate-parked
//    importer holds the worker inside the queue lock-free, so an undrained
//    truncate deterministically commits during the park and every worker
//    write lands after it (the deterministic form of the issue-#410 race —
//    a literal terminal-edge race cannot discriminate because TRUNCATE
//    blocks on worker row locks in both worlds).

vi.mock("../../src/services/importer-registry.js", async () => {
  const actual = await vi.importActual(
    "../../src/services/importer-registry.js",
  );
  return { ...actual, getImporter: vi.fn() };
});

import { getImporter } from "../../src/services/importer-registry.js";
import type * as ImportRunServiceT from "../../src/services/import-run-service.js";

// Dynamic like the other src imports in this suite: import-run-service loads
// db/connection at module scope, which requires DATABASE_URL — only set in
// beforeAll once the test database exists.
let drainImportRunQueue: (typeof ImportRunServiceT)["drainImportRunQueue"];

const ADMIN_USERNAME = "admin";
const ADMIN_PASSWORD = "AdminPassword123!";
const PROBE_PURL_IDENTITY = "pkg:npm/drain-probe";

function now() {
  return new Date().toISOString();
}

function makeImporter(assets: DiscoveredAsset[]): Importer {
  return {
    name: "sbom-file",
    version: "1.0.0",
    async *run(
      _config: Record<string, unknown>,
      _secrets: Record<string, string>,
      context: ImporterContext,
    ) {
      await context.reportSourceIdentity({ externalIdentity: "sbom-file:drain-test" });
      for (const asset of assets) yield asset;
    },
  };
}

function makeGatedImporter(assets: DiscoveredAsset[], gate: Promise<void>): Importer {
  return {
    name: "sbom-file",
    version: "1.0.0",
    async *run(
      _config: Record<string, unknown>,
      _secrets: Record<string, string>,
      context: ImporterContext,
    ) {
      // Park before ANY write: no ingestion transaction exists yet, so the
      // parked worker holds no table locks. That makes the broken-world
      // outcome deterministic — an undrained TRUNCATE completes during the
      // park instead of blocking on worker locks, and every worker write
      // lands afterwards in the freshly truncated tables.
      await gate;
      await context.reportSourceIdentity({ externalIdentity: "sbom-file:drain-test" });
      for (const asset of assets) yield asset;
    },
  };
}

function probeAssets(tag: string): DiscoveredAsset[] {
  return [
    {
      category: "REPOSITORY",
      provider: "GITHUB",
      resourceType: "sbom:document",
      name: `drain-target-${tag}`,
      externalId: `octo/drain-target-${tag}`,
      slug: `drain-target-${tag}`,
      instances: [],
      bomEntries: [
        {
          purl: `${PROBE_PURL_IDENTITY}@1.0.0`,
          name: "drain-probe",
          evidenceSource: "SBOM_DOCUMENT",
        },
        // Padding entries exactly match the seeded library components, so the
        // post-completion match pass produces a large, unambiguous batch of
        // suggestion rows — in the broken world (no drain) they all land after
        // the truncation and make the red signal strong instead of marginal.
        ...Array.from({ length: 150 }, (_, i) => ({
          purl: `pkg:npm/drain-pad-${tag}-${i}@1.0.0`,
          name: `drain-pad-${tag}-${i}`,
          evidenceSource: "SBOM_DOCUMENT" as const,
        })),
      ],
    } as DiscoveredAsset,
  ];
}

async function insertComponent(
  db: TestDb["db"],
  fields: { name: string; slug: string; category: string; externalId: string },
): Promise<string> {
  const id = uuidv7();
  await db.insertInto("components").values({
    id,
    name: fields.name,
    slug: fields.slug,
    category: fields.category,
    provider: "GITHUB",
    resourceType: "test",
    lifecycle: "ACTIVE",
    teamOwnerId: null,
    externalId: fields.externalId,
    details: null,
    sunsetAt: null,
    lastSeenAt: null,
    lastSeenInRunId: null,
    createdBy: null,
    updatedBy: null,
    createdAt: now(),
    updatedAt: now(),
  } as never).execute();
  return id;
}

describe("import run drain (spec 114 / issue #410)", () => {
  let testDb: TestDb;
  let app: any;
  let adminSession: string;
  const saved: Record<string, string | undefined> = {};

  function authed() {
    return {
      cookies: { [SESSION_COOKIE_NAME]: adminSession, ...csrfCookie },
      headers: csrfHeader,
    };
  }

  beforeAll(async () => {
    for (const key of ["DATABASE_URL", "NODE_ENV", "BOOTSTRAP_ADMIN_USERNAME", "BOOTSTRAP_ADMIN_PASSWORD"]) {
      saved[key] = process.env[key];
    }
    testDb = await startTestDb();
    process.env.DATABASE_URL = testDb.container.getConnectionUri();
    process.env.NODE_ENV = "test";
    process.env.BOOTSTRAP_ADMIN_USERNAME = ADMIN_USERNAME;
    process.env.BOOTSTRAP_ADMIN_PASSWORD = ADMIN_PASSWORD;

    const importRunService = await import("../../src/services/import-run-service.js");
    drainImportRunQueue = importRunService.drainImportRunQueue;
    const { bootstrapAdmin } = await import("../../src/services/bootstrap-service.js");
    await bootstrapAdmin();
    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();
    adminSession = await loginAs(app, ADMIN_USERNAME, ADMIN_PASSWORD);
  }, 120_000);

  afterAll(async () => {
    if (app) await app.close();
    if (testDb) await testDb.cleanup();
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  async function seedLibraryComponent(): Promise<string> {
    const id = uuidv7();
    await insertComponent(testDb.db, {
      name: "drain-probe-lib",
      slug: `drain-probe-lib-${id.slice(-8)}`,
      category: "LIBRARY",
      externalId: PROBE_PURL_IDENTITY,
    });
    return id;
  }

  async function seedPaddingLibraries(tag: string, count = 150): Promise<void> {
    const rows = Array.from({ length: count }, (_, i) => {
      const id = uuidv7();
      return {
        id,
        name: `drain-pad-${tag}-${i}`,
        slug: `drain-pad-${tag}-${i}`,
        category: "LIBRARY",
        provider: "GITHUB",
        resourceType: "test",
        lifecycle: "ACTIVE",
        teamOwnerId: null,
        externalId: `pkg:npm/drain-pad-${tag}-${i}`,
        details: null,
        sunsetAt: null,
        lastSeenAt: null,
        lastSeenInRunId: null,
        createdBy: null,
        updatedBy: null,
        createdAt: now(),
        updatedAt: now(),
      };
    });
    await testDb.db.insertInto("components").values(rows as never).execute();
  }

  async function seedTargetComponent(tag: string): Promise<void> {
    await insertComponent(testDb.db, {
      name: `drain-target-${tag}`,
      slug: `drain-target-${tag}`,
      category: "REPOSITORY",
      externalId: `octo/drain-target-${tag}`,
    });
  }

  async function createConfigAndTrigger(tag: string): Promise<string> {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValue(makeImporter(probeAssets(tag)));
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/importer-configs",
      ...authed(),
      payload: {
        importerName: "sbom-file",
        label: `drain-${tag}`,
        scope: { sbomUrl: "https://sbom.example.com/doc.json", componentSlug: `drain-target-${tag}` },
        secretRefs: [],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const configId = createRes.json().config.id;

    const trigger = await app.inject({
      method: "POST",
      url: `/api/v1/importer-configs/${configId}/trigger`,
      ...authed(),
    });
    expect(trigger.statusCode).toBe(202);
    return trigger.json().runId;
  }

  async function waitForTerminal(runId: string): Promise<void> {
    for (let poll = 0; poll < 500; poll += 1) {
      const row = await testDb.db
        .selectFrom("import_runs")
        .select("status")
        .where("id", "=", runId)
        .executeTakeFirst();
      if (row && ["COMPLETED", "FAILED", "CANCELLED", "INTERRUPTED"].includes(row.status as string)) {
        if ((row.status as string) !== "COMPLETED") {
          const errs = await testDb.db
            .selectFrom("import_run_errors")
            .selectAll()
            .where("runId", "=", runId)
            .execute();
          throw new Error(`run ended ${row.status}: ${JSON.stringify(errs).slice(0, 600)}`);
        }
        return;
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error("run never reached terminal state");
  }

  async function countProbeSuggestions(): Promise<number> {
    const rows = await testDb.db
      .selectFrom("bom_component_suggestions")
      .selectAll()
      .execute();
    return rows.length;
  }

  it("materializes post-completion artifacts by the time the drain resolves", async () => {
    await truncateImportTables(testDb.db);
    await testDb.db.deleteFrom("bom_entries").execute();
    await seedLibraryComponent();
    await seedPaddingLibraries("semantics");
    await seedTargetComponent("semantics");

    const runId = await createConfigAndTrigger("semantics");
    await waitForTerminal(runId);

    // The terminal status is already visible here, but the worker may still
    // be inside its post-completion passes. The drain is the only seam that
    // waits for the whole worker — once it resolves, artifacts must exist
    // with no further polling or sleeping.
    await drainImportRunQueue();

    expect(await countProbeSuggestions()).toBeGreaterThanOrEqual(1);
  }, 120_000);

  it("truncation waits for an in-flight worker instead of overlapping it", async () => {
    // The deterministic form of the issue-#410 race: a literal terminal-edge
    // race is inherently probabilistic, so this test pins the underlying
    // contract instead — while ANY part of the worker is still inside the
    // queue, truncateImportTables must not run its TRUNCATE. With the drain
    // wiring removed this goes red immediately and reliably, because the
    // worker is parked mid-run by the gate and truncation returns at once.
    await truncateImportTables(testDb.db);
    await testDb.db.deleteFrom("bom_entries").execute();
    await seedLibraryComponent();
    await seedPaddingLibraries("gated");
    await seedTargetComponent("gated");

    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValue(
      makeGatedImporter(probeAssets("gated"), gate),
    );
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/importer-configs",
      ...authed(),
      payload: {
        importerName: "sbom-file",
        label: "drain-gated",
        scope: { sbomUrl: "https://sbom.example.com/doc.json", componentSlug: "drain-target-gated" },
        secretRefs: [],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const trigger = await app.inject({
      method: "POST",
      url: `/api/v1/importer-configs/${createRes.json().config.id}/trigger`,
      ...authed(),
    });
    expect(trigger.statusCode).toBe(202);

    // Wait until the worker is provably inside the queue: the run has
    // started. The parked worker has written nothing yet and holds no
    // ingestion locks — that is what makes the discrimination deterministic.
    let workerInFlight = false;
    for (let poll = 0; poll < 500 && !workerInFlight; poll += 1) {
      const row = await testDb.db
        .selectFrom("import_runs")
        .select("status")
        .where("id", "=", trigger.json().runId)
        .executeTakeFirst();
      workerInFlight = row?.status === "RUNNING";
      if (!workerInFlight) await new Promise((r) => setTimeout(r, 10));
    }
    expect(workerInFlight).toBe(true);

    let truncateResolved = false;
    const truncation = truncateImportTables(testDb.db).then(() => {
      truncateResolved = true;
    });

    // Poll up to two seconds for the truncation to resolve BEFORE opening
    // the gate. With the drain wired the worker is parked indefinitely, so
    // resolution is impossible regardless of machine speed. With the drain
    // missing, the parked worker holds no locks and the TRUNCATE commits
    // during this window — the wait-for-resolution-first ordering is what
    // makes the broken-world outcome deterministic rather than a race.
    let resolvedBeforeGateRelease = false;
    for (let waited = 0; waited < 2000 && !truncateResolved; waited += 25) {
      await new Promise((r) => setTimeout(r, 25));
    }
    resolvedBeforeGateRelease = truncateResolved;

    // The gate must open even when the assertion above is about to fail —
    // otherwise the parked worker outlives the test and litters teardown.
    try {
      expect(resolvedBeforeGateRelease).toBe(false);
    } finally {
      releaseGate();
    }
    await truncation;
    expect(truncateResolved).toBe(true);

    // Settle the worker in both worlds before counting: with the drain wired,
    // truncation already ran strictly after the whole worker, so every
    // artifact is wiped — zero rows. With the drain missing, the TRUNCATE
    // committed during the park and every worker write lands afterwards —
    // rows exist and this assertion goes red.
    await drainImportRunQueue();
    expect(await countProbeSuggestions()).toBe(0);
  }, 120_000);
});
