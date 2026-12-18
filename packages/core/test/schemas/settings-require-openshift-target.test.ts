import { describe, expect, it } from "vitest";
import { ERROR_CODES, updateSettingsSchema } from "../../src/index.js";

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
