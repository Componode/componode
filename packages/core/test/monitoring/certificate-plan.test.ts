import { describe, it, expect } from "vitest";
import {
  planCertificateUpdate,
  readCertificateAssetDetails,
  type CertificateDetails,
  type CertificateSummary,
} from "../../src/monitoring/certificate.js";
import {
  CERTIFICATE_CHANGE_CLASSIFICATIONS,
  CERTIFICATE_CHANGE_LABELS,
} from "../../src/constants/certificate.js";

const cert = (over: Partial<CertificateSummary> = {}): CertificateSummary => ({
  fingerprintSha256: "AA",
  subject: "CN=shop.example.com",
  issuer: "CN=Good CA",
  sans: ["shop.example.com"],
  serialNumber: "01",
  notBefore: "2026-01-01T00:00:00.000Z",
  notAfter: "2026-04-01T00:00:00.000Z",
  keyType: "ec",
  keyBits: 256,
  signatureAlgorithm: "ecdsa-with-SHA256",
  trusted: true,
  authorizationError: null,
  issuerChain: [],
  ...over,
});
const endpoint = { instanceKey: "k", url: "https://shop.example.com" };
const NOW = "2026-12-17T10:00:00.000Z";
const obs = (c: CertificateSummary) => ({ state: "OBSERVED" as const, certificate: c });
const stored = (over: Partial<CertificateDetails> = {}): CertificateDetails => ({
  endpoint,
  certificate: cert(),
  tlsAbsent: false,
  observedAt: "2026-12-01T00:00:00.000Z",
  ...over,
});

describe("planCertificateUpdate", () => {
  it("baselines silently on first sighting (no stored record)", () => {
    const plan = planCertificateUpdate(null, endpoint, obs(cert()), NOW);
    expect(plan.action).toBe("write");
    expect(plan.change).toBeNull();
    expect(plan.details.certificate?.fingerprintSha256).toBe("AA");
    expect(plan.details.changedAt).toBeUndefined();
    expect(plan.details.observedAt).toBe(NOW);
  });

  it("creates a pending record on first-sighting UNAVAILABLE, no change", () => {
    const plan = planCertificateUpdate(null, endpoint, { state: "UNAVAILABLE", reason: "TIMEOUT" }, NOW);
    expect(plan.action).toBe("write");
    expect(plan.change).toBeNull();
    expect(plan.details.certificate).toBeNull();
  });

  it("baselines silently when the first certificate arrives after a pending record", () => {
    const pending = stored({ certificate: null });
    const plan = planCertificateUpdate(pending, endpoint, obs(cert()), NOW);
    expect(plan.action).toBe("write");
    expect(plan.change).toBeNull();
    expect(plan.details.changedAt).toBeUndefined();
  });

  it("skips when the fingerprint is unchanged — details untouched", () => {
    const s = stored();
    const plan = planCertificateUpdate(s, endpoint, obs(cert({ notBefore: "x" })), NOW);
    expect(plan.action).toBe("skip");
    expect(plan.change).toBeNull();
    expect(plan.details).toBe(s);
  });

  it("skips on UNAVAILABLE when a record exists", () => {
    const s = stored();
    const plan = planCertificateUpdate(s, endpoint, { state: "UNAVAILABLE", reason: "ECONNRESET" }, NOW);
    expect(plan.action).toBe("skip");
    expect(plan.details).toBe(s);
  });

  it("records a RENEWED change with previous summary and changedAt", () => {
    const next = cert({ fingerprintSha256: "BB", notAfter: "2026-07-01T00:00:00.000Z" });
    const plan = planCertificateUpdate(stored(), endpoint, obs(next), NOW);
    expect(plan.action).toBe("write");
    expect(plan.change?.classification).toBe("RENEWED");
    expect(plan.change?.before?.fingerprintSha256).toBe("AA");
    expect(plan.change?.after?.fingerprintSha256).toBe("BB");
    expect(plan.details.changedAt).toBe(NOW);
    expect(plan.details.previous).toEqual({
      fingerprintSha256: "AA",
      issuer: "CN=Good CA",
      notAfter: "2026-04-01T00:00:00.000Z",
      classification: "RENEWED",
    });
    expect(plan.details.certificate?.fingerprintSha256).toBe("BB");
  });

  it("keeps an earlier acknowledgedAt on a later change", () => {
    const s = stored({ changedAt: "2026-12-02T00:00:00.000Z", acknowledgedAt: "2026-12-03T00:00:00.000Z" });
    const plan = planCertificateUpdate(s, endpoint, obs(cert({ fingerprintSha256: "CC" })), NOW);
    expect(plan.details.acknowledgedAt).toBe("2026-12-03T00:00:00.000Z");
    expect(plan.details.changedAt).toBe(NOW);
  });

  it("classifies issuer and identity changes", () => {
    expect(
      planCertificateUpdate(stored(), endpoint, obs(cert({ fingerprintSha256: "B", issuer: "CN=X" })), NOW).change?.classification,
    ).toBe("ISSUER_CHANGED");
    expect(
      planCertificateUpdate(stored(), endpoint, obs(cert({ fingerprintSha256: "B", subject: "CN=evil" })), NOW).change?.classification,
    ).toBe("IDENTITY_CHANGED");
  });

  it("flags TLS_REMOVED once, keeping the last known certificate", () => {
    const plan = planCertificateUpdate(stored(), endpoint, { state: "TLS_ABSENT" }, NOW);
    expect(plan.action).toBe("write");
    expect(plan.change?.classification).toBe("TLS_REMOVED");
    expect(plan.change?.after).toBeNull();
    expect(plan.details.tlsAbsent).toBe(true);
    expect(plan.details.certificate?.fingerprintSha256).toBe("AA");
    expect(plan.details.changedAt).toBe(NOW);
    const again = planCertificateUpdate(plan.details, endpoint, { state: "TLS_ABSENT" }, "2026-12-18T00:00:00.000Z");
    expect(again.action).toBe("skip");
  });

  it("treats a certificate reappearing after TLS_REMOVED as a change", () => {
    const removed = planCertificateUpdate(stored(), endpoint, { state: "TLS_ABSENT" }, NOW).details;
    const plan = planCertificateUpdate(removed, endpoint, obs(cert()), "2026-12-18T00:00:00.000Z");
    expect(plan.action).toBe("write");
    expect(plan.change?.classification).toBe("RENEWED");
    expect(plan.details.tlsAbsent).toBe(false);
  });

  it("baselines TLS_ABSENT on first sighting without a change", () => {
    const plan = planCertificateUpdate(null, endpoint, { state: "TLS_ABSENT" }, NOW);
    expect(plan.action).toBe("write");
    expect(plan.change).toBeNull();
    expect(plan.details.tlsAbsent).toBe(true);
    expect(plan.details.certificate).toBeNull();
  });
});

