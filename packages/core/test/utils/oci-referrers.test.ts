import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  fetchImageBom,
  normalizeRegistryHost,
  REGISTRY_MAX_BYTES,
  REGISTRY_TIMEOUT_MS,
} from "../../src/utils/oci-referrers.js";
import { SPDX_EDGE_SUBJECT } from "../../src/utils/spdx.js";

// Spec 078 / ADR-133 — ImageBomResult.edges: the referrers path must
// surface the dependency graph it already parses (CycloneDX and SPDX
// attestations alike) with the SUBJECT sentinel intact, instead of
// discarding `.edges`. Absent ⇔ entries absent.

const REF = `registry.example.com/library/nginx@sha256:${"a".repeat(64)}`;
const MANIFEST_DIGEST = `sha256:${"b".repeat(64)}`;
const BLOB_DIGEST = `sha256:${"c".repeat(64)}`;

const REFERRER_INDEX = (artifactType: string) => ({
  schemaVersion: 2,
  manifests: [
    {
      mediaType: "application/vnd.oci.image.manifest.v1+json",
      digest: MANIFEST_DIGEST,
      artifactType,
      size: 100,
    },
  ],
});

const REFERRER_MANIFEST = {
  schemaVersion: 2,
  layers: [{ digest: BLOB_DIGEST, size: 500 }],
};

const CDX_DOC = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  metadata: {
    component: { type: "container", name: "library/nginx", "bom-ref": "root" },
  },
  components: [
    {
      type: "library",
      "bom-ref": "pkg:deb/debian/bash@5.2.15",
      purl: "pkg:deb/debian/bash@5.2.15",
      name: "bash",
    },
    {
      type: "library",
      "bom-ref": "pkg:deb/debian/glibc@2.36",
      purl: "pkg:deb/debian/glibc@2.36",
      name: "glibc",
    },
    {
      type: "library",
      "bom-ref": "pkg:deb/debian/openssl@3.0",
      purl: "pkg:deb/debian/openssl@3.0",
      name: "openssl",
    },
  ],
  dependencies: [
    {
      ref: "root",
      dependsOn: ["pkg:deb/debian/bash@5.2.15", "pkg:deb/debian/openssl@3.0"],
    },
    { ref: "pkg:deb/debian/bash@5.2.15", dependsOn: ["pkg:deb/debian/glibc@2.36"] },
    { ref: "pkg:deb/debian/openssl@3.0", dependsOn: [] },
  ],
};

const SPDX_DOC = {
  spdxVersion: "SPDX-2.3",
  SPDXID: "SPDXRef-DOCUMENT",
  documentDescribes: ["SPDXRef-Image"],
  packages: [
    { SPDXID: "SPDXRef-Image", name: "library/nginx" },
    {
      SPDXID: "SPDXRef-bash",
      name: "bash",
      externalRefs: [
        {
          referenceCategory: "PACKAGE-MANAGER",
          referenceType: "purl",
          referenceLocator: "pkg:deb/debian/bash@5.2.15",
        },
      ],
    },
    {
      SPDXID: "SPDXRef-glibc",
      name: "glibc",
      externalRefs: [
        {
          referenceCategory: "PACKAGE-MANAGER",
          referenceType: "purl",
          referenceLocator: "pkg:deb/debian/glibc@2.36",
        },
      ],
    },
  ],
  relationships: [
    {
      spdxElementId: "SPDXRef-Image",
      relationshipType: "DEPENDS_ON",
      relatedSpdxElement: "SPDXRef-bash",
    },
    {
      spdxElementId: "SPDXRef-bash",
      relationshipType: "DEPENDS_ON",
      relatedSpdxElement: "SPDXRef-glibc",
    },
  ],
};

const CDX_NO_GRAPH_DOC = {
  bomFormat: "CycloneDX",
  specVersion: "1.5",
  metadata: {
    component: { type: "container", name: "library/nginx", "bom-ref": "root" },
  },
  components: [
    {
      type: "library",
      purl: "pkg:deb/debian/bash@5.2.15",
      name: "bash",
    },
  ],
};

function mockRegistry(routes: Record<string, unknown>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    for (const [pattern, resp] of Object.entries(routes)) {
      if (url.includes(pattern)) {
        const r = resp as { status?: number; body: unknown };
        return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
      }
    }
    return new Response("Not Found", { status: 404 });
  });
}

function sbomRoutes(doc: unknown, artifactType = "application/vnd.cyclonedx+json") {
  return {
    [`/referrers/sha256:${"a".repeat(64)}`]: { body: REFERRER_INDEX(artifactType) },
    [`/manifests/${MANIFEST_DIGEST}`]: { body: REFERRER_MANIFEST },
    [`/blobs/${BLOB_DIGEST}`]: { body: doc },
  };
}

