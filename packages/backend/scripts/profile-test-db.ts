import { performance } from "perf_hooks";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool } from "pg";
import { Kysely, PostgresDialect } from "kysely";
import type { DB } from "../src/db/types.js";
import { listMigrationFiles, runAllMigrations } from "../test/helpers/migrations.js";
import { TEST_DB_IMAGE } from "../test/helpers/testcontainers-template-context.js";

type Mode = "legacy" | "current";

type ProfileArgs = {
  mode: Mode;
  samples: number;
};

function now(): number {
  return performance.now();
}

function roundMs(value: number): number {
  return Math.round(value);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
}

function medianMetric(results: Array<Record<string, number | string>>, name: string): number {
  return roundMs(
    median(results.map((result) => result[name]).filter((value): value is number => typeof value === "number")),
  );
}

function parseArgs(argv: string[]): ProfileArgs {
  let mode: Mode = "current";
  let samples = 3;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--mode") {
      const value = argv[index + 1];
      if (value !== "legacy" && value !== "current") {
        throw new Error("--mode must be legacy or current");
      }
      mode = value;
      index += 1;
    } else if (arg === "--samples") {
      const value = Number(argv[index + 1]);
      if (!Number.isInteger(value) || value < 1) {
        throw new Error("--samples must be a positive integer");
      }
      samples = value;
      index += 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log("Usage: tsx scripts/profile-test-db.ts --mode legacy|current --samples 3");
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { mode, samples };
}

function emit(value: Record<string, unknown>): void {
  console.log(JSON.stringify(value));
}

async function profileLegacySample(sample: number): Promise<Record<string, number | string>> {
  const setupStart = now();
  const containerStart = now();
  const container = await new PostgreSqlContainer(TEST_DB_IMAGE).start();
  const containerMs = now() - containerStart;

  const poolStart = now();
  const pool = new Pool({ connectionString: container.getConnectionUri() });
  pool.on("error", () => {});
  const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
  const poolMs = now() - poolStart;

  let migrationCount = 0;
  try {
    const migrationStart = now();
    migrationCount = await runAllMigrations(db as unknown as Kysely<unknown>);
    const migrationMs = now() - migrationStart;
    const setupMs = now() - setupStart;

    const cleanupStart = now();
    const destroyStart = now();
    await db.destroy();
    const dbDestroyMs = now() - destroyStart;
    const containerStopStart = now();
    await container.stop();
    const containerStopMs = now() - containerStopStart;
    const cleanupMs = now() - cleanupStart;

    return {
      kind: "sample",
      mode: "legacy",
      sample,
      containerMs: roundMs(containerMs),
      poolMs: roundMs(poolMs),
      migrationMs: roundMs(migrationMs),
      migrationCount,
      setupMs: roundMs(setupMs),
      cleanupMs: roundMs(cleanupMs),
      dbDestroyMs: roundMs(dbDestroyMs),
      containerStopMs: roundMs(containerStopMs),
    };
  } catch (error) {
    await db.destroy().catch(() => {});
    await container.stop().catch(() => {});
    throw error;
  }
}

async function profileLegacy(samples: number, migrationFileCount: number): Promise<void> {
  emit({
    kind: "run",
    mode: "legacy",
    image: TEST_DB_IMAGE,
    migrationFileCount,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  });

  const results: Record<string, number | string>[] = [];
  for (let sample = 1; sample <= samples; sample += 1) {
    const result = await profileLegacySample(sample);
    results.push(result);
    emit(result);
  }

  const metric = (name: string) => medianMetric(results, name);
  emit({
    kind: "summary",
    mode: "legacy",
    samples,
    medianContainerMs: metric("containerMs"),
    medianPoolMs: metric("poolMs"),
    medianMigrationMs: metric("migrationMs"),
    medianSetupMs: metric("setupMs"),
    medianCleanupMs: metric("cleanupMs"),
    medianDbDestroyMs: metric("dbDestroyMs"),
    medianContainerStopMs: metric("containerStopMs"),
  });
}

async function profileCurrent(samples: number, migrationFileCount: number): Promise<void> {
  const runtimeModule = await import("../test/helpers/testcontainers-global-setup.js");
  const contextModule = await import("../test/helpers/testcontainers-template-context.js");
  const helperModule = await import("../test/helpers/testcontainers.js");

  const runtime = await runtimeModule.startSharedTemplateServer();
  contextModule.setProcessSharedTestDbContext(runtime.context);

  emit({
    kind: "run",
    mode: "current",
    image: TEST_DB_IMAGE,
    migrationFileCount,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  });
  emit({
    kind: "one-time initialization",
    mode: "current",
    containerMs: roundMs(runtime.timings.containerMs),
    migrationMs: roundMs(runtime.timings.migrationMs),
    templateMs: roundMs(runtime.timings.templateMs),
    totalMs: roundMs(runtime.timings.totalMs),
    migrationCount: runtime.timings.migrationCount,
  });

  const results: Record<string, number | string>[] = [];
  try {
    for (let sample = 1; sample <= samples; sample += 1) {
      const setupStart = now();
      const testDb = await helperModule.startTestDb();
      const setupMs = now() - setupStart;

      const cleanupStart = now();
      await testDb.cleanup();
      const cleanupMs = now() - cleanupStart;

      const result = {
        kind: "sample",
        mode: "current",
        sample,
        setupMs: roundMs(setupMs),
        cleanupMs: roundMs(cleanupMs),
      };
      results.push(result);
      emit(result);
    }
  } finally {
    contextModule.clearProcessSharedTestDbContext();
    await runtime.container.stop().catch(() => {});
  }

  const metric = (name: string) => medianMetric(results, name);
  emit({
    kind: "summary",
    mode: "current",
    samples,
    medianSetupMs: metric("setupMs"),
    medianCleanupMs: metric("cleanupMs"),
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const migrationFileCount = (await listMigrationFiles()).length;
  if (args.mode === "legacy") {
    await profileLegacy(args.samples, migrationFileCount);
  } else {
    await profileCurrent(args.samples, migrationFileCount);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
