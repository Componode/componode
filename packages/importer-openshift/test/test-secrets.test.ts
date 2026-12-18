import { afterEach, describe, expect, it } from "vitest";
import { OpenshiftImporter } from "../src/importer.js";
import { json, pem, startCluster, type TestCluster } from "./helpers.js";

const TOKEN = "sha256~credential-test-token";
let cluster: TestCluster | null = null;
afterEach(async () => {
  await cluster?.close();
  cluster = null;
});

describe("OpenshiftImporter.testSecrets", () => {
  it("succeeds against a reachable cluster with the token and CA", async () => {
    cluster = await startCluster((_req, res) => json(res, 200, { major: "1" }));
    const result = await new OpenshiftImporter().testSecrets!(
      { token: TOKEN, caCert: pem("ca.crt") },
      { endpoint: cluster.endpoint },
    );
    expect(result).toEqual({ ok: true });
    expect(cluster.requests[0]).toMatchObject({ url: "/version", authorization: `Bearer ${TOKEN}` });
  });

  it("reports 401 without echoing secrets", async () => {
    cluster = await startCluster((_req, res) => json(res, 401, { message: `bad ${TOKEN}` }));
    const result = await new OpenshiftImporter().testSecrets!(
      { token: TOKEN, caCert: pem("ca.crt") },
      { endpoint: cluster.endpoint },
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Authentication failed (401): check the token");
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it("reports a TLS failure when the CA is missing, without a skip option", async () => {
    cluster = await startCluster((_req, res) => json(res, 200, {}));
    const result = await new OpenshiftImporter().testSecrets!({ token: TOKEN }, { endpoint: cluster.endpoint });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/TLS verification failed/);
  });

  it("reports missing inputs without making a request", async () => {
    expect(await new OpenshiftImporter().testSecrets!({ token: TOKEN }, {})).toMatchObject({ ok: false, error: expect.stringMatching(/endpoint/i) });
    expect(await new OpenshiftImporter().testSecrets!({}, { endpoint: "https://api.example.com:6443" })).toMatchObject({ ok: false, error: expect.stringMatching(/token/i) });
  });

  it("rejects an http endpoint", async () => {
    const result = await new OpenshiftImporter().testSecrets!({ token: TOKEN }, { endpoint: "http://api.example.com" });
    expect(result.ok).toBe(false);
  });

  it("rejects exactly one of the registry username and password without a network call", async () => {
    cluster = await startCluster((_req, res) => json(res, 200, {}));
    for (const secrets of [{ registryUsername: "u" }, { registryPassword: "CANARY-pw" }]) {
      const result = await new OpenshiftImporter().testSecrets!({ token: TOKEN, caCert: pem("ca.crt"), ...secrets }, { endpoint: cluster.endpoint });
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/registry username and password/i);
      expect(JSON.stringify(result)).not.toContain("CANARY-pw");
    }
    expect(cluster.requests).toHaveLength(0);
  });

  it("accepts both registry fields (probe is unchanged)", async () => {
    cluster = await startCluster((_req, res) => json(res, 200, {}));
    const result = await new OpenshiftImporter().testSecrets!(
      { token: TOKEN, caCert: pem("ca.crt"), registryUsername: "u", registryPassword: "p" },
      { endpoint: cluster.endpoint },
    );
    expect(result).toEqual({ ok: true });
  });
});