describe("ImageBomResult.edges (referrers path)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("surfaces the CycloneDX dependency graph with the SUBJECT sentinel", async () => {
    mockRegistry(sbomRoutes(CDX_DOC));
    const result = await fetchImageBom(REF);
    expect(result.marker.status).toBe("OK");
    expect(result.entries).toBeDefined();
    expect(result.edges).toEqual([
      { from: SPDX_EDGE_SUBJECT, to: "pkg:deb/debian/bash" },
      { from: SPDX_EDGE_SUBJECT, to: "pkg:deb/debian/openssl" },
      { from: "pkg:deb/debian/bash", to: "pkg:deb/debian/glibc" },
    ]);
  });

  it("surfaces the same graph from an SPDX attestation", async () => {
    mockRegistry(sbomRoutes(SPDX_DOC, "application/vnd.spdx+json"));
    const result = await fetchImageBom(REF);
    expect(result.marker.status).toBe("OK");
    expect(result.edges).toEqual([
      { from: SPDX_EDGE_SUBJECT, to: "pkg:deb/debian/bash" },
      { from: "pkg:deb/debian/bash", to: "pkg:deb/debian/glibc" },
    ]);
  });

  it("returns an empty edge set for a document with no dependency graph", async () => {
    mockRegistry(sbomRoutes(CDX_NO_GRAPH_DOC));
    const result = await fetchImageBom(REF);
    expect(result.marker.status).toBe("OK");
    expect(result.entries).toBeDefined();
    expect(result.edges).toEqual([]);
  });

  it("leaves edges undefined when no attestation exists", async () => {
    mockRegistry({
      [`/referrers/sha256:${"a".repeat(64)}`]: {
        status: 404,
        body: { errors: [] },
      },
    });
    const result = await fetchImageBom(REF);
    expect(result.marker.status).toBe("UNAVAILABLE");
    expect(result.entries).toBeUndefined();
    expect(result.edges).toBeUndefined();
  });
});

// Spec 098 / FR-013 — registry request hardening. The registry host and
// token realm come from cluster data a workload author controls, so every
// request is bounded and never follows a redirect.
describe("registry request hardening", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const REFERRERS_URL_FRAGMENT = `/referrers/sha256:${"a".repeat(64)}`;

  it("keeps the happy path unchanged when no options are passed", async () => {
    mockRegistry(sbomRoutes(CDX_DOC));
    const result = await fetchImageBom(REF);
    expect(result.marker.status).toBe("OK");
    expect(result.edges?.length).toBe(3);
  });

  it("times out a request that never answers (ERROR marker, no query in message)", async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const pending = fetchImageBom(REF);
    await vi.advanceTimersByTimeAsync(REGISTRY_TIMEOUT_MS + 1);
    const result = await pending;
    expect(result.entries).toBeUndefined();
    expect(result.marker.status).toBe("ERROR");
    expect(result.marker.message ?? "").not.toContain("?");
  });

  it("times out a body that starts and then stalls (headers alone do not end the bound)", async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{"));
          // never closes: the registry drips nothing further
        },
      });
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    });
    const pending = fetchImageBom(REF);
    await vi.advanceTimersByTimeAsync(REGISTRY_TIMEOUT_MS + 1);
    const result = await pending;
    expect(result.entries).toBeUndefined();
    expect(result.marker.status).toBe("ERROR");
  });

  it("rejects a response larger than the size cap while streaming", async () => {
    const chunk = new Uint8Array(1024 * 1024).fill(0x20);
    let pulls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls++;
          controller.enqueue(chunk);
          if (pulls > 64) controller.close();
        },
      });
      return new Response(body, { status: 200 });
    });
    const result = await fetchImageBom(REF);
    expect(result.entries).toBeUndefined();
    expect(result.marker.status).toBe("ERROR");
    // Stopped reading shortly after the cap instead of draining everything.
    expect(pulls).toBeLessThanOrEqual(REGISTRY_MAX_BYTES / chunk.byteLength + 3);
  });

  it("does not follow redirects and treats a 3xx as an error", async () => {
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 302, headers: { location: "https://evil.example/x" } }));
    const result = await fetchImageBom(REF);
    expect(result.marker.status).toBe("ERROR");
    expect(spy).toHaveBeenCalledTimes(1);
    expect((spy.mock.calls[0]?.[1] as RequestInit).redirect).toBe("manual");
  });

  it.each([
    ['http realm', 'Bearer realm="http://auth.example.com/token",service="r"'],
    ['userinfo realm', 'Bearer realm="https://user:pw@auth.example.com/token",service="r"'],
  ])("refuses an unsafe token realm (%s) and never fetches it", async (_label, challenge) => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (new URL(String(input)).hostname === "auth.example.com") {
        throw new Error("realm must not be fetched");
      }
      return new Response("denied", { status: 401, headers: { "www-authenticate": challenge } });
    });
    const result = await fetchImageBom(REF);
    expect(result.marker.status).toBe("FORBIDDEN");
    expect(spy.mock.calls.some((c) => new URL(String(c[0])).hostname === "auth.example.com")).toBe(false);
  });

  it("sends the bearer token only to the registry host that issued the challenge", async () => {
    const seen: { url: string; auth: string | undefined }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seen.push({ url, auth: headers.Authorization });
      if (url.startsWith("https://auth.example.com/")) {
        return new Response(JSON.stringify({ token: "t0k" }), { status: 200 });
      }
      if (!headers.Authorization) {
        return new Response("no", {
          status: 401,
          headers: { "www-authenticate": 'Bearer realm="https://auth.example.com/token",service="r"' },
        });
      }
      const routes = sbomRoutes(CDX_DOC);
      for (const [pattern, r] of Object.entries(routes)) {
        if (url.includes(pattern)) return new Response(JSON.stringify(r.body), { status: 200 });
      }
      return new Response("nf", { status: 404 });
    });
    const result = await fetchImageBom(REF);
    expect(result.marker.status).toBe("OK");
    for (const call of seen) {
      if (call.auth) expect(call.url.startsWith("https://registry.example.com/")).toBe(true);
    }
    expect(seen.find((c) => c.url.startsWith("https://auth.example.com/"))?.auth).toBeUndefined();
  });

  it("aborts when the caller's signal aborts", async () => {
    const controller = new AbortController();
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const pending = fetchImageBom(REF, { signal: controller.signal });
    controller.abort();
    const result = await pending;
    expect(result.entries).toBeUndefined();
    expect(result.marker.status).toBe("ERROR");
    expect(REFERRERS_URL_FRAGMENT).toContain("referrers");
  });
});

