import { describe, it, expect, afterEach } from "vitest";
import { createServer } from "node:net";
import {
  captureCertificate,
  fetchCertificate,
} from "../../src/monitoring/tls-certificate.js";
import {
  pem,
  startPlainServer,
  startTlsServer,
  type TlsFixture,
} from "../helpers/tls-fixture.js";

const open: TlsFixture[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((s) => s.close()));
});
const serve = async (name: string) => {
  const s = await startTlsServer(name);
  open.push(s);
  return s;
};
const signal = () => new AbortController().signal;
const target = (port: number) => ({ host: "127.0.0.1", port, servername: "localhost" });

describe("captureCertificate", () => {
  it("captures leaf details from a self-signed endpoint as untrusted", async () => {
    const s = await serve("self-a");
    const obs = await captureCertificate(target(s.port), signal());
    expect(obs.state).toBe("OBSERVED");
    if (obs.state !== "OBSERVED") return;
    const c = obs.certificate;
    expect(c.fingerprintSha256).toMatch(/^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/);
    expect(c.subject).toContain("CN=localhost");
    expect(c.issuer).toContain("CN=localhost");
    expect(c.sans).toEqual(expect.arrayContaining(["localhost", "127.0.0.1"]));
    expect(c.serialNumber).toBeTruthy();
    expect(new Date(c.notBefore).getTime()).toBeLessThan(Date.now());
    expect(new Date(c.notAfter).getTime()).toBeGreaterThan(Date.now());
    expect(c.keyType).toBe("ec");
    expect(c.keyBits).toBe(256);
    expect(c.signatureAlgorithm).toBeTruthy();
    expect(c.trusted).toBe(false);
    expect(c.authorizationError).toMatch(/SELF.SIGNED|DEPTH_ZERO/i);
  });

  it("records trusted:true when the chain verifies against a supplied CA, plus issuer summary", async () => {
    const s = await serve("ca-leaf");
    const obs = await captureCertificate(target(s.port), signal(), { ca: pem("ca.crt") });
    expect(obs.state).toBe("OBSERVED");
    if (obs.state !== "OBSERVED") return;
    expect(obs.certificate.trusted).toBe(true);
    expect(obs.certificate.authorizationError).toBeNull();
    expect(obs.certificate.issuer).toContain("CN=Componode Test CA");
  });

  it("captures an expired certificate with its authorization error", async () => {
    const s = await serve("expired");
    const obs = await captureCertificate(target(s.port), signal());
    expect(obs.state).toBe("OBSERVED");
    if (obs.state !== "OBSERVED") return;
    expect(obs.certificate.trusted).toBe(false);
    expect(new Date(obs.certificate.notAfter).getFullYear()).toBe(2020);
  });

  it("yields different fingerprints for different certificates", async () => {
    const a = await serve("self-a");
    const b = await serve("self-b");
    const oa = await captureCertificate(target(a.port), signal());
    const ob = await captureCertificate(target(b.port), signal());
    if (oa.state !== "OBSERVED" || ob.state !== "OBSERVED") throw new Error("expected observed");
    expect(oa.certificate.fingerprintSha256).not.toBe(ob.certificate.fingerprintSha256);
  });

  it("reports TLS_ABSENT when the peer speaks plain HTTP", async () => {
    const p = await startPlainServer();
    open.push(p);
    const obs = await captureCertificate(target(p.port), signal());
    expect(obs.state).toBe("TLS_ABSENT");
  });

  it("reports UNAVAILABLE when the port refuses connections", async () => {
    const probe = createServer();
    await new Promise<void>((r) => probe.listen(0, "127.0.0.1", r));
    const port = (probe.address() as { port: number }).port;
    await new Promise<void>((r) => probe.close(() => r()));
    const obs = await captureCertificate(target(port), signal());
    expect(obs.state).toBe("UNAVAILABLE");
  });

  it("reports UNAVAILABLE on timeout", async () => {
    const hang = createServer(() => undefined);
    await new Promise<void>((r) => hang.listen(0, "127.0.0.1", r));
    const port = (hang.address() as { port: number }).port;
    const obs = await captureCertificate(target(port), signal(), { timeoutMs: 150 });
    expect(obs).toEqual({ state: "UNAVAILABLE", reason: "TIMEOUT" });
    hang.close();
  });

  it("rethrows when the caller's signal is already aborted", async () => {
    const s = await serve("self-a");
    const ac = new AbortController();
    ac.abort();
    await expect(captureCertificate(target(s.port), ac.signal)).rejects.toThrow();
  });
});

describe("fetchCertificate (safety)", () => {
  it("never connects to non-https URLs", async () => {
    expect(await fetchCertificate("http://example.com", signal())).toEqual({
      state: "UNAVAILABLE",
      reason: "NOT_HTTPS",
    });
  });

  it("refuses loopback/private targets via the URL-safety guard", async () => {
    const s = await serve("self-a");
    expect(await fetchCertificate(`https://127.0.0.1:${s.port}`, signal())).toEqual({
      state: "UNAVAILABLE",
      reason: "URL_NOT_ALLOWED",
    });
    expect(await fetchCertificate("https://169.254.169.254", signal())).toMatchObject({
      state: "UNAVAILABLE",
      reason: "URL_NOT_ALLOWED",
    });
  });
});
