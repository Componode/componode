import { X509Certificate } from "node:crypto";
import { isIP } from "node:net";
import tls from "node:tls";
import { urlSafetyError } from "../validation/url-safety.js";
import type {
  CertificateObservation,
  CertificateSummary,
} from "./certificate.js";
import { ENDPOINT_PROBE_TIMEOUT_MS } from "./probe.js";

/**
 * TLS certificate capture for the Web/API importers (ADR-137).
 *
 * The handshake runs with verification DISABLED so expired, self-signed and
 * otherwise untrusted certificates can still be inventoried; the verification
 * outcome is recorded (`trusted`/`authorizationError`) instead. Only this
 * handshake is unverified — HTTP discovery and URL Check probes keep normal
 * verification. No application data is ever sent: the socket is destroyed as
 * soon as the certificate is read.
 */

export interface CaptureTarget {
  host: string;
  port: number;
  /** SNI name; omitted for IP literals. */
  servername?: string;
}

export interface CaptureOptions {
  timeoutMs?: number;
  /** Extra trust anchor used only to compute `trusted` (tests/private CAs). */
  ca?: string | Buffer;
}

// ---- minimal DER walk to read the certificate signature algorithm --------
const SIG_OIDS: Record<string, string> = {
  "1.2.840.10045.4.3.2": "ecdsa-with-SHA256",
  "1.2.840.10045.4.3.3": "ecdsa-with-SHA384",
  "1.2.840.10045.4.3.4": "ecdsa-with-SHA512",
  "1.2.840.113549.1.1.11": "sha256WithRSAEncryption",
  "1.2.840.113549.1.1.12": "sha384WithRSAEncryption",
  "1.2.840.113549.1.1.13": "sha512WithRSAEncryption",
  "1.2.840.113549.1.1.10": "rsassaPss",
  "1.3.101.112": "Ed25519",
};

function readLen(buf: Buffer, off: number): { len: number; next: number } {
  const first = buf[off]!;
  if (first < 0x80) return { len: first, next: off + 1 };
  const n = first & 0x7f;
  let len = 0;
  for (let i = 0; i < n; i++) len = (len << 8) | buf[off + 1 + i]!;
  return { len, next: off + 1 + n };
}

function signatureAlgorithmOf(der: Buffer): string {
  try {
    // Certificate ::= SEQ { tbsCertificate SEQ, signatureAlgorithm SEQ, ... }
    let p = readLen(der, 1).next; // inside outer SEQ
    const tbs = readLen(der, p + 1);
    p = tbs.next + tbs.len; // after tbsCertificate
    const alg = readLen(der, p + 1);
    // first element of AlgorithmIdentifier is the OID (tag 0x06)
    const oid = readLen(der, alg.next + 1);
    const bytes = der.subarray(oid.next, oid.next + oid.len);
    const parts: number[] = [Math.floor(bytes[0]! / 40), bytes[0]! % 40];
    let v = 0;
    for (let i = 1; i < bytes.length; i++) {
      v = (v << 7) | (bytes[i]! & 0x7f);
      if (!(bytes[i]! & 0x80)) {
        parts.push(v);
        v = 0;
      }
    }
    const dotted = parts.join(".");
    return SIG_OIDS[dotted] ?? dotted;
  } catch {
    return "unknown";
  }
}

function parseSans(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/,\s*/)
    .map((e) => e.replace(/^(DNS:|IP Address:)/, "").trim().replace(/^"|"$/g, ""))
    .filter((e) => e.length > 0);
}

function dn(x: string): string {
  return x.split("\n").join(", ");
}

