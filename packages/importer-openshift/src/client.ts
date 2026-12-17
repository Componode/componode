import type { IncomingMessage } from "node:http";
import { Agent, request } from "node:https";

// Read-only OpenShift/Kubernetes REST client (ADR-138, Amendment 1).
//
// Security posture — every rule here is covered by test/client.test.ts:
//  - TLS verification is always on (`rejectUnauthorized` is never set); a
//    supplied CA bundle REPLACES system trust, like kubectl's
//    certificate-authority. There is no skip-verify path.
//  - Redirects are never followed: a 3xx is an error, so the token can only
//    ever reach the configured host.
//  - Errors carry the kind, a status class and the host — never the token,
//    the request path/query, or any response body.
//  - Bounded: per-request timeout, per-response size cap, run-wide budget.

export const DEFAULT_PAGE_SIZE = 500;
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;
export const DEFAULT_REQUEST_BUDGET = 20_000;
/** Hard cap on objects accumulated for one list, so a hostile or huge cluster cannot exhaust memory. */
export const MAX_LIST_ITEMS = 100_000;

/** HTTP-level failure. Never carries a response body. */
export class ClusterRequestError extends Error {
  readonly status: number;
  readonly kind: string;
  constructor(status: number, kind: string, message?: string) {
    super(message ?? `request failed (${status}) for ${kind}`);
    this.name = "ClusterRequestError";
    this.status = status;
    this.kind = kind;
  }
}

export interface OpenshiftClientOptions {
  endpoint: string;
  token: string;
  caCert?: string;
  signal: AbortSignal;
  timeoutMs?: number;
  maxBytes?: number;
  budget?: number;
  pageSize?: number;
}

/**
 * Duck-typed so it holds across duplicated module instances (bundled agent,
 * test module resets) where `instanceof` would silently fail.
 */
export function isClusterRequestError(err: unknown): err is ClusterRequestError {
  return (
    err instanceof Error &&
    err.name === "ClusterRequestError" &&
    typeof (err as { status?: unknown }).status === "number"
  );
}

const TLS_ERROR = /^(CERT_|DEPTH_ZERO|UNABLE_TO_|SELF_SIGNED|ERR_TLS_|HOSTNAME_MISMATCH|ERR_SSL)/;

export class OpenshiftClient {
  private readonly host: string;
  private readonly port: number;
  private readonly agent: Agent;
  private readonly timeoutMs: number;
  private readonly maxBytes: number;
  private readonly pageSize: number;
  private remaining: number;

  constructor(private readonly opts: OpenshiftClientOptions) {
    const url = new URL(opts.endpoint);
    if (url.protocol !== "https:") {
      throw new Error("endpoint must be an https:// URL");
    }
    // URL keeps IPv6 literals bracketed; https.request wants them bare.
    this.host = url.hostname.replace(/^\[(.*)\]$/, "$1");
    this.port = url.port ? Number(url.port) : 443;
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
    this.pageSize = opts.pageSize ?? DEFAULT_PAGE_SIZE;
    this.remaining = opts.budget ?? DEFAULT_REQUEST_BUDGET;
    this.agent = new Agent({
      keepAlive: true,
      maxSockets: 8,
      ...(opts.caCert ? { ca: opts.caCert } : {}),
    });
  }

  /** Releases pooled sockets. Call in a `finally` at the end of a run. */
  close(): void {
    this.agent.destroy();
  }

  /** GET one JSON document. `kind` labels errors; it is never sent. */
  async get(path: string, kind: string): Promise<unknown> {
    if (this.opts.signal.aborted) throw new Error("aborted");
    if (this.remaining <= 0) throw new Error("request budget exceeded");
    this.remaining -= 1;
    return this.send(path, kind);
  }

  /** GET every page of a list; fails rather than return a partial list. */
  async list(path: string, kind: string): Promise<unknown[]> {
    const items: unknown[] = [];
    let cont: string | undefined;
    for (let page = 0; ; page += 1) {
      const query = new URLSearchParams({ limit: String(this.pageSize) });
      if (cont) query.set("continue", cont);
      let body: unknown;
      try {
        body = await this.get(`${path}?${query.toString()}`, kind);
      } catch (err) {
        // A failure after the first page means we hold a partial list: an
        // expired continue token must never look like a complete inventory.
        if (page > 0 && isClusterRequestError(err)) {
          throw new Error(`incomplete list for ${kind}`);
        }
        throw err;
      }
      const doc = body as { items?: unknown; metadata?: { continue?: unknown } } | null;
      if (!doc || !Array.isArray(doc.items)) {
        throw new Error(`incomplete list for ${kind}`);
      }
      if (items.length + doc.items.length > MAX_LIST_ITEMS) {
        throw new Error(`list for ${kind} exceeds ${MAX_LIST_ITEMS} objects`);
      }
      for (const item of doc.items) items.push(item);
      const next = doc.metadata?.continue;
      if (typeof next === "string" && next !== "") cont = next;
      else return items;
    }
  }

  private send(path: string, kind: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.opts.signal.removeEventListener("abort", onAbort);
        fn();
      };

      const req = request(
        {
          host: this.host,
          port: this.port,
          path,
          method: "GET",
          agent: this.agent,
          headers: {
            authorization: `Bearer ${this.opts.token}`,
            accept: "application/json",
            "user-agent": "componode-importer-openshift",
          },
        },
        (res: IncomingMessage) => {
          const status = res.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            // Drain and discard the body — it is never read or surfaced.
            res.resume();
            const message =
              status >= 300 && status < 400
                ? `unexpected redirect (${status}) for ${kind}`
                : undefined;
            finish(() => reject(new ClusterRequestError(status, kind, message)));
            req.destroy();
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > this.maxBytes) {
              finish(() => reject(new Error(`response too large for ${kind}`)));
              req.destroy();
              return;
            }
            chunks.push(chunk);
          });
          res.on("end", () => {
            try {
              const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
              finish(() => resolve(parsed));
            } catch {
              finish(() => reject(new Error(`invalid JSON response for ${kind}`)));
            }
          });
          res.on("error", () =>
            finish(() => reject(new Error(`connection failed (RESPONSE) to ${this.host}`))),
          );
        },
      );

      const onAbort = () => {
        finish(() => reject(new Error("aborted")));
        req.destroy();
      };
      this.opts.signal.addEventListener("abort", onAbort, { once: true });

      timer = setTimeout(() => {
        finish(() => reject(new Error(`request timed out for ${kind}`)));
        req.destroy();
      }, this.timeoutMs);

      req.on("error", (err: NodeJS.ErrnoException) => {
        const code = err.code ?? "";
        finish(() =>
          reject(
            new Error(
              TLS_ERROR.test(code)
                ? `TLS verification failed for ${this.host}`
                : `connection failed (${code || "ERROR"}) to ${this.host}`,
            ),
          ),
        );
      });
      req.end();
    });
  }
}
