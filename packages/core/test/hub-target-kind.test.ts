import { describe, expect, it } from "vitest";
import {
  HUB_TARGET_KINDS,
  getHubTargetKindSpec,
  getHubTargetKindSpecs,
  isHubTargetKind,
  registerHubTargetKind,
  HUB_TARGET_KIND_LABEL,
} from "../src/index.js";

describe("hub target kind registry (spec 107, ADR-139)", () => {
  it("registers the built-in kinds", () => {
    expect(HUB_TARGET_KINDS).toEqual(["DOCKER", "OPENSHIFT"]);
    expect(getHubTargetKindSpec("DOCKER")).toMatchObject({
      entityType: "docker_target", urlSlug: "docker", importerName: "docker",
      testRequiresConfig: false, capabilities: { probe: true },
    });
    expect(getHubTargetKindSpec("OPENSHIFT")).toMatchObject({
      entityType: "openshift_target", urlSlug: "openshift", importerName: "openshift",
      testRequiresConfig: true, capabilities: { probe: false },
    });
    expect(HUB_TARGET_KIND_LABEL.OPENSHIFT).toBe("OpenShift");
  });

  it("adds a kind, idempotently for an identical spec", () => {
    const spec = {
      kind: "KIND_FIXTURE_A", label: "Fixture A", importerName: "fixture-a",
      entityType: "kind_fixture_a_target", testRequiresConfig: true, capabilities: { probe: false },
    };
    registerHubTargetKind(spec);
    registerHubTargetKind({ ...spec });
    expect(isHubTargetKind("KIND_FIXTURE_A")).toBe(true);
    expect(getHubTargetKindSpecs().filter((s) => s.kind === "KIND_FIXTURE_A")).toHaveLength(1);
    expect(HUB_TARGET_KIND_LABEL.KIND_FIXTURE_A).toBe("Fixture A");
  });

  it("rejects a conflicting duplicate and a malformed kind", () => {
    expect(() => registerHubTargetKind({
      kind: "DOCKER", label: "Other", importerName: "x", entityType: "x", testRequiresConfig: false, capabilities: { probe: false },
    })).toThrow(/already registered/);
    expect(() => registerHubTargetKind({
      kind: "lower", label: "x", importerName: "x", entityType: "x", testRequiresConfig: false, capabilities: { probe: false },
    })).toThrow(/UPPER_SNAKE/);
    expect(isHubTargetKind("NOPE")).toBe(false);
  });
});
