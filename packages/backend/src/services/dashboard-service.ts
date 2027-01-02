import { db } from "../db/connection.js";
import {
  PRODUCT_TYPES,
  INSTANCE_STATUS,
  COMPONENT_LIFECYCLE,
  type CatalogCoverage,
} from "@componode/core";
import { getCatalogCoverage } from "./catalog-coverage-service.js";

const DELTA_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface ImporterRunStatusRow {
  configId: string;
  importerName: string;
  configLabel: string;
  runId: string | null;
  status: string | null;
  completedAt: string | null;
  assetsProcessed: number;
  assetsCreated: number;
  assetsUpdated: number;
}

export interface DashboardSummary {
  counts: {
    products: { total: number; byType: Record<string, number> };
    components: { total: number; byLifecycle: Record<string, number> };
    instances: { total: number; byStatus: Record<string, number> };
  };
  // Rows created in the trailing 7 days, scoped to the same population as
  // the matching headline total (products: all; components: ACTIVE;
  // instances: non-GONE). Spec 040 / G23.
  deltas: {
    products: number;
    components: number;
    instances: number;
  };
  lastImportAt: string | null;
  lastRuns: ImporterRunStatusRow[];
  coverage: CatalogCoverage;
}

function emptyBreakdown(keys: readonly string[]): Record<string, number> {
  return Object.fromEntries(keys.map((k) => [k, 0]));
}

/**
 * Read-only aggregates for the health-and-attention dashboard
 * (spec 004 / contracts/api.md). Side-effect-free GET (ADR-094);
 * Kysely parameterized only (ADR-084).
 */
export async function getDashboardSummary(): Promise<DashboardSummary> {
  const [productRows, componentRows, instanceRows] = await Promise.all([
    db
      .selectFrom("digital_products")
      .select(["type", (eb) => eb.fn.count("id").as("count")])
      .groupBy("type")
      .execute(),
    db
      .selectFrom("components")
      .select(["lifecycle", (eb) => eb.fn.count("id").as("count")])
      .groupBy("lifecycle")
      .execute(),
    db
      .selectFrom("component_instances")
      .select(["status", (eb) => eb.fn.count("id").as("count")])
      .groupBy("status")
      .execute(),
  ]);

  const byType = emptyBreakdown(PRODUCT_TYPES);
  for (const r of productRows) byType[r.type] = Number(r.count);

  const byLifecycle = emptyBreakdown(COMPONENT_LIFECYCLE);
  for (const r of componentRows) byLifecycle[r.lifecycle] = Number(r.count);

  const byStatus = emptyBreakdown(INSTANCE_STATUS);
  for (const r of instanceRows) byStatus[r.status] = Number(r.count);

  // Headline totals exclude RETIRED components / GONE instances (constitution IV)
  const productsTotal = productRows.reduce((s, r) => s + Number(r.count), 0);
  const componentsTotal = byLifecycle["ACTIVE"] ?? 0;
  const instancesTotal = (byStatus["RUNNING"] ?? 0) + (byStatus["STOPPED"] ?? 0) + (byStatus["ERROR"] ?? 0);

  const lastRun = await db
    .selectFrom("import_runs")
    .select("completedAt")
    .where("completedAt", "is not", null)
    .orderBy("completedAt", "desc")
    .executeTakeFirst();

  // Spec 040 / G23: trailing-7-day created counts, each scoped to the same
  // population as its headline total (products: all rows — the total
  // applies no lifecycle filter; components: ACTIVE; instances: non-GONE).
  const deltaSince = new Date(Date.now() - DELTA_WINDOW_MS).toISOString();
  const [dProducts, dComponents, dInstances] = await Promise.all([
    db
      .selectFrom("digital_products")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("createdAt", ">=", deltaSince)
      .executeTakeFirst(),
    db
      .selectFrom("components")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("lifecycle", "=", "ACTIVE")
      .where("createdAt", ">=", deltaSince)
      .executeTakeFirst(),
    db
      .selectFrom("component_instances")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("status", "!=", "GONE")
      .where("createdAt", ">=", deltaSince)
      .executeTakeFirst(),
  ]);

  // Latest run per importer config.
  const lastRuns = await db
    .selectFrom("importer_configs")
    .leftJoin("import_runs", (join) =>
      join
        .onRef("import_runs.configId", "=", "importer_configs.id")
        .on("import_runs.id", "=", (eb) =>
          eb
            .selectFrom("import_runs as r2")
            .select("r2.id")
            .whereRef("r2.configId", "=", "importer_configs.id")
            .orderBy("r2.createdAt", "desc")
            .limit(1),
        ),
    )
    .select([
      "importer_configs.id as configId",
      "importer_configs.importerName",
      "importer_configs.label as configLabel",
      "import_runs.id as runId",
      "import_runs.status",
      "import_runs.completedAt",
      "import_runs.assetsProcessed",
      "import_runs.assetsCreated",
      "import_runs.assetsUpdated",
    ])
    .orderBy("importer_configs.label")
    .execute();

  return {
    counts: {
      products: { total: productsTotal, byType },
      components: { total: componentsTotal, byLifecycle },
      instances: { total: instancesTotal, byStatus },
    },
    deltas: {
      products: Number(dProducts?.n ?? 0),
      components: Number(dComponents?.n ?? 0),
      instances: Number(dInstances?.n ?? 0),
    },
    lastImportAt: lastRun?.completedAt?.toString() ?? null,
    coverage: await getCatalogCoverage(),
    lastRuns: lastRuns.map((r) => ({
      configId: r.configId,
      importerName: r.importerName,
      configLabel: r.configLabel,
      runId: r.runId ?? null,
      status: r.status ?? null,
      completedAt: r.completedAt?.toString() ?? null,
      assetsProcessed: r.assetsProcessed ?? 0,
      assetsCreated: r.assetsCreated ?? 0,
      assetsUpdated: r.assetsUpdated ?? 0,
    })),
  };
}
