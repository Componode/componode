import { db } from "../db/connection.js";
import {
  PRODUCT_TYPES,
  SOURCE_FRESHNESS_STATES,
  type DashboardGaps,
  type DashboardInventory,
  type SourceFreshnessState,
} from "@componode/core";
import {
  coveragePopulationPredicate,
  getCatalogCoverage,
  hasNonGoneInstanceOrNone,
} from "./catalog-coverage-service.js";
import { freshnessByConfig, freshnessBySource } from "./freshness-service.js";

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

/** `lastRuns` stays until the importer list reads its own last run (spec 119 T011). */
export type DashboardSummary = DashboardInventory & {
  lastRuns: ImporterRunStatusRow[];
};

const count = (row: { n: unknown } | undefined) => Number(row?.n ?? 0);

/** Latest run per importer config. */
async function latestRuns(): Promise<ImporterRunStatusRow[]> {
  const rows = await db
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

  return rows.map((r) => ({
    configId: r.configId,
    importerName: r.importerName,
    configLabel: r.configLabel,
    runId: r.runId ?? null,
    status: r.status ?? null,
    completedAt: r.completedAt?.toString() ?? null,
    assetsProcessed: r.assetsProcessed ?? 0,
    assetsCreated: r.assetsCreated ?? 0,
    assetsUpdated: r.assetsUpdated ?? 0,
  }));
}

/**
 * Dashboard inventory totals (spec 119 FR-003). Each population equals the
 * list its count links to. Side-effect-free GET (ADR-094).
 */
export async function getDashboardSummary(): Promise<DashboardSummary> {
  const since = new Date(Date.now() - DELTA_WINDOW_MS).toISOString();

  // Active components that are neither libraries nor gone-only.
  const components = db
    .selectFrom("components")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .where((eb) => coveragePopulationPredicate(eb));
  const libraries = db
    .selectFrom("components")
    .select((eb) => eb.fn.countAll<number>().as("n"))
    .where("components.lifecycle", "=", "ACTIVE")
    .where("components.category", "=", "LIBRARY")
    .where((eb) => hasNonGoneInstanceOrNone(eb));
  // Instances on active non-library components.
  const instances = db
    .selectFrom("component_instances")
    .innerJoin("components", "components.id", "component_instances.componentId")
    .where("components.lifecycle", "=", "ACTIVE")
    .where("components.category", "!=", "LIBRARY");
  const products = db
    .selectFrom("digital_products")
    .where("lifecycle", "!=", "RETIRED");

  const [
    productRows,
    dProducts,
    componentRow,
    dComponents,
    libraryRow,
    instanceRows,
    dInstances,
    importers,
    lastRun,
    lastRuns,
  ] = await Promise.all([
    products
      .select(["type", (eb) => eb.fn.countAll<number>().as("n")])
      .groupBy("type")
      .execute(),
    products
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("createdAt", ">=", since)
      .executeTakeFirst(),
    components.executeTakeFirst(),
    components.where("components.createdAt", ">=", since).executeTakeFirst(),
    libraries.executeTakeFirst(),
    instances
      .select([
        "component_instances.status",
        (eb) => eb.fn.countAll<number>().as("n"),
      ])
      .groupBy("component_instances.status")
      .execute(),
    instances
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("component_instances.status", "!=", "GONE")
      .where("component_instances.createdAt", ">=", since)
      .executeTakeFirst(),
    db
      .selectFrom("importer_configs")
      .select((eb) => eb.fn.countAll<number>().as("n"))
      .where("enabled", "=", true)
      .executeTakeFirst(),
    db
      .selectFrom("import_runs")
      .select("completedAt")
      .where("completedAt", "is not", null)
      .orderBy("completedAt", "desc")
      .executeTakeFirst(),
    latestRuns(),
  ]);

  const byType = Object.fromEntries(
    PRODUCT_TYPES.map((t) => [t, 0]),
  ) as DashboardInventory["products"]["byType"];
  for (const r of productRows) byType[r.type as keyof typeof byType] = Number(r.n);

  const byStatus = { RUNNING: 0, STOPPED: 0, ERROR: 0 };
  let gone = 0;
  for (const r of instanceRows) {
    if (r.status === "GONE") gone = Number(r.n);
    else byStatus[r.status as keyof typeof byStatus] = Number(r.n);
  }

  return {
    products: {
      total: productRows.reduce((sum, r) => sum + Number(r.n), 0),
      byType,
    },
    components: { total: count(componentRow), libraries: count(libraryRow) },
    instances: {
      total: byStatus.RUNNING + byStatus.STOPPED + byStatus.ERROR,
      byStatus,
      gone,
    },
    deltas: {
      products: count(dProducts),
      components: count(dComponents),
      instances: count(dInstances),
    },
    activeImporters: count(importers),
    lastImportAt: lastRun?.completedAt?.toString() ?? null,
    lastRuns,
  };
}

/** Catalog gaps: coverage and freshness counts (spec 119). */
export async function getDashboardGaps(): Promise<DashboardGaps> {
  const [coverage, sources, configs] = await Promise.all([
    getCatalogCoverage(),
    freshnessBySource(),
    freshnessByConfig(),
  ]);

  const states = Object.fromEntries(
    SOURCE_FRESHNESS_STATES.map((s) => [s, 0]),
  ) as Record<SourceFreshnessState, number>;
  // Retired Sources have no freshness.
  for (const freshness of sources.values()) {
    if (freshness) states[freshness.state] += 1;
  }

  return {
    coverage,
    freshness: {
      sources: states,
      neverImportedConfigs: [...configs.values()].filter(
        (f) => f.state === "NEVER_IMPORTED",
      ).length,
    },
  };
}
