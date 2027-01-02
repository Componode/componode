import { describe, it, expect, vi } from "vitest";

vi.mock("../../src/db/connection.js", () => ({ db: {} }));

const { deriveFreshness } = await import("../../src/services/freshness-service.js");

// Cron runs in server local time, so every instant is built from local parts.
const at = (y: number, mo: number, d: number, h = 0, mi = 0, ms = 0) =>
  new Date(y, mo - 1, d, h, mi, 0, ms);

const state = (schedule: string | null, last: Date | null, now: Date, enabled = true) =>
  deriveFreshness(
    {
      sourceStatus: "ACTIVE",
      config: { schedule, enabled },
      lastCompletedRunAt: last?.toISOString() ?? null,
    },
    now,
  )?.state;

describe("deriveFreshness (spec 119 D1)", () => {
  it("is stale only after two scheduled times have passed (hourly)", () => {
    const last = at(2026, 3, 10, 10, 30);
    expect(state("0 * * * *", last, at(2026, 3, 10, 11, 30))).toBe("FRESH");
    // The second scheduled time equals now: not yet passed.
    expect(state("0 * * * *", last, at(2026, 3, 10, 12, 0))).toBe("FRESH");
    expect(state("0 * * * *", last, at(2026, 3, 10, 12, 0, 1))).toBe("STALE");
  });

  it("handles a weekly schedule", () => {
    // 2026-03-02 is a Monday.
    const last = at(2026, 3, 2, 6, 0);
    expect(state("0 6 * * 1", last, at(2026, 3, 16, 5, 0))).toBe("FRESH");
    expect(state("0 6 * * 1", last, at(2026, 3, 16, 7, 0))).toBe("STALE");
  });

  it("handles a day of month that some months lack", () => {
    const last = at(2026, 1, 31, 1, 0);
    // The 31st next falls in March and May.
    expect(state("0 0 31 * *", last, at(2026, 4, 30))).toBe("FRESH");
    expect(state("0 0 31 * *", last, at(2026, 6, 1))).toBe("STALE");
  });

  it("matches day of month with day of week the way the scheduler does (both)", () => {
    // 1st of the month that is a Monday: 2026-06-01, then 2027-02-01, 2027-03-01.
    const last = at(2026, 6, 1, 1, 0);
    expect(state("0 0 1 * 1", last, at(2027, 2, 15))).toBe("FRESH");
    expect(state("0 0 1 * 1", last, at(2027, 3, 2))).toBe("STALE");
  });

  it("is unscheduled for manual, paused, invalid or never-matching cron", () => {
    const last = at(2020, 1, 1);
    const now = at(2026, 1, 1);
    expect(state(null, last, now)).toBe("UNSCHEDULED");
    expect(state("0 * * * *", last, now, false)).toBe("UNSCHEDULED");
    expect(state("not a cron", last, now)).toBe("UNSCHEDULED");
    expect(state("0 0 30 2 *", last, now)).toBe("UNSCHEDULED");
  });

  it("is never imported without a completed run, whatever the schedule", () => {
    expect(state("0 * * * *", null, at(2026, 1, 1))).toBe("NEVER_IMPORTED");
    expect(state(null, null, at(2026, 1, 1))).toBe("NEVER_IMPORTED");
  });

  it("gives retired sources none and unbound sources UNMONITORED", () => {
    const now = at(2026, 1, 1);
    const config = { schedule: "0 * * * *", enabled: true };
    expect(
      deriveFreshness({ sourceStatus: "RETIRED", config, lastCompletedRunAt: null }, now),
    ).toBeNull();
    expect(
      deriveFreshness({ sourceStatus: "UNMONITORED", config, lastCompletedRunAt: null }, now),
    ).toEqual({ state: "UNMONITORED", lastCompletedRunAt: null });
    const last = at(2025, 1, 1).toISOString();
    expect(
      deriveFreshness({ sourceStatus: "ACTIVE", config: null, lastCompletedRunAt: last }, now),
    ).toEqual({ state: "UNMONITORED", lastCompletedRunAt: last });
  });

  it("derives config freshness without a source status", () => {
    expect(
      deriveFreshness(
        { sourceStatus: null, config: { schedule: null, enabled: true }, lastCompletedRunAt: null },
        at(2026, 1, 1),
      ),
    ).toEqual({ state: "NEVER_IMPORTED", lastCompletedRunAt: null });
  });
});
