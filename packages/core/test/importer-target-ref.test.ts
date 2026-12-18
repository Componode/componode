import { describe, expect, it } from "vitest";
import { agentTargetRefKey, isOptionalTargetRefAbsent, manifestTargetKind, HUB_TARGET_KIND_LABEL } from "../src/index.js";

describe("importer target reference helpers", () => {
  it("defaults the kind to DOCKER and labels kinds", () => {
    expect(manifestTargetKind({})).toBe("DOCKER");
    expect(manifestTargetKind(null)).toBe("DOCKER");
    expect(manifestTargetKind({ targetKind: "OPENSHIFT" })).toBe("OPENSHIFT");
    expect(HUB_TARGET_KIND_LABEL.OPENSHIFT).toBe("OpenShift");
  });

  it("treats an absent optional reference as skippable, a required one never", () => {
    const optional = { targetRefKey: "targetId", targetRefOptional: true };
    const required = { targetRefKey: "targetId" };
    expect(isOptionalTargetRefAbsent(optional, undefined)).toBe(true);
    expect(isOptionalTargetRefAbsent(optional, null)).toBe(true);
    expect(isOptionalTargetRefAbsent(optional, "t")).toBe(false);
    expect(isOptionalTargetRefAbsent(required, undefined)).toBe(false);
  });

  it("requires a required reference on an Agent and resolves an optional one only when the scope carries it", () => {
    const optional = { targetRefKey: "targetId", targetRefOptional: true };
    expect(agentTargetRefKey({ targetRefKey: "targetId" })).toBe("targetId");
    expect(agentTargetRefKey({ targetRefKey: "targetId" }, {})).toBe("targetId");
    expect(agentTargetRefKey(optional)).toBeNull();
    expect(agentTargetRefKey(optional, {})).toBeNull();
    expect(agentTargetRefKey(optional, { endpoint: "https://a.example.com" })).toBeNull();
    expect(agentTargetRefKey(optional, { targetId: null })).toBeNull();
    expect(agentTargetRefKey(optional, null)).toBeNull();
    expect(agentTargetRefKey(optional, { targetId: "prod-ocp" })).toBe("targetId");
    // present-but-blank is still "carried": the Agent must fail it closed
    expect(agentTargetRefKey(optional, { targetId: "" })).toBe("targetId");
    expect(agentTargetRefKey({})).toBeNull();
    expect(agentTargetRefKey(undefined)).toBeNull();
    expect(agentTargetRefKey(null, { targetId: "x" })).toBeNull();
  });
});
