import { describe, expect, it } from "vitest";
import { createHubTargetSchema, probeHubTargetSchema, testHubTargetSchema, updateHubTargetSchema } from "../src/index.js";

describe("generic hub target schemas (spec 107)", () => {
  it("create requires a registered kind and is strict", () => {
    const ok = { kind: "DOCKER", targetId: "t1", label: "L", profile: {} };
    expect(createHubTargetSchema.safeParse(ok).success).toBe(true);
    expect(createHubTargetSchema.safeParse({ ...ok, kind: "NOPE" }).success).toBe(false);
    expect(createHubTargetSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    expect(createHubTargetSchema.safeParse({ targetId: "t1", label: "L", profile: {} }).success).toBe(false);
  });
  it("update and test bodies", () => {
    expect(updateHubTargetSchema.safeParse({ label: "x", description: null }).success).toBe(true);
    expect(updateHubTargetSchema.safeParse({ kind: "DOCKER" }).success).toBe(false);
    expect(testHubTargetSchema.safeParse({}).success).toBe(true);
    expect(testHubTargetSchema.safeParse({ configId: "7f6c7a9e-1b2c-4d3e-8f90-123456789abc" }).success).toBe(true);
    expect(testHubTargetSchema.safeParse({ configId: "nope" }).success).toBe(false);
  });
  it("probe takes secrets xor credentialId and caps secrets", () => {
    const base = { kind: "DOCKER", profile: { transport: "tcp" } };
    expect(probeHubTargetSchema.safeParse({ ...base, secrets: { a: "b" } }).success).toBe(true);
    expect(probeHubTargetSchema.safeParse({ ...base, secrets: { a: "b" }, credentialId: "7f6c7a9e-1b2c-4d3e-8f90-123456789abc" }).success).toBe(false);
    expect(probeHubTargetSchema.safeParse({ ...base, secrets: { a: "x".repeat(70000) } }).success).toBe(false);
  });
});
