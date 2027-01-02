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
} from "../helpers/drain-fixtures.js";

// Spec 114 (issue #410), user story 2 — database teardown must never race an
// in-flight import worker. This file is separate from import-run-drain.test.ts
// because the test deliberately consumes the cleanup: once the clone database
// is dropped, no further test in the file could use it.
//
// The shape mirrors the truncation contract test: a gate-parked importer
// holds the worker inside the queue lock-free (proven by the onParked flag),
// cleanup is initiated while parked, and must not complete until the gate
// opens and the worker finishes — with no error noise. Without the drain
// wiring in the cleanup paths, cleanup settles during the park and the test
// goes red immediately.

vi.mock("../../src/services/importer-registry.js", async () => {
  const actual = await vi.importActual(
    "../../src/services/importer-registry.js",
  );
  return { ...actual, getImporter: vi.fn() };
});

import { getImporter } from "../../src/services/importer-registry.js";

const ADMIN_USERNAME = "admin";
const ADMIN_PASSWORD = "AdminPassword123!";

describe("import run drain at database teardown (spec 114 / issue #410)", () => {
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

    const { bootstrapAdmin } = await import("../../src/services/bootstrap-service.js");
    await bootstrapAdmin();
    const { buildApp } = await import("../../src/app.js");
    app = await buildApp();
    await app.ready();
    adminSession = await loginAs(app, ADMIN_USERNAME, ADMIN_PASSWORD);
  }, 120_000);

  afterAll(async () => {
    if (app) await app.close();
    // Idempotent: the test itself already ran cleanup — this returns the same
    // promise rather than tearing down twice.
    if (testDb) await testDb.cleanup().catch(() => undefined);
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it("cleanup waits for an in-flight worker instead of destroying the database under it", async () => {
    await truncateImportTables(testDb.db);
    await testDb.db.deleteFrom("bom_entries").execute();
    await seedProbeLibrary(testDb.db);
    await seedPaddingLibraries(testDb.db, "cleanup");
    await seedProbeTarget(testDb.db, "cleanup");

    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    let parked = false;
    (getImporter as ReturnType<typeof vi.fn>).mockResolvedValue(
      makeProbeImporter(probeAssets("cleanup"), { gate, onParked: () => { parked = true; } }),
    );
    const createRes = await app.inject({
      method: "POST",
      url: "/api/v1/importer-configs",
      ...authed(),
      payload: {
        importerName: "sbom-file",
        label: "drain-cleanup",
        scope: { sbomUrl: "https://sbom.example.com/doc.json", componentSlug: "drain-target-cleanup" },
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

    // Exact proof the worker is parked lock-free at the gate.
    for (let poll = 0; poll < 500 && !parked; poll += 1) {
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(parked).toBe(true);

    let cleanupSettled = false;
    const cleanupPromise = testDb.cleanup().then(
      () => {
        cleanupSettled = true;
      },
      () => {
        cleanupSettled = true;
      },
    );

    // Same bounded-window contract as the truncation test: with the drain
    // wired, cleanup cannot settle while the worker is parked indefinitely;
    // without it, cleanup rips through destroy/drop in milliseconds.
    for (let waited = 0; waited < 2000 && !cleanupSettled; waited += 25) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const settledBeforeGateRelease = cleanupSettled;

    try {
      expect(settledBeforeGateRelease).toBe(false);
    } finally {
      releaseGate();
    }
    await cleanupPromise;
    expect(cleanupSettled).toBe(true);

    // Nothing further can be asserted against the dropped clone — the
    // contract is the ordering itself, and vitest surfaces any unhandled
    // rejection or destroyed-driver noise the overlap would have produced.
  }, 120_000);
});
