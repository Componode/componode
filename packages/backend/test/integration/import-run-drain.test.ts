import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { startTestDb, type TestDb } from "../helpers/testcontainers.js";
import {
  loginAs,
  SESSION_COOKIE_NAME,
  csrfCookie,
  csrfHeader,
  truncateImportTables,
} from "../helpers/api.js";
import {
  makeProbeImporter,
  probeAssets,
  seedProbeLibrary,
  seedPaddingLibraries,
  seedProbeTarget,
  countAllBomSuggestions,
} from "../helpers/drain-fixtures.js";

// Spec 114 (issue #410) — import workers keep writing after the terminal
// status write (post-completion passes run inside the worker). These tests
// pin the drain seam and the race-free truncation contract:
//
// 1. after terminal status + drainImportRunQueue(), post-completion artifacts
//    are fully materialized — the drain waits for the WHOLE worker;
// 2. truncateImportTables cannot overlap a live worker: a gate-parked
//    importer holds the worker inside the queue lock-free (proven by the
//    onParked flag, not merely the RUNNING status), so an undrained
//    truncate deterministically commits during the park and every worker
//    write lands after it — the deterministic form of the issue-#410 race.
//    A literal terminal-edge race cannot discriminate because TRUNCATE
//    blocks on worker row locks in both worlds.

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

  async function seedAll(tag: string): Promise<void> {
    await seedProbeLibrary(testDb.db);
    await seedPaddingLibraries(testDb.db, tag);
    await seedProbeTarget(testDb.db, tag);
  }

  async function createConfigAndTrigger(tag: string, importer = makeProbeImporter(probeAssets(tag))): Promise<string> {
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValue(importer);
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

  it("materializes post-completion artifacts by the time the drain resolves", async () => {
    await truncateImportTables(testDb.db);
    await testDb.db.deleteFrom("bom_entries").execute();
    await seedAll("semantics");

    const runId = await createConfigAndTrigger("semantics");
    await waitForTerminal(runId);

    // The terminal status is already visible here, but the worker may still
    // be inside its post-completion passes. The drain is the only seam that
    // waits for the whole worker — once it resolves, artifacts must exist
    // with no further polling or sleeping.
    await drainImportRunQueue();

    expect(await countAllBomSuggestions(testDb.db)).toBeGreaterThanOrEqual(1);
  }, 120_000);

  it("truncation waits for an in-flight worker instead of overlapping it", async () => {
    // The deterministic form of the issue-#410 race: a literal terminal-edge
    // race is inherently probabilistic, so this test pins the underlying
    // contract instead — while ANY part of the worker is still inside the
    // queue, truncateImportTables must not run its TRUNCATE. With the drain
    // wiring removed this goes red quickly and reliably, because the parked
    // worker holds no locks and truncation commits during the park.
    await truncateImportTables(testDb.db);
    await testDb.db.deleteFrom("bom_entries").execute();
    await seedAll("gated");

    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    let parked = false;
    await createConfigAndTrigger(
      "gated",
      makeProbeImporter(probeAssets("gated"), { gate, onParked: () => { parked = true; } }),
    );

    // Wait for the exact observable proof that the worker is parked at the
    // gate — the RUNNING status alone would only prove pre-importer pre-work
    // started, not that the lock-free park was reached.
    for (let poll = 0; poll < 500 && !parked; poll += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(parked).toBe(true);

    let truncateResolved = false;
    const truncation = truncateImportTables(testDb.db).then(() => {
      truncateResolved = true;
    });

    // Poll up to two seconds for the truncation to resolve BEFORE opening
    // the gate. With the drain wired the worker is parked indefinitely, so
    // resolution is impossible regardless of machine speed. With the drain
    // missing, the parked worker holds no locks and the TRUNCATE commits
    // during this window — empty-table truncation takes tens of
    // milliseconds, so two seconds is a wide margin, not a race. The
    // wait-for-resolution-first ordering is what makes the broken-world
    // outcome deterministic rather than a race.
    for (let waited = 0; waited < 2000 && !truncateResolved; waited += 25) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const resolvedBeforeGateRelease = truncateResolved;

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
    expect(await countAllBomSuggestions(testDb.db)).toBe(0);
  }, 120_000);
});
