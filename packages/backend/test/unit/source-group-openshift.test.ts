import { describe, it, expect, vi } from "vitest";

process.env.DATABASE_URL ??= "postgres://user:pass@localhost:5432/test";
vi.mock("../../src/db/connection.js", () => ({ db: {} }));

const { getSourceGroupStrategy } = await import("../../src/services/source-group-service.js");

// Spec 097 T038 — the `openshift` strategy: one source group per cluster and
// one app group per Project (ADR-129, ADR-138 item 11).

describe("openshift source-group strategy", () => {
  const strategy = getSourceGroupStrategy("openshift");
  const source = { id: "src-1", importerName: "openshift", externalIdentity: "cid-1", label: null };

  it("is registered, and docker still is", () => {
    expect(strategy).toBeDefined();
    expect(getSourceGroupStrategy("docker")).toBeDefined();
    expect(getSourceGroupStrategy("kubernetes")).toBeUndefined();
  });

  it("derives a deterministic openshift-cluster slug from the identity", () => {
    const slug = strategy!.slugBase(source);
    expect(slug).toMatch(/^openshift-cluster-[0-9a-f]{12}$/);
    expect(strategy!.slugBase(source)).toBe(slug);
    expect(strategy!.slugBase({ ...source, externalIdentity: "cid-2" })).not.toBe(slug);
  });

  it("prefers the source label, then the Cluster component name, then the identity", () => {
    expect(strategy!.groupName({ ...source, label: "prod" }, "ignored")).toBe("prod");
    expect(strategy!.groupName(source, "prod-abc")).toBe("prod-abc");
    expect(strategy!.groupName(source, null)).toBe("cid-1");
  });

  it("picks the Cluster resource type as the engine component", () => {
    expect(
      strategy!.engineComponentName!([
        { name: "shop", resourceType: "Project" },
        { name: "prod-abc", resourceType: "Cluster" },
      ]),
    ).toBe("prod-abc");
    expect(strategy!.engineComponentName!([{ name: "shop", resourceType: "Project" }])).toBeNull();
  });

  it("describes the group as OpenShift and cites ADR-129", () => {
    expect(strategy!.groupDescription(source)).toContain("OpenShift");
  });

  describe("app group kind: project", () => {
    const kind = strategy!.appGroupKinds!.find((k) => k.kind === "project")!;

    it("exposes exactly one app-boundary kind", () => {
      expect(strategy!.appGroupKinds).toHaveLength(1);
    });

    it("extracts the Project from details.project and ignores Cluster-scoped components", () => {
      expect(kind.keysOf({ project: "shop", kind: "Deployment" })).toEqual(["shop"]);
      expect(kind.keysOf({ project: "shop", kind: "Project" })).toEqual(["shop"]);
      expect(kind.keysOf({ clusterId: "cid-1" })).toEqual([]);
      expect(kind.keysOf({ project: "" })).toEqual([]);
      expect(kind.keysOf({ project: 42 })).toEqual([]);
      expect(kind.keysOf(null)).toEqual([]);
    });

    it("keys, slugs and names app groups per Project and per source", () => {
      expect(kind.autoGroupKey("shop")).toBe("project:shop");
      const slug = kind.slugBase(source, "shop");
      expect(slug).toMatch(/^openshift-app-shop-[0-9a-f]{12}$/);
      expect(kind.slugBase({ ...source, id: "src-2" }, "shop")).not.toBe(slug);
      expect(kind.slugBase(source, "billing")).not.toBe(slug);
      expect(kind.groupName("shop")).toBe("shop");
      expect(kind.groupDescription(source, "shop")).toContain("shop");
    });
  });
});
