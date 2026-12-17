import { describe, expect, it } from "vitest";
import { globMatch, selectProjects } from "../src/filter.js";

const all = ["shop", "shop-staging", "team-a", "team-b", "default", "openshift-monitoring", "openshift-etcd", "kube-system", "kubernetes-dashboard", "tmp"];
const sel = (over: Partial<Parameters<typeof selectProjects>[1]> = {}) =>
  selectProjects(all, { include: [], exclude: [], includeSystem: false, ...over });

describe("globMatch", () => {
  it("supports * and ? and is case-sensitive", () => {
    expect(globMatch("team-*", "team-a")).toBe(true);
    expect(globMatch("team-*", "teams")).toBe(false);
    expect(globMatch("*", "anything")).toBe(true);
    expect(globMatch("t?am", "team")).toBe(true);
    expect(globMatch("t?am", "tm")).toBe(false);
    expect(globMatch("Shop", "shop")).toBe(false);
    expect(globMatch("*-staging", "shop-staging")).toBe(true);
    expect(globMatch("a*b*c", "aXXbYYc")).toBe(true);
    expect(globMatch("a*b*c", "aXXbYY")).toBe(false);
  });
  it("treats regex metacharacters literally", () => {
    expect(globMatch("a.b", "a.b")).toBe(true);
    expect(globMatch("a.b", "axb")).toBe(false);
    expect(globMatch("(x+)+$", "xxxx")).toBe(false);
  });
  it("is linear-ish on pathological input (no catastrophic backtracking)", () => {
    const start = performance.now();
    const pattern = "*a".repeat(5000) + "b";
    expect(globMatch(pattern, "a".repeat(253))).toBe(false);
    expect(globMatch("a".repeat(10_000), "a".repeat(253))).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("selectProjects", () => {
  it("skips platform Projects by default (openshift-*, kube-*, default)", () => {
    expect(sel()).toEqual(["shop", "shop-staging", "team-a", "team-b", "kubernetes-dashboard", "tmp"]);
  });
  it("includes platform Projects when includeSystem is true", () => {
    expect(sel({ includeSystem: true })).toEqual(all);
  });
  it("an empty include list means all non-system Projects", () => {
    expect(sel({ include: [] })).toContain("tmp");
  });
  it("include narrows the set", () => {
    expect(sel({ include: ["team-*", "shop"] })).toEqual(["shop", "team-a", "team-b"]);
  });
  it("exclude wins over include", () => {
    expect(sel({ include: ["team-*"], exclude: ["team-b"] })).toEqual(["team-a"]);
    expect(sel({ include: ["*"], exclude: ["*"] })).toEqual([]);
  });
  it("an explicit include does not override the system-Project rule", () => {
    expect(sel({ include: ["openshift-monitoring"] })).toEqual([]);
    expect(sel({ include: ["openshift-monitoring"], includeSystem: true })).toEqual(["openshift-monitoring"]);
  });
  it("preserves input order", () => {
    expect(selectProjects(["b", "a"], { include: [], exclude: [], includeSystem: false })).toEqual(["b", "a"]);
  });
});
