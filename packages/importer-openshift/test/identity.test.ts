import { describe, expect, it } from "vitest";
import { unqualifyExternalId } from "@componode/core";
import { buildExternalId, resolveIdentity } from "../src/identity.js";

const ENDPOINT = "https://api.ocp.example.com:6443";

describe("resolveIdentity", () => {
  it("prefers the cluster ID", () => {
    expect(resolveIdentity({ clusterId: "abc-123", sourceKey: "pin", endpoint: ENDPOINT })).toBe("abc-123");
  });
  it("falls back to sourceKey when the cluster ID is unreadable", () => {
    expect(resolveIdentity({ sourceKey: "pin", endpoint: ENDPOINT })).toBe("pin");
  });
  it("falls back to the canonical endpoint last", () => {
    expect(resolveIdentity({ endpoint: ENDPOINT })).toBe("https://api.ocp.example.com:6443/");
  });
  it("canonicalizes the endpoint (no credentials leak into identity)", () => {
    expect(resolveIdentity({ endpoint: "https://api.ocp.example.com:6443/#x" })).not.toContain("#");
  });
});

describe("buildExternalId", () => {
  it("qualifies namespaced objects as {identity}::{project}:{kind}/{name}", () => {
    expect(buildExternalId("abc-123", { kind: "Deployment", name: "web", project: "shop" })).toBe(
      "abc-123::shop:Deployment/web",
    );
  });
  it("omits the project segment for cluster-scoped objects", () => {
    expect(buildExternalId("abc-123", { kind: "Cluster", name: "cluster" })).toBe("abc-123::Cluster/cluster");
  });
  it("keeps kind in the identity so a DeploymentConfig and a Deployment never collide", () => {
    expect(buildExternalId("c", { kind: "DeploymentConfig", name: "web", project: "p" })).not.toBe(
      buildExternalId("c", { kind: "Deployment", name: "web", project: "p" }),
    );
  });
  it("never collides across clusters with identical names", () => {
    expect(buildExternalId("c1", { kind: "Route", name: "r", project: "p" })).not.toBe(
      buildExternalId("c2", { kind: "Route", name: "r", project: "p" }),
    );
  });
  it("round-trips through core's unqualify", () => {
    const id = buildExternalId("abc-123", { kind: "Route", name: "r", project: "shop" });
    expect(unqualifyExternalId(id, "abc-123")).toBe("shop:Route/r");
  });
});
