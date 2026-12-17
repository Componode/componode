import { afterEach, describe, expect, it } from "vitest";
import { OpenshiftClient, ClusterRequestError } from "../src/client.js";
import { json, pem, startCluster, type TestCluster } from "./helpers.js";

const TOKEN = "sha256~super-secret-token-value";
let cluster: TestCluster | null = null;
const clients: OpenshiftClient[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await cluster?.close();
  cluster = null;
});

function client(c: TestCluster, over: Record<string, unknown> = {}) {
  const created = new OpenshiftClient({
    endpoint: c.endpoint,
    token: TOKEN,
    caCert: pem("ca.crt"),
    signal: new AbortController().signal,
    ...over,
  });
  clients.push(created);
  return created;
}

describe("OpenshiftClient", () => {
  it("sends the bearer token only to the configured host and trusts a supplied CA", async () => {
    cluster = await startCluster((_req, res) => json(res, 200, { ok: true }));
    const out = await client(cluster).get("/version", "version");
    expect(out).toEqual({ ok: true });
    expect(cluster.requests[0]?.authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("fails closed on an untrusted certificate — no fallback", async () => {
    cluster = await startCluster((_req, res) => json(res, 200, {}), "self-a");
    await expect(client(cluster).get("/version", "version")).rejects.toThrow(/TLS verification failed/);
    // The server never saw a request: the handshake was refused.
    expect(cluster.requests).toHaveLength(0);
  });

  it("fails when no CA is supplied and the cluster uses a private CA", async () => {
    cluster = await startCluster((_req, res) => json(res, 200, {}));
    await expect(
      client(cluster, { caCert: undefined }).get("/version", "version"),
    ).rejects.toThrow(/TLS verification failed/);
  });

  it("never follows a redirect", async () => {
    cluster = await startCluster((_req, res) => {
      res.writeHead(302, { location: "https://evil.example.com/steal" });
      res.end();
    });
    const err = await client(cluster).get("/version", "version").catch((e) => e);
    expect(err).toBeInstanceOf(ClusterRequestError);
    expect((err as ClusterRequestError).status).toBe(302);
    expect(cluster.requests).toHaveLength(1);
  });

  it("pages with limit=500 and continue until exhausted", async () => {
    cluster = await startCluster((req, res) => {
      const url = new URL(req.url ?? "", "https://x");
      const cont = url.searchParams.get("continue");
      expect(url.searchParams.get("limit")).toBe("500");
      if (!cont) json(res, 200, { metadata: { continue: "t1" }, items: [{ n: 1 }, { n: 2 }] });
      else if (cont === "t1") json(res, 200, { metadata: { continue: "t2" }, items: [{ n: 3 }] });
      else json(res, 200, { metadata: {}, items: [{ n: 4 }] });
    });
    const items = await client(cluster).list("/apis/apps/v1/namespaces/p/deployments", "deployments");
    expect(items).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4 }]);
    expect(cluster.requests).toHaveLength(3);
  });

  it("fails with 'incomplete list' when a continue token has expired (410)", async () => {
    let n = 0;
    cluster = await startCluster((_req, res) => {
      n += 1;
      if (n === 1) json(res, 200, { metadata: { continue: "t1" }, items: [{ n: 1 }] });
      else json(res, 410, { message: "too old resource version: secret-body-marker" });
    });
    const err = await client(cluster).list("/x", "routes").catch((e) => e);
    expect(String(err.message)).toBe("incomplete list for routes");
    expect(String(err.message)).not.toContain("secret-body-marker");
  });

  it("fails when a page is not a list", async () => {
    cluster = await startCluster((_req, res) => json(res, 200, { metadata: {} }));
    await expect(client(cluster).list("/x", "routes")).rejects.toThrow(/incomplete list for routes/);
  });

  it("surfaces HTTP status without the response body or token", async () => {
    cluster = await startCluster((_req, res) =>
      json(res, 403, { message: `forbidden for ${TOKEN} body-marker` }),
    );
    const err = (await client(cluster).get("/x", "projects").catch((e) => e)) as ClusterRequestError;
    expect(err).toBeInstanceOf(ClusterRequestError);
    expect(err.status).toBe(403);
    expect(err.kind).toBe("projects");
    expect(JSON.stringify({ m: err.message, s: err.stack })).not.toContain(TOKEN);
    expect(err.message).not.toContain("body-marker");
  });

  it("aborts on AbortSignal", async () => {
    cluster = await startCluster(() => {
      /* never respond */
    });
    const ac = new AbortController();
    const p = client(cluster, { signal: ac.signal }).get("/x", "projects");
    setTimeout(() => ac.abort(), 50);
    await expect(p).rejects.toThrow(/aborted/);
  });

  it("enforces the per-request timeout", async () => {
    cluster = await startCluster(() => {
      /* never respond */
    });
    await expect(
      client(cluster, { timeoutMs: 100 }).get("/x", "projects"),
    ).rejects.toThrow(/timed out/);
  });

  it("enforces the response size cap", async () => {
    cluster = await startCluster((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ items: ["x".repeat(2048)] }));
    });
    await expect(
      client(cluster, { maxBytes: 1024 }).get("/x", "projects"),
    ).rejects.toThrow(/response too large for projects/);
  });

  it("enforces the run request budget", async () => {
    cluster = await startCluster((_req, res) => json(res, 200, {}));
    const c = client(cluster, { budget: 2 });
    await c.get("/a", "a");
    await c.get("/b", "b");
    await expect(c.get("/c", "c")).rejects.toThrow(/request budget exceeded/);
    expect(cluster.requests).toHaveLength(2);
  });

  it("reports connection failures without echoing the URL path", async () => {
    const c = new OpenshiftClient({
      endpoint: "https://127.0.0.1:1",
      token: TOKEN,
      signal: new AbortController().signal,
    });
    clients.push(c);
    const err = await c.get("/secret/path?token=abc", "projects").catch((e) => e);
    expect(String(err.message)).toMatch(/connection failed \(ECONNREFUSED\)/);
    expect(String(err.message)).not.toContain("secret/path");
    expect(String(err.message)).not.toContain(TOKEN);
  });
});

describe("OpenshiftClient list bounds", () => {
  it("fails a list that exceeds the object cap instead of accumulating it", async () => {
    const { MAX_LIST_ITEMS } = await import("../src/client.js");
    cluster = await startCluster((_req, res) =>
      json(res, 200, { items: new Array(MAX_LIST_ITEMS + 1).fill({}), metadata: {} }),
    );
    await expect(client(cluster).list("/api/v1/namespaces", "namespaces")).rejects.toThrow(/exceeds \d+ objects/);
  });
});
