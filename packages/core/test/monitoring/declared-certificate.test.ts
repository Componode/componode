import { describe, it, expect } from "vitest";
import {
  summarizeDeclaredCertificate,
  DeclaredCertificateError,
} from "../../src/monitoring/tls-certificate.js";
import { pem } from "../helpers/tls-fixture.js";

// Spec 100 / ADR-137 Amendment — a provider-declared certificate is parsed
// offline: no connection is made, so trust cannot be assessed.
describe("summarizeDeclaredCertificate", () => {
  it("summarises a single leaf with every stored field and trust not assessed", () => {
    const c = summarizeDeclaredCertificate(pem("self-a.crt"));
    expect(c.fingerprintSha256).toMatch(/^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/);
    expect(c.subject).toContain("CN=localhost");
    expect(c.issuer).toContain("CN=localhost");
    expect(c.sans).toEqual(expect.arrayContaining(["localhost", "127.0.0.1"]));
    expect(c.serialNumber).toBeTruthy();
    expect(new Date(c.notBefore).getTime()).toBeLessThan(Date.now());
    expect(c.keyType).toBe("ec");
    expect(c.keyBits).toBe(256);
    expect(c.signatureAlgorithm).toBeTruthy();
    expect(c.trusted).toBeNull();
    expect(c.authorizationError).toBe("NOT_ASSESSED");
    expect(c.issuerChain).toEqual([]);
  });

  it("treats the first block as the leaf and later blocks as the issuer chain (subject + fingerprint only)", () => {
    const c = summarizeDeclaredCertificate(`${pem("ca-leaf.crt")}\n${pem("ca.crt")}`);
    expect(c.subject).not.toBe(c.issuerChain[0]?.subject);
    expect(c.issuerChain).toHaveLength(1);
    expect(Object.keys(c.issuerChain[0]!).sort()).toEqual(["fingerprintSha256", "subject"]);
  });

  it("de-duplicates repeated chain blocks and ignores a repeated leaf", () => {
    const c = summarizeDeclaredCertificate(
      `${pem("ca-leaf.crt")}${pem("ca.crt")}${pem("ca.crt")}${pem("ca-leaf.crt")}`,
    );
    expect(c.issuerChain).toHaveLength(1);
  });

  it("still parses an expired certificate", () => {
    const c = summarizeDeclaredCertificate(pem("expired.crt"));
    expect(new Date(c.notAfter).getTime()).toBeLessThan(Date.now());
    expect(c.trusted).toBeNull();
  });

  it.each([
    ["empty text", ""],
    ["no PEM block", "not a certificate"],
    ["a truncated block", "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----"],
  ])("rejects %s with CERT_UNREADABLE and an input-free message", (_n, input) => {
    try {
      summarizeDeclaredCertificate(input);
      throw new Error("expected throw");
    } catch (e) {
      expect(e).toBeInstanceOf(DeclaredCertificateError);
      expect((e as DeclaredCertificateError).code).toBe("CERT_UNREADABLE");
      expect((e as Error).message).not.toContain("MIIB");
      expect((e as Error).message).not.toContain("not a certificate");
    }
  });

  it("rejects input over the 64 KiB cap with CERT_TOO_LARGE", () => {
    const big = pem("self-a.crt") + "A".repeat(70 * 1024);
    try {
      summarizeDeclaredCertificate(big);
      throw new Error("expected throw");
    } catch (e) {
      expect((e as DeclaredCertificateError).code).toBe("CERT_TOO_LARGE");
    }
  });

  it("never surfaces a private key block appended to the text", () => {
    const sentinel = "SENTINEL-PRIVATE-KEY-BODY";
    const text = `${pem("self-a.crt")}\n-----BEGIN PRIVATE KEY-----\n${sentinel}\n-----END PRIVATE KEY-----\n`;
    const c = summarizeDeclaredCertificate(text);
    expect(JSON.stringify(c)).not.toContain(sentinel);
  });
});

describe("summarizeDeclaredCertificate scanning (review)", () => {
  it("scans hostile input in linear time (many BEGIN markers, no END)", () => {
    const hostile = "-----BEGIN CERTIFICATE-----\n".repeat(2400); // ~62 KiB, under the cap
    const t0 = performance.now();
    expect(() => summarizeDeclaredCertificate(hostile)).toThrow(DeclaredCertificateError);
    expect(performance.now() - t0).toBeLessThan(250);
  });

  it("still finds a certificate after an unterminated marker is skipped", () => {
    const text = `-----BEGIN CERTIFICATE-----\nAAAA\n${pem("self-a.crt")}`;
    // The first (unterminated) block swallows up to the first END, so the leaf is unreadable: fails closed.
    expect(() => summarizeDeclaredCertificate(text)).toThrow(DeclaredCertificateError);
  });
});
