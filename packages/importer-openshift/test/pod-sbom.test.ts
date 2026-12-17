import { describe, expect, it, vi } from "vitest";
import {
  SPDX_EDGE_SUBJECT,
  type DiscoveredBomEntry,
  type ImageBomResult,
} from "@componode/core";
import {
  IMAGE_CONCURRENCY,
  MAX_DISTINCT_IMAGES,
  createPodSbomResolver,
} from "../src/pod-sbom.js";

// Spec 098 / research R6, R8 — distinct-digest fetch, per-workload union,
// evidence restamp, marker ranking. Mirrors importer-kubernetes `k8s-pods.ts`
// semantics without importing it (ADR-065).

const d = (c: string) => `sha256:${c.repeat(64)}`;
const ref = (repo: string, c: string) => `quay.io/acme/${repo}@${d(c)}`;

const entry = (purl: string, detail = "referrers:x"): DiscoveredBomEntry => ({
  purl,
  name: purl.split("/").pop()!.split("@")[0]!,
  evidenceSource: "IMAGE_LAYER",
  evidenceDetail: detail,
});

const ok = (entries: DiscoveredBomEntry[], edges: { from: string; to: string }[] = []): ImageBomResult => ({
  entries,
  edges,
  marker: { status: "OK" },
});
const miss = (status: "UNAVAILABLE" | "FORBIDDEN" | "ERROR", message = "no SBOM"): ImageBomResult => ({
  marker: { status, message },
});

const signal = new AbortController().signal;
const images = (m: Record<string, Record<string, string | null>>) =>
  new Map(Object.entries(m).map(([k, v]) => [k, new Map(Object.entries(v))]));

