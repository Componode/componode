import { describe, expect, it } from "vitest";
import { parseTargetRegistry, TargetRegistryError } from "../src/index.js";

describe("parseTargetRegistry envelope", () => {
  it("accepts a profile without transport (OpenShift endpoint-only profile)", () => {
    const registry = parseTargetRegistry({
      version: 1,
      targets: { "prod-ocp": { endpoint: "https://api.example.com:6443" } },
    });
    expect(registry.targets["prod-ocp"]).toEqual({ endpoint: "https://api.example.com:6443" });
  });

  it("still accepts transport-carrying profiles (Docker)", () => {
    const registry = parseTargetRegistry({
      version: 1,
      targets: { local: { transport: "socket", path: "/var/run/docker.sock" } },
    });
    expect(registry.targets.local?.transport).toBe("socket");
  });

  it.each([
    ["wrong version", { version: 2, targets: {} }],
    ["unknown envelope key", { version: 1, targets: {}, extra: true }],
    ["non-object profile", { version: 1, targets: { a: "https://x" } }],
    ["empty id", { version: 1, targets: { "": { endpoint: "https://x" } } }],
    ["oversized id", { version: 1, targets: { ["a".repeat(201)]: { endpoint: "https://x" } } }],
    ["empty transport", { version: 1, targets: { a: { transport: "" } } }],
  ])("rejects %s", (_n, raw) => {
    expect(() => parseTargetRegistry(raw)).toThrow(TargetRegistryError);
  });
});
