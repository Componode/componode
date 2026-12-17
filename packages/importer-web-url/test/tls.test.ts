import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { WebUrlImporter } from "../src/importer.js";
import {
  validateDiscoveredAsset,
  NOOP_LOGGER,
  type CertificateObservation,
  type DiscoveredAsset,
  type ImporterContext,
} from "@componode/core";

const fetchCertificate = vi.hoisted(() => vi.fn());
vi.mock("@componode/core", async (orig) => ({
  ...(await orig<typeof import("@componode/core")>()),
  fetchCertificate,
}));

const uuid = () => crypto.randomUUID();

function makeContext(): ImporterContext {
  return {
    runId: "run-1",
    logger: NOOP_LOGGER,
    signal: new AbortController().signal,
    reportPhase: vi.fn(),
    reportSourceIdentity: vi.fn(),
    resolveTarget: vi.fn(),
  };
}

const observed: CertificateObservation = {
  state: "OBSERVED",
  certificate: {
    fingerprintSha256: "AA:BB",
    subject: "CN=example.com",
    issuer: "CN=Test CA",
    sans: ["example.com"],
    serialNumber: "01",
    notBefore: "2026-01-01T00:00:00.000Z",
    notAfter: "2027-01-01T00:00:00.000Z",
    keyType: "ec",
    keyBits: 256,
    signatureAlgorithm: "ecdsa-with-SHA256",
    trusted: true,
    authorizationError: null,
    issuerChain: [],
  },
};

const instance = (overrides: Record<string, unknown> = {}) => ({
  instanceKey: uuid(),
  environment: "PRODUCTION",
  url: "https://example.com",
  check: { checkKey: uuid(), name: "Availability", method: "GET", enabled: true, authMode: "NONE" },
  ...overrides,
});

const scope = (instances: unknown[], extra: Record<string, unknown> = {}) => ({
  sourceKey: uuid(),
  components: [{ componentKey: uuid(), name: "Storefront", instances }],
  ...extra,
});

async function run(s: unknown): Promise<DiscoveredAsset[]> {
  const out: DiscoveredAsset[] = [];
  for await (const a of new WebUrlImporter().run(s as Record<string, unknown>, {}, makeContext())) out.push(a);
  return out;
}

describe("WebUrlImporter — TLS certificate tracking (ADR-137)", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    fetchCertificate.mockReset().mockResolvedValue(observed);
    fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.resolve(new Response("ok", { status: 200 })));
  });
  afterEach(() => fetchSpy.mockRestore());

  it("yields a CERTIFICATE asset per tracked https instance and a DEPENDS_ON relationship", async () => {
    const inst = instance();
    const assets = await run(scope([inst]));
    expect(assets).toHaveLength(2);
    const [profile, cert] = assets as [DiscoveredAsset, DiscoveredAsset];
    expect(cert.category).toBe("CERTIFICATE");
    expect(cert.provider).toBe("WEB_URL");
    expect(cert.resourceType).toBe("tls:certificate");
    expect(cert.externalId).toBe(`${inst.instanceKey}:tls`);
    expect(cert.instances).toEqual([]);
    expect(cert.details).toMatchObject({
      endpoint: { instanceKey: inst.instanceKey, url: "https://example.com" },
      observation: observed,
    });
    expect(profile.relationships).toEqual([
      { type: "DEPENDS_ON", targetExternalId: `${inst.instanceKey}:tls` },
    ]);
    for (const a of assets) expect(validateDiscoveredAsset(a)).toBe(true);
  });

  it("does not track http:// instances", async () => {
    const assets = await run(scope([instance({ url: "http://example.com" })]));
    expect(assets).toHaveLength(1);
    expect(assets[0]!.relationships ?? []).toEqual([]);
    expect(fetchCertificate).not.toHaveBeenCalled();
  });

  it("does not track instances with trackTlsCertificate:false", async () => {
    const assets = await run(scope([instance({ trackTlsCertificate: false })]));
    expect(assets).toHaveLength(1);
    expect(fetchCertificate).not.toHaveBeenCalled();
  });

  it("still yields the certificate asset when the observation is UNAVAILABLE", async () => {
    fetchCertificate.mockResolvedValue({ state: "UNAVAILABLE", reason: "TIMEOUT" });
    const assets = await run(scope([instance()]));
    expect(assets).toHaveLength(2);
    expect(assets[1]!.details).toMatchObject({ observation: { state: "UNAVAILABLE", reason: "TIMEOUT" } });
    expect(validateDiscoveredAsset(assets[1])).toBe(true);
  });

  it("reports TLS_ABSENT observations", async () => {
    fetchCertificate.mockResolvedValue({ state: "TLS_ABSENT" });
    const assets = await run(scope([instance()]));
    expect(assets[1]!.details).toMatchObject({ observation: { state: "TLS_ABSENT" } });
  });

  it("tracks only the opted-in instances of a mixed profile", async () => {
    const a = instance();
    const b = instance({ trackTlsCertificate: false });
    const assets = await run(scope([a, b]));
    expect(assets).toHaveLength(2);
    expect(assets[0]!.relationships).toEqual([
      { type: "DEPENDS_ON", targetExternalId: `${a.instanceKey}:tls` },
    ]);
  });

  it("accepts the importDeclaredEdges opt-out in scope", async () => {
    const assets = await run(scope([instance()], { importDeclaredEdges: false }));
    expect(assets).toHaveLength(2);
  });
});
