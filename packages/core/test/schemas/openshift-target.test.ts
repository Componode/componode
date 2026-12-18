import { describe, expect, it } from "vitest";
import {
  HUB_TARGET_KINDS,
  createOpenshiftTargetSchema,
  listOpenshiftTargetsQuerySchema,
  testOpenshiftTargetSchema,
  updateOpenshiftTargetSchema,
} from "../../src/index.js";

describe("hub target kinds", () => {
  it("lists Docker and OpenShift", () => {
    expect([...HUB_TARGET_KINDS]).toEqual(["DOCKER", "OPENSHIFT"]);
  });
});

describe("createOpenshiftTargetSchema", () => {
  const valid = {
    targetId: " prod ",
    label: " Prod ",
    profile: { endpoint: "https://api.c.example:6443" },
  };
  it("trims and accepts a valid target", () => {
    const r = createOpenshiftTargetSchema.parse(valid);
    expect(r.targetId).toBe("prod");
    expect(r.label).toBe("Prod");
  });
  it("is strict", () => {
    expect(createOpenshiftTargetSchema.safeParse({ ...valid, extra: 1 }).success).toBe(false);
  });
  it("rejects blank or overlong fields", () => {
    expect(createOpenshiftTargetSchema.safeParse({ ...valid, targetId: " " }).success).toBe(false);
    expect(createOpenshiftTargetSchema.safeParse({ ...valid, targetId: "x".repeat(201) }).success).toBe(false);
    expect(createOpenshiftTargetSchema.safeParse({ ...valid, label: "x".repeat(101) }).success).toBe(false);
    expect(createOpenshiftTargetSchema.safeParse({ ...valid, description: "x".repeat(1001) }).success).toBe(false);
  });
});

describe("updateOpenshiftTargetSchema", () => {
  it("accepts only label/description", () => {
    expect(updateOpenshiftTargetSchema.safeParse({ label: "A", description: null }).success).toBe(true);
    expect(updateOpenshiftTargetSchema.safeParse({ profile: {} }).success).toBe(false);
  });
});

describe("testOpenshiftTargetSchema", () => {
  it("requires a config uuid", () => {
    expect(testOpenshiftTargetSchema.safeParse({}).success).toBe(false);
    expect(testOpenshiftTargetSchema.safeParse({ configId: "nope" }).success).toBe(false);
    expect(
      testOpenshiftTargetSchema.safeParse({ configId: "0190b0a0-0000-7000-8000-000000000000" }).success,
    ).toBe(true);
  });
});

describe("listOpenshiftTargetsQuerySchema", () => {
  it("sorts by the documented keys", () => {
    for (const sort of ["name", "targetId", "enabled", "createdAt"]) {
      expect(listOpenshiftTargetsQuerySchema.safeParse({ sort }).success).toBe(true);
    }
    expect(listOpenshiftTargetsQuerySchema.safeParse({ sort: "kind" }).success).toBe(false);
    expect(listOpenshiftTargetsQuerySchema.parse({}).sort).toBe("name");
  });
});
