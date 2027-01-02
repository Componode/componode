/**
 * Derived Source and importer-config freshness (ADR-142 d3, spec 119).
 * Computed on every read; never stored, never a health input.
 */
import * as cron from "node-cron";
import type { ImporterSourceStatus, SourceFreshness } from "@componode/core";
import { db } from "../db/connection.js";

export interface FreshnessInput {
  /** `null` for config freshness, which has no Source lifecycle. */
  sourceStatus: ImporterSourceStatus | null;
  /** The bound config; `null` when the Source has none. */
  config: { schedule: string | null; enabled: boolean } | null;
  lastCompletedRunAt: string | null;
}

interface Matcher {
  getNextMatch(from: Date): Date;
}

const matchers = new Map<string, Matcher | null>();

/**
 * The matcher the scheduler itself runs with, so day-of-month and
 * day-of-week semantics cannot drift. `timeMatcher` is not in node-cron's
 * public types; the unit tests pin it.
 */
function matcherFor(expression: string): Matcher | null {
  let matcher = matchers.get(expression);
  if (matcher === undefined) {
    try {
      const task = cron.createTask(expression, () => {});
      matcher = (task as unknown as { timeMatcher: Matcher }).timeMatcher;
      void task.destroy();
    } catch {
      matcher = null;
    }
    matchers.set(expression, matcher);
  }
  return matcher;
}

/** The second scheduled time after `from`, or `null` if it cannot be evaluated. */
function secondRunAfter(expression: string, from: Date): Date | null {
  try {
    const matcher = matcherFor(expression);
    return matcher ? matcher.getNextMatch(matcher.getNextMatch(from)) : null;
  } catch {
    return null;
  }
}

export function deriveFreshness(
  { sourceStatus, config, lastCompletedRunAt }: FreshnessInput,
  now: Date,
): SourceFreshness | null {
  if (sourceStatus === "RETIRED") return null;
  const as = (state: SourceFreshness["state"]) => ({ state, lastCompletedRunAt });
  if (sourceStatus === "UNMONITORED" || !config) return as("UNMONITORED");
  if (!lastCompletedRunAt) return as("NEVER_IMPORTED");
  if (!config.enabled || !config.schedule) return as("UNSCHEDULED");
  const second = secondRunAfter(config.schedule, new Date(lastCompletedRunAt));
  if (!second) return as("UNSCHEDULED");
  return as(second.getTime() < now.getTime() ? "STALE" : "FRESH");
}

const iso = (value: string | Date | null | undefined) =>
  value ? new Date(value).toISOString() : null;

/** Latest completed run per config or per Source, in one query. */
async function lastCompletedBy(
  column: "configId" | "sourceId",
): Promise<Map<string, string | null>> {
  const rows = await db
    .selectFrom("import_runs")
    .select([`${column} as id`, (eb) => eb.fn.max("completedAt").as("at")])
    .where("status", "=", "COMPLETED")
    .where(column, "is not", null)
    .groupBy(column)
    .execute();
  return new Map(rows.map((r) => [r.id!, iso(r.at)]));
}

/** Configs whose every bound Source is retired. */
async function configsWithRetiredSources(): Promise<Set<string>> {
  const rows = await db
    .selectFrom("importer_sources")
    .select("boundConfigId")
    .where("boundConfigId", "is not", null)
    .groupBy("boundConfigId")
    .having((eb) => eb.fn.countAll().filterWhere("status", "!=", "RETIRED"), "=", 0)
    .execute();
  return new Set(rows.map((r) => r.boundConfigId!));
}

/**
 * Freshness of every importer config; `null` when its bound Source is
 * retired, as for the Source itself.
 */
export async function freshnessByConfig(
  now: Date = new Date(),
): Promise<Map<string, SourceFreshness | null>> {
  const [configs, completed, retired] = await Promise.all([
    db.selectFrom("importer_configs").select(["id", "schedule", "enabled"]).execute(),
    lastCompletedBy("configId"),
    configsWithRetiredSources(),
  ]);
  return new Map(
    configs.map((c) => [
      c.id,
      deriveFreshness(
        {
          sourceStatus: retired.has(c.id) ? "RETIRED" : null,
          config: c,
          lastCompletedRunAt: completed.get(c.id) ?? null,
        },
        now,
      ),
    ]),
  );
}

/** Freshness of every importer Source; `null` for retired ones. */
export async function freshnessBySource(
  now: Date = new Date(),
): Promise<Map<string, SourceFreshness | null>> {
  const [sources, completed] = await Promise.all([
    db
      .selectFrom("importer_sources")
      .leftJoin("importer_configs", "importer_configs.id", "importer_sources.boundConfigId")
      .select([
        "importer_sources.id",
        "importer_sources.status",
        "importer_configs.id as configId",
        "importer_configs.schedule",
        "importer_configs.enabled",
      ])
      .execute(),
    lastCompletedBy("sourceId"),
  ]);
  return new Map(
    sources.map((s) => [
      s.id,
      deriveFreshness(
        {
          sourceStatus: s.status as ImporterSourceStatus,
          config: s.configId ? { schedule: s.schedule, enabled: s.enabled! } : null,
          lastCompletedRunAt: completed.get(s.id) ?? null,
        },
        now,
      ),
    ]),
  );
}
