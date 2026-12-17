import { readFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { createServer, type Server } from "node:tls";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../fixtures/tls/", import.meta.url));

export const pem = (name: string): string => readFileSync(`${dir}${name}`, "utf8");

export interface TlsFixture {
  port: number;
  close(): Promise<void>;
}

/** Local TLS server presenting `<name>.crt`/`<name>.key` (throwaway test keys). */
export async function startTlsServer(name: string): Promise<TlsFixture> {
  const server: Server = createServer(
    { key: pem(`${name}.key`), cert: pem(`${name}.crt`) },
    (socket) => {
      socket.on("error", () => undefined);
      socket.end();
    },
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

/** Plain-HTTP server — a TLS client handshake against it fails (TLS_ABSENT). */
export async function startPlainServer(): Promise<TlsFixture> {
  const server = createHttpServer((_req, res) => res.end("hello"));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
