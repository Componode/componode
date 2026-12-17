import { describe, it, expect } from "vitest";
import {
  classifyCertificateChange,
  type CertificateSummary,
} from "../../src/monitoring/certificate.js";

const base: CertificateSummary = {
  fingerprintSha256: "AA",
  subject: "CN=shop.example.com",
  issuer: "CN=Good CA",
  sans: ["shop.example.com", "www.shop.example.com"],
  serialNumber: "01",
  notBefore: "2026-01-01T00:00:00.000Z",
  notAfter: "2026-04-01T00:00:00.000Z",
  keyType: "ec",
  keyBits: 256,
  signatureAlgorithm: "ecdsa-with-SHA256",
  trusted: true,
  authorizationError: null,
  issuerChain: [],
};

describe("classifyCertificateChange", () => {
  it("RENEWED when subject, SANs and issuer match but fingerprint/dates differ", () => {
    const next = { ...base, fingerprintSha256: "BB", notAfter: "2026-07-01T00:00:00.000Z" };
    expect(classifyCertificateChange(base, next)).toBe("RENEWED");
  });

  it("RENEWED ignores SAN ordering", () => {
    const next = { ...base, fingerprintSha256: "BB", sans: [...base.sans].reverse() };
    expect(classifyCertificateChange(base, next)).toBe("RENEWED");
  });

  it("ISSUER_CHANGED when only the issuer differs", () => {
    const next = { ...base, fingerprintSha256: "BB", issuer: "CN=Other CA" };
    expect(classifyCertificateChange(base, next)).toBe("ISSUER_CHANGED");
  });

  it("IDENTITY_CHANGED when the subject differs", () => {
    const next = { ...base, fingerprintSha256: "BB", subject: "CN=evil.example.com" };
    expect(classifyCertificateChange(base, next)).toBe("IDENTITY_CHANGED");
  });

  it("IDENTITY_CHANGED when the SAN set differs", () => {
    const next = { ...base, fingerprintSha256: "BB", sans: ["shop.example.com"] };
    expect(classifyCertificateChange(base, next)).toBe("IDENTITY_CHANGED");
  });

  it("identity change outranks issuer change", () => {
    const next = { ...base, fingerprintSha256: "BB", subject: "CN=x", issuer: "CN=y" };
    expect(classifyCertificateChange(base, next)).toBe("IDENTITY_CHANGED");
  });

  it("TLS_REMOVED when the new certificate is absent", () => {
    expect(classifyCertificateChange(base, null)).toBe("TLS_REMOVED");
  });
});