function summarize(
  leaf: X509Certificate,
  chain: X509Certificate[],
  trusted: boolean | null,
  authorizationError: string | null,
): CertificateSummary {
  const key = leaf.publicKey;
  const details = key.asymmetricKeyDetails;
  const curveBits: Record<string, number> = {
    prime256v1: 256,
    secp256r1: 256,
    secp384r1: 384,
    secp521r1: 521,
  };
  const keyBits =
    details?.modulusLength ??
    (details?.namedCurve ? (curveBits[details.namedCurve] ?? null) : null);
  return {
    fingerprintSha256: leaf.fingerprint256,
    subject: dn(leaf.subject),
    issuer: dn(leaf.issuer),
    sans: parseSans(leaf.subjectAltName),
    serialNumber: leaf.serialNumber,
    notBefore: new Date(leaf.validFrom).toISOString(),
    notAfter: new Date(leaf.validTo).toISOString(),
    keyType: key.asymmetricKeyType ?? "unknown",
    keyBits,
    signatureAlgorithm: signatureAlgorithmOf(leaf.raw),
    trusted,
    authorizationError,
    issuerChain: chain.map((c) => ({
      subject: dn(c.subject),
      fingerprintSha256: c.fingerprint256,
    })),
  };
}

/** Walks the peer's issuer chain (excluding the leaf), de-duplicated. */
function issuerChainOf(socket: tls.TLSSocket): X509Certificate[] {
  const out: X509Certificate[] = [];
  const seen = new Set<string>();
  let cur = socket.getPeerCertificate(true);
  const leafFp = cur?.fingerprint256;
  if (leafFp) seen.add(leafFp);
  while (cur?.issuerCertificate && cur.issuerCertificate.fingerprint256 && !seen.has(cur.issuerCertificate.fingerprint256)) {
    cur = cur.issuerCertificate;
    seen.add(cur.fingerprint256);
    if (cur.raw) out.push(new X509Certificate(cur.raw));
  }
  return out;
}

const NOT_TLS_CODES = new Set([
  "ERR_SSL_WRONG_VERSION_NUMBER",
  "ERR_SSL_PACKET_LENGTH_TOO_LONG",
  "ERR_SSL_HTTP_REQUEST",
  "ERR_SSL_UNKNOWN_PROTOCOL",
]);

/**
 * Handshake with `target` and report the leaf certificate. Performs NO URL
 * safety check — use {@link fetchCertificate} for importer input. Rethrows
 * only when the caller's `signal` aborts; every other failure is an
 * observation (`UNAVAILABLE`/`TLS_ABSENT`).
 */
export function captureCertificate(
  target: CaptureTarget,
  signal: AbortSignal,
  options: CaptureOptions = {},
): Promise<CertificateObservation> {
  const timeoutMs = options.timeoutMs ?? ENDPOINT_PROBE_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new Error("aborted"));
      return;
    }
    let settled = false;
    const socket = tls.connect({
      host: target.host,
      port: target.port,
      servername:
        target.servername && isIP(target.servername) === 0 ? target.servername : undefined,
      rejectUnauthorized: false,
      ...(options.ca ? { ca: options.ca } : {}),
    });

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      socket.destroy();
      fn();
    };
    const onAbort = () => finish(() => reject(signal.reason ?? new Error("aborted")));
    const timer = setTimeout(
      () => finish(() => resolve({ state: "UNAVAILABLE", reason: "TIMEOUT" })),
      timeoutMs,
    );
    signal.addEventListener("abort", onAbort, { once: true });

    socket.once("secureConnect", () => {
      // Read everything BEFORE finish() — it destroys the socket.
      let observation: CertificateObservation;
      try {
        const leaf = socket.getPeerX509Certificate();
        if (!leaf) {
          observation = { state: "UNAVAILABLE", reason: "NO_PEER_CERTIFICATE" };
        } else {
          const err = socket.authorizationError;
          const authorizationError = socket.authorized
            ? null
            : err
              ? typeof err === "string"
                ? err
                : ((err as NodeJS.ErrnoException).code ?? err.message)
              : "UNAUTHORIZED";
          observation = {
            state: "OBSERVED",
            certificate: summarize(
              leaf,
              issuerChainOf(socket),
              socket.authorized,
              authorizationError,
            ),
          };
        }
      } catch (e) {
        observation = {
          state: "UNAVAILABLE",
          reason: e instanceof Error ? e.message : String(e),
        };
      }
      finish(() => resolve(observation));
    });
    socket.once("error", (e: NodeJS.ErrnoException) => {
      finish(() => {
        if (e.code && NOT_TLS_CODES.has(e.code)) resolve({ state: "TLS_ABSENT" });
        else resolve({ state: "UNAVAILABLE", reason: e.code ?? e.message });
      });
    });
  });
}

