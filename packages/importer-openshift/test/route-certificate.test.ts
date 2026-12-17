import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateDiscoveredAsset, type CertificateObservation } from "@componode/core";
import type { K8sObject } from "../src/discovery.js";
import { routeCertificateAsset, routeCertificateRelationships } from "../src/route-certificate.js";

// Spec 100 / ADR-137 Amendment — the certificate a Route DECLARES, read offline.

const fixtureDir = fileURLToPath(new URL("../../core/test/fixtures/tls/", import.meta.url));
const pem = (name: string) => readFileSync(`${fixtureDir}${name}`, "utf8");

const ID = "cid-1";
const routeExternalId = (name: string) => `${ID}::shop:Route/${name}`;

const route = (name: string, tls?: Record<string, unknown>, host = "shop.example.com"): K8sObject => ({
  metadata: { name },
  spec: { host, ...(tls ? { tls } : {}) },
});

const observationOf = (asset: { details?: Record<string, unknown> | null }) =>
  (asset.details as { observation: CertificateObservation }).observation;

describe("routeCertificateAsset", () => {
  it("reports a declared certificate as an OBSERVED, report-only CERTIFICATE asset that passes the contract", () => {
    const res = routeCertificateAsset({
      identity: ID,
      project: "shop",
      route: route("web", { termination: "edge", certificate: pem("self-a.crt") }),
    });
    expect(validateDiscoveredAsset(res.asset)).toBe(true);
    expect(res.asset.category).toBe("CERTIFICATE");
    expect(res.asset.provider).toBe("OPENSHIFT");
    expect(res.asset.resourceType).toBe("tls:certificate");
    expect(res.asset.externalId).toBe(`${routeExternalId("web")}:tls`);
    expect(res.asset.name).toBe("shop/web certificate");
    expect(res.asset.reportOnly).toBe(true);
    expect(res.asset.instances).toEqual([]);
    expect(res.state).toBe("DECLARED");
    const obs = observationOf(res.asset);
    expect(obs.state).toBe("OBSERVED");
    if (obs.state === "OBSERVED") {
      expect(obs.certificate.subject).toContain("CN=localhost");
      expect(obs.certificate.trusted).toBeNull();
      expect(obs.certificate.authorizationError).toBe("NOT_ASSESSED");
    }
    expect((res.asset.details as { endpoint: unknown }).endpoint).toEqual({
      instanceKey: routeExternalId("web"),
      url: "https://shop.example.com",
    });
  });

  it("records an expired certificate as declared", () => {
    const res = routeCertificateAsset({
      identity: ID,
      project: "shop",
      route: route("old", { termination: "edge", certificate: pem("expired.crt") }),
    });
    expect(res.state).toBe("DECLARED");
    expect(observationOf(res.asset).state).toBe("OBSERVED");
  });

  it.each([
    ["edge without a certificate", { termination: "edge" }],
    ["re-encrypt without a certificate", { termination: "reencrypt", destinationCACertificate: pem("ca.crt") }],
    ["passthrough", { termination: "passthrough" }],
    ["an empty certificate string", { termination: "edge", certificate: "" }],
    ["no tls block at all", undefined],
  ])("reports NOT_DECLARED for %s", (_n, tls) => {
    const res = routeCertificateAsset({ identity: ID, project: "shop", route: route("plain", tls) });
    expect(validateDiscoveredAsset(res.asset)).toBe(true);
    expect(res.state).toBe("NOT_DECLARED");
    expect(observationOf(res.asset)).toEqual({ state: "NOT_DECLARED" });
  });

  it("does not read the destination or CA certificates as the Route's certificate", () => {
    const res = routeCertificateAsset({
      identity: ID,
      project: "shop",
      route: route("ca-only", { termination: "reencrypt", caCertificate: pem("ca.crt"), destinationCACertificate: pem("ca.crt") }),
    });
    expect(res.state).toBe("NOT_DECLARED");
  });

  it.each([
    ["malformed text", "this is not a certificate", "CERT_UNREADABLE"],
    ["an oversize value", pem("self-a.crt") + "A".repeat(70 * 1024), "CERT_TOO_LARGE"],
  ])("reports UNAVAILABLE with a fixed reason code for %s", (_n, certificate, code) => {
    const res = routeCertificateAsset({
      identity: ID,
      project: "shop",
      route: route("bad", { termination: "edge", certificate }),
    });
    expect(validateDiscoveredAsset(res.asset)).toBe(true);
    expect(res.state).toBe("UNREADABLE");
    expect(observationOf(res.asset)).toEqual({ state: "UNAVAILABLE", reason: code });
  });

  it("gives two Routes that share one certificate separate assets", () => {
    const tls = { termination: "edge", certificate: pem("self-a.crt") };
    const a = routeCertificateAsset({ identity: ID, project: "shop", route: route("a", tls) });
    const b = routeCertificateAsset({ identity: ID, project: "shop", route: route("b", tls) });
    expect(a.asset.externalId).not.toBe(b.asset.externalId);
    expect(a.asset.slug).not.toBe(b.asset.slug);
  });

  it("never lets the private key (or its sentinel) reach the asset, in any case", () => {
    const sentinel = "SENTINEL-PRIVATE-KEY-BODY";
    const key = `-----BEGIN PRIVATE KEY-----\n${sentinel}\n-----END PRIVATE KEY-----`;
    for (const certificate of [pem("self-a.crt"), `${pem("self-a.crt")}\n${key}`, "garbage", ""]) {
      const res = routeCertificateAsset({
        identity: ID,
        project: "shop",
        route: route("k", { termination: "edge", certificate, key }),
      });
      expect(JSON.stringify(res)).not.toContain(sentinel);
    }
  });

  it("uses an http-free, host-less fallback when the Route has no host", () => {
    const res = routeCertificateAsset({
      identity: ID,
      project: "shop",
      route: { metadata: { name: "nohost" }, spec: { tls: { termination: "edge", certificate: pem("self-a.crt") } } },
    });
    expect(validateDiscoveredAsset(res.asset)).toBe(true);
    expect((res.asset.details as { endpoint: { url: string | null } }).endpoint.url).toBeNull();
  });
});

describe("routeCertificateRelationships", () => {
  const cert = "cid-1::shop:Route/web:tls";
  it("declares the dependency only while a certificate is declared", () => {
    expect(routeCertificateRelationships("DECLARED", cert)).toEqual([{ type: "DEPENDS_ON", targetExternalId: cert }]);
  });
  it("declares an authoritative empty set when the certificate is not declared", () => {
    expect(routeCertificateRelationships("NOT_DECLARED", cert)).toEqual([]);
  });
  it("keeps declaring the dependency when the certificate could not be read, so the run-wide edge pass does not retire it", () => {
    // The target resolves only if the Certificate Component already exists (the report-only asset is then
    // yielded); otherwise the backend drops an unresolved target.
    expect(routeCertificateRelationships("UNREADABLE", cert)).toEqual([{ type: "DEPENDS_ON", targetExternalId: cert }]);
  });
});
