import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateDiscoveredAsset, type DiscoveredAsset } from "@componode/core";
import { baseReplies, runDetailed, type Reply } from "./pod-fixtures.js";

// Spec 100 — importer-level Route certificate tracking.

const fixtureDir = fileURLToPath(new URL("../../core/test/fixtures/tls/", import.meta.url));
const pem = (name: string) => readFileSync(`${fixtureDir}${name}`, "utf8");

const SENTINEL = "SENTINEL-PRIVATE-KEY-BODY";
const KEY = `-----BEGIN PRIVATE KEY-----\n${SENTINEL}\n-----END PRIVATE KEY-----`;

const route = (name: string, tls?: Record<string, unknown>) => ({
  metadata: { name },
  spec: { host: `${name}.apps.example.com`, to: { kind: "Service", name: "web" }, ...(tls ? { tls } : {}) },
});

const routes = () => [
  route("declared", { termination: "edge", certificate: pem("self-a.crt"), key: KEY }),
  route("plain", { termination: "edge", key: KEY }),
  route("pass", { termination: "passthrough" }),
  route("broken", { termination: "edge", certificate: "not a certificate", key: KEY }),
];

const replies = (over: Record<string, Reply> = {}) =>
  baseReplies({ "/namespaces/shop/routes": routes(), ...over });

const ON = { trackRouteCertificates: true };
const certs = (assets: DiscoveredAsset[]) => assets.filter((a) => a.category === "CERTIFICATE");
const routeOf = (assets: DiscoveredAsset[], name: string) => {
  const a = assets.find((x) => x.resourceType === "Route" && x.name === `shop/${name}`);
  if (!a) throw new Error(`route ${name} not yielded`);
  return a;
};
const cap = (a: DiscoveredAsset) =>
  ((a.details as Record<string, unknown>).capabilities ?? {}) as Record<string, { status: string; message?: string } | undefined>;

describe("trackRouteCertificates off (default)", () => {
  it("yields no certificate assets, adds no markers, and makes the same requests", async () => {
    const off = await runDetailed(replies(), {}, {});
    const explicit = await runDetailed(replies(), { trackRouteCertificates: false }, {});
    expect(certs(off.assets)).toHaveLength(0);
    for (const a of off.assets) {
      expect(cap(a).routeCertificates).toBeUndefined();
      expect(a.relationships).toBeUndefined();
    }
    expect(JSON.stringify(explicit.assets)).toBe(JSON.stringify(off.assets));
    expect(explicit.reader.paths).toEqual(off.reader.paths);
  });
});

describe("trackRouteCertificates on", () => {
  it("yields one report-only certificate asset per Route, all valid against the contract", async () => {
    const { assets } = await runDetailed(replies(), ON, {});
    const c = certs(assets);
    expect(c).toHaveLength(4);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
    for (const a of c) expect(a.reportOnly).toBe(true);
    const states = Object.fromEntries(
      c.map((a) => [a.name, (a.details as { observation: { state: string } }).observation.state]),
    );
    expect(states).toEqual({
      "shop/declared certificate": "OBSERVED",
      "shop/plain certificate": "NOT_DECLARED",
      "shop/pass certificate": "NOT_DECLARED",
      "shop/broken certificate": "UNAVAILABLE",
    });
  });

  it("yields each certificate right after its Route", async () => {
    const { assets } = await runDetailed(replies(), ON, {});
    const idx = (a: DiscoveredAsset) => assets.indexOf(a);
    for (const name of ["declared", "plain", "pass", "broken"]) {
      const r = routeOf(assets, name);
      const c = certs(assets).find((x) => x.name === `shop/${name} certificate`)!;
      expect(idx(c)).toBe(idx(r) + 1);
    }
  });

  it("makes no request beyond the ones a run already makes", async () => {
    const off = await runDetailed(replies(), {}, {});
    const on = await runDetailed(replies(), ON, {});
    expect(on.reader.paths).toEqual(off.reader.paths);
  });

  it("adds no dependency while declared edges are off", async () => {
    const { assets } = await runDetailed(replies(), ON, {});
    for (const a of assets) expect(a.relationships).toBeUndefined();
  });

  it("declares the dependency while declared or unreadable, and an empty set when not declared", async () => {
    const { assets } = await runDetailed(replies(), { ...ON, importDeclaredEdges: true }, {});
    const declared = certs(assets).find((x) => x.name === "shop/declared certificate")!;
    expect(routeOf(assets, "declared").relationships).toEqual([
      { type: "DEPENDS_ON", targetExternalId: declared.externalId },
    ]);
    expect(routeOf(assets, "plain").relationships).toEqual([]);
    expect(routeOf(assets, "pass").relationships).toEqual([]);
    expect(routeOf(assets, "broken").relationships).toEqual([
      { type: "DEPENDS_ON", targetExternalId: certs(assets).find((x) => x.name === "shop/broken certificate")!.externalId },
    ]);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
  });

  it("sets per-Route and cluster markers with fixed, content-free messages", async () => {
    const { assets } = await runDetailed(replies(), ON, {});
    expect(cap(routeOf(assets, "declared")).routeCertificates).toEqual({ status: "OK" });
    expect(cap(routeOf(assets, "plain")).routeCertificates).toEqual({ status: "OK" });
    const broken = cap(routeOf(assets, "broken")).routeCertificates;
    expect(broken?.status).toBe("UNAVAILABLE");
    expect(broken?.message).toBe("A Route's declared certificate could not be read");
    const cluster = assets.find((a) => a.resourceType === "Cluster")!;
    expect(cap(cluster).routeCertificates?.status).toBe("UNAVAILABLE");
  });

  it("keeps the cluster marker OK when every certificate is readable or not declared", async () => {
    const { assets } = await runDetailed(
      replies({ "/namespaces/shop/routes": [routes()[0], routes()[1], routes()[2]] }),
      ON,
      {},
    );
    const cluster = assets.find((a) => a.resourceType === "Cluster")!;
    expect(cap(cluster).routeCertificates).toEqual({ status: "OK" });
  });

  it("is deterministic across identical runs", async () => {
    const a = await runDetailed(replies(), ON, {});
    const b = await runDetailed(replies(), ON, {});
    expect(JSON.stringify(a.assets)).toBe(JSON.stringify(b.assets));
  });

  it("never lets the private key sentinel reach any asset or log line", async () => {
    const { assets, logs } = await runDetailed(replies(), { ...ON, importDeclaredEdges: true }, {});
    expect(JSON.stringify(assets)).not.toContain(SENTINEL);
    expect(JSON.stringify(logs)).not.toContain(SENTINEL);
    expect(JSON.stringify(logs)).not.toContain("BEGIN CERTIFICATE");
  });

  it("logs counts only", async () => {
    const { logs } = await runDetailed(replies(), ON, {});
    const line = logs.find((l) => l[0] === "openshift route certificates");
    expect(line).toBeDefined();
    expect(line![1]).toEqual({ declared: 1, notDeclared: 2, unreadable: 1, status: "UNAVAILABLE" });
  });

  it("imports every other Route normally when one certificate is unreadable", async () => {
    const { assets } = await runDetailed(replies(), ON, {});
    for (const name of ["declared", "plain", "pass", "broken"]) expect(routeOf(assets, name)).toBeDefined();
  });
});
