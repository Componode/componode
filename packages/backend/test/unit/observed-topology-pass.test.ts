import { describe, expect, it } from "vitest";
import { normalizeObservedTopologyEntries } from "../../src/services/observed-topology-normalization.js";

describe("normalizeObservedTopologyEntries", () => {
  it("collapses exact duplicates and drops self-references", () => {
    const result = normalizeObservedTopologyEntries(
      [
        { type: "RUNS_ON", targetExternalId: "engine" },
        { type: "RUNS_ON", targetExternalId: "engine" },
        { type: "ATTACHED_TO", targetExternalId: "self" },
        { type: "MOUNTS", targetExternalId: "volume", destination: "/data" },
      ],
      "component-self",
      new Map([
        ["engine", "component-engine"],
        ["self", "component-self"],
        ["volume", "component-volume"],
      ]),
    );

    expect(result.incomplete).toBe(false);
    expect(result.claims).toEqual([
      {
        relation: "RUNS_ON",
        table: "observed_runs_on_claims",
        targetComponentId: "component-engine",
        destination: null,
      },
      {
        relation: "MOUNTS",
        table: "observed_mounts_claims",
        targetComponentId: "component-volume",
        destination: "/data",
      },
    ]);
  });

  it("fails closed when any target is unresolved", () => {
    const result = normalizeObservedTopologyEntries(
      [
        { type: "RUNS_ON", targetExternalId: "engine" },
        { type: "ATTACHED_TO", targetExternalId: "missing" },
      ],
      "component-app",
      new Map([["engine", "component-engine"]]),
    );
    expect(result.incomplete).toBe(true);
    expect(result.claims).toHaveLength(1);
  });

  it("treats distinct mount destinations as distinct claims", () => {
    const result = normalizeObservedTopologyEntries(
      [
        { type: "MOUNTS", targetExternalId: "volume", destination: "/data" },
        { type: "MOUNTS", targetExternalId: "volume", destination: "/backup" },
      ],
      "component-app",
      new Map([["volume", "component-volume"]]),
    );
    expect(result.claims).toHaveLength(2);
  });
});