// Spec 103 / ADR-138 Amendment 8 — explicit registry credential. Presented
// only to listed registry hosts (and the https realm a listed host names),
// never to anything a workload author's image reference could point at.
describe("registry credential (spec 103)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  const USER = "pull-user";
  const SECRET = "s3cr3t-canary";
  const BASIC = `Basic ${Buffer.from(`${USER}:${SECRET}`).toString("base64")}`;
  const credential = (hosts: string[]) => ({ username: USER, secret: SECRET, hosts });

  interface Seen {
    url: string;
    auth: string | undefined;
  }

  /** Fake registry: needs a Bearer token (issued for Basic creds) or direct Basic. */
  function fakeRegistry(opts: { challenge: "bearer" | "basic"; realm?: string; accept?: string }) {
    const seen: Seen[] = [];
    const realm = opts.realm ?? "https://auth.example.com/token";
    const accepted = opts.accept ?? BASIC;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const auth = ((init?.headers ?? {}) as Record<string, string>).Authorization;
      seen.push({ url, auth });
      if (url.startsWith(realm.split("?")[0] as string)) {
        return auth === accepted
          ? new Response(JSON.stringify({ token: "t0k" }), { status: 200 })
          : new Response("denied", { status: 401 });
      }
      const ok = opts.challenge === "bearer" ? auth === "Bearer t0k" : auth === accepted;
      if (!ok) {
        const challenge = opts.challenge === "bearer" ? `Bearer realm="${realm}",service="r"` : 'Basic realm="registry"';
        return new Response("no", { status: 401, headers: { "www-authenticate": challenge } });
      }
      for (const [pattern, r] of Object.entries(sbomRoutes(CDX_DOC))) {
        if (url.includes(pattern)) return new Response(JSON.stringify((r as { body: unknown }).body), { status: 200 });
      }
      return new Response("nf", { status: 404 });
    });
    return seen;
  }

  const everyCredentialed = (seen: Seen[]) => seen.filter((s) => s.auth?.startsWith("Basic "));

  it("answers a Bearer challenge from a listed host with Basic on the token request", async () => {
    const seen = fakeRegistry({ challenge: "bearer" });
    const result = await fetchImageBom(REF, { credential: credential(["registry.example.com"]) });
    expect(result.marker.status).toBe("OK");
    expect(everyCredentialed(seen).map((s) => new URL(s.url).host)).toEqual(["auth.example.com"]);
    // The registry itself only ever sees the issued bearer token.
    expect(seen.filter((s) => s.url.startsWith("https://registry.example.com/") && s.auth).every((s) => s.auth === "Bearer t0k")).toBe(true);
  });

  it("answers a Basic challenge from a listed host with Basic on that host only", async () => {
    const seen = fakeRegistry({ challenge: "basic" });
    const result = await fetchImageBom(REF, { credential: credential(["registry.example.com"]) });
    expect(result.marker.status).toBe("OK");
    for (const s of everyCredentialed(seen)) expect(new URL(s.url).host).toBe("registry.example.com");
  });

  it("matches hosts exactly and case-insensitively", async () => {
    const seen = fakeRegistry({ challenge: "bearer" });
    expect((await fetchImageBom(REF, { credential: credential(["REGISTRY.Example.COM"]) })).marker.status).toBe("OK");
    expect(everyCredentialed(seen).length).toBeGreaterThan(0);
  });

  it.each([
    ["an unlisted host", ["other.example.com"]],
    ["a different port", ["registry.example.com:5000"]],
    ["a parent domain", ["example.com"]],
    ["a wildcard", ["*.example.com"]],
  ])("never presents the credential for %s", async (_name, hosts) => {
    const seen = fakeRegistry({ challenge: "bearer" });
    const result = await fetchImageBom(REF, { credential: credential(hosts) });
    expect(everyCredentialed(seen)).toHaveLength(0);
    expect(result.marker.status).toBe("FORBIDDEN");
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });

  it.each([
    ["an http realm", "http://auth.example.com/token"],
    ["a realm with userinfo", "https://u:p@auth.example.com/token"],
  ])("does not send the credential to %s", async (_name, realm) => {
    const seen = fakeRegistry({ challenge: "bearer", realm });
    const result = await fetchImageBom(REF, { credential: credential(["registry.example.com"]) });
    expect(everyCredentialed(seen)).toHaveLength(0);
    expect(result.marker.status).toBe("FORBIDDEN");
  });

  it("does not follow a redirect or forward the credential to its target", async () => {
    const seen: Seen[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      seen.push({ url: String(input), auth: ((init?.headers ?? {}) as Record<string, string>).Authorization });
      return new Response(null, { status: 302, headers: { location: "https://evil.example.net/x" } });
    });
    const result = await fetchImageBom(REF, { credential: credential(["registry.example.com"]) });
    expect(result.marker.status).toBe("ERROR");
    expect(seen.every((s) => new URL(s.url).hostname !== "evil.example.net")).toBe(true);
  });

  it("reports a rejected credential as an authentication failure without leaking it", async () => {
    fakeRegistry({ challenge: "bearer", accept: "Basic nope" });
    const result = await fetchImageBom(REF, { credential: credential(["registry.example.com"]) });
    expect(result.marker.status).toBe("FORBIDDEN");
    expect(result.marker.message).toBe("registry authentication failed for registry.example.com");
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(JSON.stringify(result)).not.toContain(USER);
  });

  it("keeps Docker Hub pre-auth anonymous unless Hub is listed", async () => {
    const hubRef = `library/nginx@sha256:${"a".repeat(64)}`;
    const seen = fakeRegistry({ challenge: "bearer", realm: "https://auth.docker.io/token" });
    await fetchImageBom(hubRef, { credential: credential(["registry.example.com"]) });
    expect(everyCredentialed(seen)).toHaveLength(0);
    const listed = fakeRegistry({ challenge: "bearer", realm: "https://auth.docker.io/token" });
    await fetchImageBom(hubRef, { credential: credential(["registry-1.docker.io"]) });
    expect(everyCredentialed(listed).map((s) => new URL(s.url).host)).toContain("auth.docker.io");
  });

  it.each(["docker.io", "index.docker.io", "registry-1.docker.io"])("treats %s as the Docker Hub registry host", async (alias) => {
    const hubRef = `library/nginx@sha256:${"a".repeat(64)}`;
    const seen = fakeRegistry({ challenge: "bearer", realm: "https://auth.docker.io/token" });
    await fetchImageBom(hubRef, { credential: credential([alias]) });
    expect(everyCredentialed(seen).map((s) => new URL(s.url).host)).toContain("auth.docker.io");
  });

  it("is unchanged when no credential is passed (anonymous token request carries no Authorization)", async () => {
    const seen = fakeRegistry({ challenge: "bearer", accept: undefined });
    await fetchImageBom(REF);
    expect(seen.every((s) => s.auth === undefined || s.auth === "Bearer t0k")).toBe(true);
  });
});

describe("normalizeRegistryHost", () => {
  it("accepts host and host:port and rejects anything else", () => {
    expect(normalizeRegistryHost("Registry.Example.com")).toBe("registry.example.com");
    expect(normalizeRegistryHost("registry.example.com:5000")).toBe("registry.example.com:5000");
    expect(normalizeRegistryHost("registry.example.com:443")).toBe("registry.example.com");
    for (const bad of ["https://registry.example.com", "u@registry.example.com", "registry.example.com/x", "*.example.com", ""]) {
      expect(normalizeRegistryHost(bad)).toBeNull();
    }
  });
});
