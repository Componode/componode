import { describe, it, expect } from "vitest";
import {
  ATTENTION_KINDS,
  SOURCE_FRESHNESS_STATES,
  RUN_ERROR_TYPES,
  listAttentionQuerySchema,
} from "../src/index.js";

describe("attention, freshness and run error vocabulary (spec 119)", () => {
  it("ranks attention kinds in data-model order", () => {
    expect(ATTENTION_KINDS).toEqual([
      "FAILED_RUN",
      "PRODUCT_ERROR",
      "INSTANCE_ERROR",
      "INSTANCE_GONE",
      "STALE_SOURCE",
      "OFFLINE_AGENT",
      "CREDENTIAL_EXPIRING",
      "CERTIFICATE_CHANGED",
      "SUNSET_OVERDUE_PRODUCT",
      "SUNSET_OVERDUE_COMPONENT",
    ]);
  });

  it("closes the freshness states and includes the run error fallback", () => {
    expect([...SOURCE_FRESHNESS_STATES].sort()).toEqual(
      ["FRESH", "NEVER_IMPORTED", "STALE", "UNMONITORED", "UNSCHEDULED"],
    );
    expect(RUN_ERROR_TYPES).toContain("RUNTIME_ERROR");
    expect(new Set(RUN_ERROR_TYPES).size).toBe(RUN_ERROR_TYPES.length);
  });

  it("defaults the attention query and splits the kind CSV", () => {
    expect(listAttentionQuerySchema.parse({})).toMatchObject({
      page: 1,
      pageSize: 25,
      sort: "severity",
      order: "asc",
    });
    expect(
      listAttentionQuerySchema.parse({ kind: "FAILED_RUN,STALE_SOURCE" }).kind,
    ).toEqual(["FAILED_RUN", "STALE_SOURCE"]);
  });

  it("rejects unknown params, kinds and sorts", () => {
    for (const query of [{ extra: "1" }, { kind: "NOPE" }, { sort: "kind" }, { pageSize: "101" }]) {
      expect(listAttentionQuerySchema.safeParse(query).success).toBe(false);
    }
  });
});
