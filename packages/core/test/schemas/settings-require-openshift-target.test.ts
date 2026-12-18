import { describe, expect, it } from "vitest";
import { ERROR_CODES, typedOpenshiftEndpoint, updateSettingsSchema } from "../../src/index.js";

// Spec 105 — workspace setting that makes Hub-managed OpenShift targets mandatory.
describe("requireOpenshiftTarget setting", () => {
  it("accepts a boolean and rejects anything else", () => {
    expect(updateSettingsSchema.safeParse({ requireOpenshiftTarget: true }).success).toBe(true);
    expect(updateSettingsSchema.safeParse({ requireOpenshiftTarget: false }).success).toBe(true);
    expect(updateSettingsSchema.safeParse({ requireOpenshiftTarget: "yes" }).success).toBe(false);
  });

  it("still allows an empty patch and keeps other keys", () => {
    expect(updateSettingsSchema.safeParse({}).success).toBe(true);
    expect(updateSettingsSchema.safeParse({ allowSelfRegistration: true, requireOpenshiftTarget: true }).success).toBe(true);
  });

  it("declares the TARGET_REQUIRED error code", () => {
    expect(ERROR_CODES).toContain("TARGET_REQUIRED");
  });
});

describe("typedOpenshiftEndpoint (spec 105)", () => {
  it("returns the address only when a non-empty string is typed", () => {
    expect(typedOpenshiftEndpoint({ endpoint: "https://a.example:6443" })).toBe("https://a.example:6443");
    expect(typedOpenshiftEndpoint({ endpoint: "" })).toBeNull();
    expect(typedOpenshiftEndpoint({ targetId: "prod" })).toBeNull();
    expect(typedOpenshiftEndpoint(null)).toBeNull();
    expect(typedOpenshiftEndpoint(undefined)).toBeNull();
  });
});
