import { describe, expect, it } from "vitest";
import { openshiftTargetProfileSchema } from "../src/target-profile.js";

describe("openshiftTargetProfileSchema", () => {
  it("accepts a plain https API address", () => {
    expect(openshiftTargetProfileSchema.parse({ endpoint: "https://api.c.example:6443" })).toEqual({
      endpoint: "https://api.c.example:6443",
    });
  });
  it.each([
    "http://api.c.example:6443",
    "https://user:pw@api.c.example",
    "https://api.c.example?x=1",
    "https://api.c.example#frag",
    "",
    "not a url",
    `https://${"a".repeat(2050)}.example`,
  ])("rejects %s", (endpoint) => {
    expect(openshiftTargetProfileSchema.safeParse({ endpoint }).success).toBe(false);
  });
  it("is strict", () => {
    expect(
      openshiftTargetProfileSchema.safeParse({ endpoint: "https://a.example", tokenKey: "t" }).success,
    ).toBe(false);
  });
});