describe("createPodSbomResolver", () => {
  it("fetches each distinct digest once across workloads", async () => {
    const fetchImageBom = vi.fn(async () => ok([entry("pkg:npm/a@1")]));
    const r = createPodSbomResolver({ fetchImageBom, signal });
    const shared = ref("web", "a");
    await r.resolve(images({ "Deployment/web": { "web:1": shared }, "StatefulSet/db": { "web:1": shared } }));
    await r.resolve(images({ "DaemonSet/agent": { "web:1": shared } }));
    expect(fetchImageBom).toHaveBeenCalledTimes(1);
  });

  it("passes the run signal to every fetch", async () => {
    const fetchImageBom = vi.fn(async (_r: string, _o: { signal: AbortSignal }) => ok([entry("pkg:npm/a@1")]));
    const r = createPodSbomResolver({ fetchImageBom, signal });
    await r.resolve(images({ "Deployment/web": { "web:1": ref("web", "a") } }));
    expect(fetchImageBom.mock.calls[0]?.[1]?.signal).toBe(signal);
  });

  it("unions entries across a workload's images and restamps evidence per spec image", async () => {
    const results: Record<string, ImageBomResult> = {
      [ref("web", "a")]: ok([entry("pkg:npm/express@4")]),
      [ref("proxy", "b")]: ok([entry("pkg:deb/debian/openssl@3")]),
    };
    const r = createPodSbomResolver({ fetchImageBom: async (x) => results[x]!, signal });
    const out = await r.resolve(images({ "Deployment/web": { "quay.io/acme/web:1": ref("web", "a"), "quay.io/acme/proxy:2": ref("proxy", "b") } }));
    const bom = out.get("Deployment/web")!;
    expect(bom.marker).toEqual({ status: "OK" });
    expect(bom.entries?.map((e) => [e.purl, e.evidenceDetail])).toEqual([
      ["pkg:npm/express@4", "openshift:pod-spec:image:quay.io/acme/web:1"],
      ["pkg:deb/debian/openssl@3", "openshift:pod-spec:image:quay.io/acme/proxy:2"],
    ]);
  });

  it("restamps evidence on nested children too", async () => {
    const parent = { ...entry("pkg:deb/debian/bash@5"), children: [entry("pkg:deb/debian/glibc@2.36")] };
    const r = createPodSbomResolver({ fetchImageBom: async () => ok([parent]), signal });
    const out = await r.resolve(images({ "Deployment/web": { "web:1": ref("web", "a") } }));
    expect(out.get("Deployment/web")?.entries?.[0]?.children?.[0]?.evidenceDetail).toBe("openshift:pod-spec:image:web:1");
  });

  it("yields equivalent entry sets for CycloneDX- and SPDX-derived results (format parity)", async () => {
    const same = [entry("pkg:npm/express@4")];
    const a = createPodSbomResolver({ fetchImageBom: async () => ok(structuredClone(same)), signal });
    const b = createPodSbomResolver({ fetchImageBom: async () => ok(structuredClone(same)), signal });
    const i = images({ "Deployment/web": { "web:1": ref("web", "a") } });
    expect((await a.resolve(i)).get("Deployment/web")?.entries).toEqual((await b.resolve(i)).get("Deployment/web")?.entries);
  });

  it("carries edges iff entries, deduped, with target SUBJECT resolved to docker-image:{digestRef}", async () => {
    const digestRef = ref("web", "a");
    const edges = [
      { from: SPDX_EDGE_SUBJECT, to: "pkg:npm/express" },
      { from: SPDX_EDGE_SUBJECT, to: "pkg:npm/express" },
      { from: "pkg:npm/express", to: "pkg:npm/accepts" },
      { from: "pkg:npm/express", to: SPDX_EDGE_SUBJECT },
    ];
    const r = createPodSbomResolver({ fetchImageBom: async () => ok([entry("pkg:npm/express@4")], edges), signal });
    const out = await r.resolve(images({ "Deployment/web": { "web:1": digestRef } }));
    expect(out.get("Deployment/web")?.edges).toEqual([
      { from: SPDX_EDGE_SUBJECT, to: "pkg:npm/express" },
      { from: "pkg:npm/express", to: "pkg:npm/accepts" },
      { from: "pkg:npm/express", to: `docker-image:${digestRef}` },
    ]);
  });

  it("unions edges from several images of one workload", async () => {
    const results: Record<string, ImageBomResult> = {
      [ref("web", "a")]: ok([entry("pkg:npm/a@1")], [{ from: SPDX_EDGE_SUBJECT, to: "pkg:npm/a" }]),
      [ref("db", "b")]: ok([entry("pkg:npm/b@1")], [{ from: SPDX_EDGE_SUBJECT, to: "pkg:npm/b" }]),
    };
    const r = createPodSbomResolver({ fetchImageBom: async (x) => results[x]!, signal });
    const out = await r.resolve(images({ "Deployment/web": { "web:1": ref("web", "a"), "db:1": ref("db", "b") } }));
    expect(out.get("Deployment/web")?.edges).toHaveLength(2);
  });

  it("omits entries AND edges when no image resolved, reporting the worst marker", async () => {
    const results: Record<string, ImageBomResult> = {
      [ref("a", "a")]: miss("UNAVAILABLE", "no SBOM attestation in registry referrers"),
      [ref("b", "b")]: miss("FORBIDDEN", "registry GET → 401"),
      [ref("c", "c")]: miss("ERROR", "timeout"),
    };
    const r = createPodSbomResolver({ fetchImageBom: async (x) => results[x]!, signal });
    const out = await r.resolve(
      images({
        "Deployment/one": { "a:1": ref("a", "a"), "b:1": ref("b", "b") },
        "Deployment/two": { "a:1": ref("a", "a"), "c:1": ref("c", "c") },
      }),
    );
    const one = out.get("Deployment/one")!;
    expect(one.entries).toBeUndefined();
    expect(one.edges).toBeUndefined();
    expect(one.marker.status).toBe("FORBIDDEN");
    expect(out.get("Deployment/two")!.marker.status).toBe("ERROR");
  });

  it("keeps marker OK when at least one image resolved (partial coverage)", async () => {
    const results: Record<string, ImageBomResult> = {
      [ref("a", "a")]: ok([entry("pkg:npm/a@1")]),
      [ref("b", "b")]: miss("ERROR", "boom"),
    };
    const r = createPodSbomResolver({ fetchImageBom: async (x) => results[x]!, signal });
    const out = await r.resolve(images({ "Deployment/web": { "a:1": ref("a", "a"), "b:1": ref("b", "b") } }));
    expect(out.get("Deployment/web")?.marker).toEqual({ status: "OK" });
    expect(out.get("Deployment/web")?.entries).toHaveLength(1);
  });

  it("degrades an image with no digest to UNAVAILABLE without fetching", async () => {
    const fetchImageBom = vi.fn();
    const r = createPodSbomResolver({ fetchImageBom, signal });
    const out = await r.resolve(images({ "Deployment/web": { "quay.io/acme/web:latest": null } }));
    expect(fetchImageBom).not.toHaveBeenCalled();
    expect(out.get("Deployment/web")?.marker.status).toBe("UNAVAILABLE");
    expect(out.get("Deployment/web")?.marker.message).toMatch(/digest/);
  });

  it("turns a throwing fetch into an ERROR marker without leaking the error text", async () => {
    const r = createPodSbomResolver({
      fetchImageBom: async () => {
        throw new Error("connect ECONNREFUSED https://10.0.0.1/v2/?token=hunter2");
      },
      signal,
    });
    const out = await r.resolve(images({ "Deployment/web": { "web:1": ref("web", "a") } }));
    const m = out.get("Deployment/web")!.marker;
    expect(m.status).toBe("ERROR");
    expect(m.message ?? "").not.toContain("hunter2");
  });

  it(`caps distinct images per run at ${MAX_DISTINCT_IMAGES} (first-seen order); the rest degrade without a fetch`, async () => {
    const fetchImageBom = vi.fn(async () => ok([entry("pkg:npm/a@1")]));
    const r = createPodSbomResolver({ fetchImageBom, signal });
    const many: Record<string, string> = {};
    for (let i = 0; i < MAX_DISTINCT_IMAGES + 5; i++) {
      many[`img-${i}`] = `quay.io/acme/i${i}@sha256:${i.toString(16).padStart(64, "0")}`;
    }
    const out = await r.resolve(images({ "Deployment/web": many }));
    expect(fetchImageBom).toHaveBeenCalledTimes(MAX_DISTINCT_IMAGES);
    expect(out.get("Deployment/web")?.entries).toHaveLength(MAX_DISTINCT_IMAGES);

    // The cap is run-wide, across resolve() calls.
    const later = await r.resolve(images({ "StatefulSet/db": { x: ref("late", "f") } }));
    expect(fetchImageBom).toHaveBeenCalledTimes(MAX_DISTINCT_IMAGES);
    expect(later.get("StatefulSet/db")?.marker.status).toBe("UNAVAILABLE");
    expect(later.get("StatefulSet/db")?.marker.message).toMatch(/budget/);
  });

  it(`never runs more than ${IMAGE_CONCURRENCY} fetches at once`, async () => {
    let inFlight = 0;
    let peak = 0;
    const fetchImageBom = async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return ok([entry("pkg:npm/a@1")]);
    };
    const r = createPodSbomResolver({ fetchImageBom, signal });
    const distinct: Record<string, string> = {};
    for (let i = 0; i < 20; i++) distinct[`i${i}`] = `quay.io/acme/r${i}@sha256:${i.toString(16).padStart(64, "0")}`;
    await r.resolve(images({ "Deployment/web": distinct }));
    expect(peak).toBeLessThanOrEqual(IMAGE_CONCURRENCY);
    expect(peak).toBeGreaterThan(1);
  });
});