// Spec 100 / ADR-137 Amendment — provider-declared certificates.
describe("planCertificateUpdate — NOT_DECLARED (spec 100)", () => {
  const notDeclared = { state: "NOT_DECLARED" as const };

  it("classifies CERTIFICATE_NOT_DECLARED against a stored certificate and keeps the previous summary", () => {
    const plan = planCertificateUpdate(stored(), endpoint, notDeclared, NOW);
    expect(plan.action).toBe("write");
    expect(plan.change?.classification).toBe("CERTIFICATE_NOT_DECLARED");
    expect(plan.change?.before?.fingerprintSha256).toBe("AA");
    expect(plan.change?.after).toBeNull();
    expect(plan.details.tlsAbsent).toBe(true);
    expect(plan.details.changedAt).toBe(NOW);
    expect(plan.details.previous?.classification).toBe("CERTIFICATE_NOT_DECLARED");
    expect(plan.details.previous?.fingerprintSha256).toBe("AA");
    expect(plan.details.certificate?.fingerprintSha256).toBe("AA");
  });

  it("skips a repeated NOT_DECLARED (already recorded)", () => {
    const already = stored({ tlsAbsent: true });
    expect(planCertificateUpdate(already, endpoint, notDeclared, NOW).action).toBe("skip");
  });

  it("skips with no baseline write when there is no stored record at all", () => {
    const plan = planCertificateUpdate(null, endpoint, notDeclared, NOW);
    expect(plan.action).toBe("skip");
    expect(plan.change).toBeNull();
  });

  it("skips when the stored record is only a pending (certificate-less) record", () => {
    const plan = planCertificateUpdate(stored({ certificate: null }), endpoint, notDeclared, NOW);
    expect(plan.action).toBe("skip");
    expect(plan.change).toBeNull();
  });

  it("treats a certificate declared again after NOT_DECLARED as a normal classified change", () => {
    const after = planCertificateUpdate(stored(), endpoint, notDeclared, NOW).details;
    const again = planCertificateUpdate(after, endpoint, obs(cert({ fingerprintSha256: "BB" })), NOW);
    expect(again.action).toBe("write");
    expect(again.change?.classification).toBe("RENEWED");
    expect(again.details.tlsAbsent).toBe(false);
  });

  it("still leaves a stored record untouched on UNAVAILABLE", () => {
    const plan = planCertificateUpdate(stored(), endpoint, { state: "UNAVAILABLE", reason: "CERT_UNREADABLE" }, NOW);
    expect(plan.action).toBe("skip");
  });
});

describe("readCertificateAssetDetails — NOT_DECLARED (spec 100)", () => {
  it("round-trips the NOT_DECLARED observation", () => {
    const r = readCertificateAssetDetails({
      endpoint: { instanceKey: "k", url: "https://x" },
      observation: { state: "NOT_DECLARED" },
    });
    expect(r.observation).toEqual({ state: "NOT_DECLARED" });
  });

  it("degrades an unknown state to UNAVAILABLE", () => {
    const r = readCertificateAssetDetails({ endpoint: {}, observation: { state: "SOMETHING_NEW" } });
    expect(r.observation.state).toBe("UNAVAILABLE");
  });
});

describe("certificate change labels (spec 100)", () => {
  it("labels the new classification", () => {
    expect(CERTIFICATE_CHANGE_LABELS.CERTIFICATE_NOT_DECLARED).toBe("Certificate no longer declared");
    expect(CERTIFICATE_CHANGE_CLASSIFICATIONS).toContain("CERTIFICATE_NOT_DECLARED");
  });
});
