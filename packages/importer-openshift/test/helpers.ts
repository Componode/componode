import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:https";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

// Throwaway test-only keys shared with core's TLS fixtures (spec 096).
const dir = fileURLToPath(new URL("../../core/test/fixtures/tls/", import.meta.url));
export const pem = (name: string): string => readFileSync(`${dir}${name}`, "utf8");

export type Handler = (req: IncomingMessage, res: ServerResponse) => void;

export interface TestCluster {
  endpoint: string;
  port: number;
  requests: { method?: string; url?: string; authorization?: string }[];
  close(): Promise<void>;
}

/** Local HTTPS server presenting `<cert>.crt`/`<cert>.key` on 127.0.0.1. */
export async function startCluster(
  handler: Handler,
  cert: "ca-leaf" | "self-a" | "expired" = "ca-leaf",
): Promise<TestCluster> {
  const requests: TestCluster["requests"] = [];
  const server = createServer(
    { key: pem(`${cert}.key`), cert: pem(`${cert}.crt`) },
    (req, res) => {
      requests.push({
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization,
      });
      handler(req, res);
    },
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    endpoint: `https://127.0.0.1:${port}`,
    port,
    requests,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

export const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
