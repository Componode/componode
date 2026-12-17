import { afterEach, describe, expect, it } from "vitest";
import { NOOP_LOGGER, type DiscoveredAsset, type ImporterContext, type Logger } from "@componode/core";
import { OpenshiftClient, ClusterRequestError } from "../src/client.js";
import { OpenshiftImporter } from "../src/importer.js";
import { json, pem, startCluster, type Handler, type TestCluster } from "./helpers.js";

// Spec 097 T025 — across every failure path, nothing secret may reach a log
// line, an error, or a yielded asset: not the token, not the CA PEM, not a
// response body, not URL userinfo.

const TOKEN = "sha256~REDACTION-TOKEN-0123456789";
const BODY = "RESPONSE-BODY-MARKER-9f3a";
const CA = pem("ca.crt");
const SECRETS = [TOKEN, BODY, "user:pass@", CA.split("\n")[1] ?? "CA-LINE"];

let cluster: TestCluster | null = null;
afterEach(async () => {
  await cluster?.close();
  cluster = null;
});

interface Captured {
  logs: string[];
  assets: DiscoveredAsset[];
  error?: Error;
}

async function run(
  handler: Handler,
  opts: { cert?: "ca-leaf" | "self-a"; caCert?: string | undefined; timeoutMs?: number; budget?: number; maxBytes?: number } = {},
): Promise<Captured> {
  cluster = await startCluster(handler, opts.cert ?? "ca-leaf");
  const logs: string[] = [];
  const logger: Logger = {
    ...NOOP_LOGGER,
    debug: (m, d) => void logs.push(JSON.stringify([m, d])),
    info: (m, d) => void logs.push(JSON.stringify([m, d])),
    warn: (m, d) => void logs.push(JSON.stringify([m, d])),
    error: (m, d) => void logs.push(JSON.stringify([m, d])),
    child: () => logger,
  };
  const context: ImporterContext = {
    runId: "r",
    logger,
    signal: new AbortController().signal,
    reportPhase: (p) => void logs.push(p),
    reportSourceIdentity: async (i) => void logs.push(JSON.stringify(i)),
    resolveTarget: () => undefined,
  };
  const importer = new OpenshiftImporter(
    (cfg, secrets, signal) =>
      new OpenshiftClient({
        endpoint: cfg.endpoint,
        token: secrets.token as string,
        caCert: opts.caCert === undefined && "caCert" in opts ? undefined : (opts.caCert ?? CA),
        signal,
        timeoutMs: opts.timeoutMs,
        budget: opts.budget,
        maxBytes: opts.maxBytes,
      }),
  );
  const out: Captured = { logs, assets: [] };
  try {
    for await (const a of importer.run({ endpoint: cluster.endpoint }, { token: TOKEN, caCert: CA }, context)) {
      out.assets.push(a);
    }
  } catch (err) {
    out.error = err as Error;
  }
  return out;
}

function expectClean(c: Captured) {
  const haystack = JSON.stringify({
    logs: c.logs,
    assets: c.assets,
    message: c.error?.message,
    stack: c.error?.stack?.split("\n").filter((l) => !l.includes("node_modules") && !l.includes("file:///")),
    name: c.error?.name,
    ownProps: c.error ? Object.getOwnPropertyNames(c.error).map((k) => (c.error as never)[k]) : [],
  });
  for (const secret of SECRETS) expect(haystack).not.toContain(secret);
}

const withBody = (status: number): Handler => (_req, res) => json(res, status, { message: `${BODY} ${TOKEN}` });

describe("secret redaction across failure paths", () => {
  it("401 on cluster version", async () => {
    const c = await run(withBody(401));
    expect(c.error).toBeInstanceOf(ClusterRequestError);
    expectClean(c);
  });

  it("403 on an inventory kind (projects)", async () => {
    const c = await run((req, res) => {
      if (req.url?.includes("clusterversions") || req.url?.includes("infrastructures")) return json(res, 404, {});
      return json(res, 403, { message: `${BODY} ${TOKEN}` });
    });
    expect(c.error?.message).toBe("forbidden: cannot list projects in cluster");
    expectClean(c);
  });

  it("404 everywhere", async () => {
    const c = await run((_req, res) => json(res, 404, { message: BODY }));
    expectClean(c);
  });

  it("TLS verification failure (untrusted certificate)", async () => {
    const c = await run((_req, res) => json(res, 200, {}), { cert: "self-a" });
    expect(c.error?.message).toMatch(/TLS verification failed/);
    expectClean(c);
  });

  it("redirect to an attacker host", async () => {
    const c = await run((_req, res) => {
      res.writeHead(307, { location: `https://user:pass@evil.example.com/${BODY}` });
      res.end();
    });
    expect(c.error?.message).toMatch(/unexpected redirect \(307\)/);
    expectClean(c);
  });

  it("timeout", async () => {
    const c = await run(() => undefined, { timeoutMs: 100 });
    expect(c.error?.message).toMatch(/timed out/);
    expectClean(c);
  });

  it("request budget exhausted", async () => {
    const c = await run((_req, res) => json(res, 200, { items: [], metadata: {} }), { budget: 1 });
    expect(c.error?.message).toBe("request budget exceeded");
    expectClean(c);
  });

  it("oversized response", async () => {
    const c = await run((_req, res) => json(res, 200, { pad: BODY.repeat(500) }), { maxBytes: 512 });
    expect(c.error?.message).toMatch(/response too large/);
    expectClean(c);
  });

  it("incomplete list (continue token expired)", async () => {
    let projectCalls = 0;
    const c = await run((req, res) => {
      if (req.url?.includes("clusterversions") || req.url?.includes("infrastructures")) return json(res, 404, {});
      projectCalls += 1;
      return projectCalls === 1
        ? json(res, 200, { metadata: { continue: "tok" }, items: [{ metadata: { name: "a" } }] })
        : json(res, 410, { message: BODY });
    });
    expect(c.error?.message).toBe("incomplete list for projects");
    expectClean(c);
  });

  it("successful run leaves no credential in any asset or log", async () => {
    const c = await run((req, res) => {
      const url = req.url ?? "";
      if (url.includes("clusterversions")) return json(res, 200, { spec: { clusterID: "cid" } });
      if (url.includes("infrastructures")) return json(res, 404, {});
      if (url.includes("/projects")) return json(res, 200, { items: [{ metadata: { name: "shop" } }], metadata: {} });
      return json(res, 200, { items: [], metadata: {} });
    });
    expect(c.error).toBeUndefined();
    expect(c.assets.length).toBeGreaterThan(0);
    expectClean(c);
  });
});
