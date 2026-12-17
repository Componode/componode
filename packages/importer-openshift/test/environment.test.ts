import { describe, expect, it } from "vitest";
import { resolveEnvironment } from "../src/environment.js";

const map = { prod: "PRODUCTION", qa: "TEST", stg: "STAGING" } as const;

describe("resolveEnvironment", () => {
  it("maps the object's own label value", () => {
    expect(resolveEnvironment("environment", map, { environment: "prod" }, {})).toBe("PRODUCTION");
  });
  it("falls back to the Project label when the object has none", () => {
    expect(resolveEnvironment("environment", map, {}, { environment: "qa" })).toBe("TEST");
    expect(resolveEnvironment("environment", map, undefined, { environment: "stg" })).toBe("STAGING");
  });
  it("prefers the object over the Project", () => {
    expect(resolveEnvironment("environment", map, { environment: "prod" }, { environment: "qa" })).toBe("PRODUCTION");
  });
  it("falls through an unmapped object value to a mapped Project value", () => {
    expect(resolveEnvironment("environment", map, { environment: "weird" }, { environment: "qa" })).toBe("TEST");
  });
  it("is OTHER when nothing maps", () => {
    expect(resolveEnvironment("environment", map, {}, {})).toBe("OTHER");
    expect(resolveEnvironment("environment", map, { environment: "weird" }, {})).toBe("OTHER");
    expect(resolveEnvironment("environment", {}, { environment: "prod" }, {})).toBe("OTHER");
  });
  it("uses the configured label key", () => {
    expect(resolveEnvironment("tier", map, { tier: "prod", environment: "qa" }, {})).toBe("PRODUCTION");
  });
  it("never parses Project names and ignores inherited object keys", () => {
    expect(resolveEnvironment("environment", map, {}, {})).toBe("OTHER");
    expect(resolveEnvironment("environment", map, { environment: "constructor" }, {})).toBe("OTHER");
    expect(resolveEnvironment("environment", map, { environment: "__proto__" }, {})).toBe("OTHER");
  });
});