/**
 * Importer entry point: only `https:` URLs that pass the SSRF URL-safety
 * guard are contacted (ADR-137, ADR-106).
 */
export async function fetchCertificate(
  url: string,
  signal: AbortSignal,
  options: CaptureOptions = {},
): Promise<CertificateObservation> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { state: "UNAVAILABLE", reason: "INVALID_URL" };
  }
  if (parsed.protocol !== "https:") return { state: "UNAVAILABLE", reason: "NOT_HTTPS" };
  if (urlSafetyError(url)) return { state: "UNAVAILABLE", reason: "URL_NOT_ALLOWED" };
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  return captureCertificate(
    { host, port: parsed.port ? Number(parsed.port) : 443, servername: host },
    signal,
    options,
  );
}

/** Largest declared certificate text accepted (FR-016 / spec 100 R3). */
const MAX_DECLARED_PEM_BYTES = 64 * 1024;
const MAX_DECLARED_BLOCKS = 10;

export type DeclaredCertificateErrorCode = "CERT_UNREADABLE" | "CERT_TOO_LARGE";

/**
 * Raised when a provider-declared certificate cannot be summarised. The
 * message is a fixed string per code — never the input or the parser's text —
 * so it is safe to log or surface in a capability marker.
 */
export class DeclaredCertificateError extends Error {
  constructor(readonly code: DeclaredCertificateErrorCode) {
    super(code === "CERT_TOO_LARGE" ? "Declared certificate is too large" : "Declared certificate could not be read");
    this.name = "DeclaredCertificateError";
  }
}

const PEM_BEGIN = "-----BEGIN CERTIFICATE-----";
const PEM_END = "-----END CERTIFICATE-----";

/** Linear scan for CERTIFICATE blocks only (no backtracking on hostile input). */
function certificateBlocks(text: string): string[] {
  const blocks: string[] = [];
  let from = 0;
  while (blocks.length < MAX_DECLARED_BLOCKS) {
    const begin = text.indexOf(PEM_BEGIN, from);
    if (begin === -1) break;
    const end = text.indexOf(PEM_END, begin + PEM_BEGIN.length);
    if (end === -1) break;
    blocks.push(text.slice(begin, end + PEM_END.length));
    from = end + PEM_END.length;
  }
  return blocks;
}

/**
 * Summarises a certificate a provider's resource DECLARES (OpenShift Route
 * `spec.tls.certificate`), entirely offline (spec 100, ADR-137 Amendment).
 * The first CERTIFICATE block is the leaf; later blocks form the issuer chain
 * (subject + fingerprint only, de-duplicated). Only `CERTIFICATE` blocks are
 * ever read: any other block, such as a private key, is ignored and never
 * parsed. No connection is made, so trust is not assessed
 * (`trusted: null`, `authorizationError: "NOT_ASSESSED"`).
 */
export function summarizeDeclaredCertificate(text: string): CertificateSummary {
  if (typeof text !== "string" || text.length === 0) throw new DeclaredCertificateError("CERT_UNREADABLE");
  if (Buffer.byteLength(text, "utf8") > MAX_DECLARED_PEM_BYTES) throw new DeclaredCertificateError("CERT_TOO_LARGE");
  const blocks = certificateBlocks(text);
  if (blocks.length === 0) throw new DeclaredCertificateError("CERT_UNREADABLE");
  let leaf: X509Certificate;
  try {
    leaf = new X509Certificate(blocks[0]!);
  } catch {
    throw new DeclaredCertificateError("CERT_UNREADABLE");
  }
  const seen = new Set<string>([leaf.fingerprint256]);
  const chain: X509Certificate[] = [];
  for (const block of blocks.slice(1)) {
    try {
      const c = new X509Certificate(block);
      if (seen.has(c.fingerprint256)) continue;
      seen.add(c.fingerprint256);
      chain.push(c);
    } catch {
      // An unreadable chain block is skipped; the leaf is what is tracked.
    }
  }
  return summarize(leaf, chain, null, "NOT_ASSESSED");
}
