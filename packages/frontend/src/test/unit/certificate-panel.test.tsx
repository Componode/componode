import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import {
  CertificateDetailsSection,
  certificateFactsOf,
  isCertificateChangePending,
} from "@/ux/components/catalog/certificate-details";
import { mapAttentionItem } from "@/api/mappers/dashboard";
import type { Component } from "@/ux/lib/view-types";

// spec 096 / ADR-137 — allowlisted certificate rendering + acknowledge action.
const ack = vi.fn();
let role = "EDITOR";
vi.mock("@/api/hooks/certificates", () => ({
  useAcknowledgeCertificate: () => ({ mutate: ack, isPending: false }),
}));
vi.mock("@/api/hooks/auth", () => ({
  useSession: () => ({ data: { role } }),
}));

const CERT = {
  fingerprintSha256: "AA:BB:CC",
  subject: "CN=shop.example.com",
  issuer: "CN=Good CA",
  sans: ["shop.example.com", "www.shop.example.com"],
  serialNumber: "0A1B",
  notBefore: "2026-01-01T00:00:00.000Z",
  notAfter: "2026-07-01T00:00:00.000Z",
  keyType: "ec",
  keyBits: 256,
  signatureAlgorithm: "ecdsa-with-SHA256",
  trusted: true,
  authorizationError: null,
  issuerChain: [],
};

const component = (details: Record<string, unknown> | null): Component =>
  ({
    id: "c1", name: "Shop — PRODUCTION certificate", slug: "shop-cert",
    category: "CERTIFICATE", provider: "WEB_URL", resourceType: "tls:certificate",
    lifecycle: "ACTIVE", componentGroups: [], tags: [], links: [],
    instanceCount: 0, instances: [], lastSeenAt: null, worstStatus: null, details,
  }) as unknown as Component;

const wrap = (c: Component) =>
  render(
    <TooltipProvider>
      <CertificateDetailsSection component={c} />
    </TooltipProvider>,
  );

afterEach(() => {
  cleanup();
  ack.mockReset();
  role = "EDITOR";
});

describe("certificateFactsOf / isCertificateChangePending", () => {
  it("extracts only allowlisted fields", () => {
    const f = certificateFactsOf({ certificate: { ...CERT, secret: "nope" }, tlsAbsent: false, extra: 1 });
    expect(f?.certificate?.subject).toBe("CN=shop.example.com");
    expect(JSON.stringify(f)).not.toContain("nope");
  });

  it("is null when there is no certificate details object", () => {
    expect(certificateFactsOf(null)).toBeNull();
  });

  it("pending only while changedAt is newer than acknowledgedAt", () => {
    expect(isCertificateChangePending({ changedAt: "2026-12-10T00:00:00Z" })).toBe(true);
    expect(isCertificateChangePending({ changedAt: "2026-12-10T00:00:00Z", acknowledgedAt: "2026-12-11T00:00:00Z" })).toBe(false);
    expect(isCertificateChangePending({ changedAt: "2026-12-12T00:00:00Z", acknowledgedAt: "2026-12-11T00:00:00Z" })).toBe(true);
    expect(isCertificateChangePending({})).toBe(false);
  });
});

describe("CertificateDetailsSection", () => {
  it("renders subject, issuer, SANs, validity and trust", () => {
    wrap(component({ certificate: CERT, tlsAbsent: false }));
    expect(screen.getByText("CN=shop.example.com")).toBeTruthy();
    expect(screen.getByText("CN=Good CA")).toBeTruthy();
    expect(screen.getByText(/www\.shop\.example\.com/)).toBeTruthy();
    expect(screen.getByText("Trusted")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /acknowledge/i })).toBeNull();
  });

  it("shows untrusted with the reason", () => {
    wrap(component({ certificate: { ...CERT, trusted: false, authorizationError: "CERT_HAS_EXPIRED" }, tlsAbsent: false }));
    expect(screen.getByText("Untrusted")).toBeTruthy();
    expect(screen.getByText(/CERT_HAS_EXPIRED/)).toBeTruthy();
  });

  it("offers Acknowledge to editors for an unacknowledged change and calls the API", () => {
    wrap(component({
      certificate: CERT, tlsAbsent: false, changedAt: "2026-12-10T00:00:00.000Z",
      previous: { fingerprintSha256: "00", issuer: "CN=Old CA", notAfter: "2026-04-01T00:00:00.000Z", classification: "ISSUER_CHANGED" },
    }));
    expect(screen.getByText(/Issuer changed/i)).toBeTruthy();
    expect(screen.getByText("CN=Old CA")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /acknowledge/i }));
    expect(ack).toHaveBeenCalledWith("c1", expect.anything());
  });

  it("hides Acknowledge from viewers", () => {
    role = "VIEWER";
    wrap(component({ certificate: CERT, tlsAbsent: false, changedAt: "2026-12-10T00:00:00.000Z" }));
    expect(screen.queryByRole("button", { name: /acknowledge/i })).toBeNull();
  });

  it("explains TLS removed", () => {
    wrap(component({ certificate: CERT, tlsAbsent: true, changedAt: "2026-12-10T00:00:00.000Z", previous: { fingerprintSha256: "AA:BB:CC", issuer: "CN=Good CA", notAfter: CERT.notAfter, classification: "TLS_REMOVED" } }));
    expect(screen.getByText(/no longer serves TLS/i)).toBeTruthy();
  });

  it("shows trust as not assessed (never Untrusted) for a provider-declared certificate (spec 100)", () => {
    wrap(component({ certificate: { ...CERT, trusted: null, authorizationError: "NOT_ASSESSED" }, tlsAbsent: false }));
    expect(screen.getByText("Trust not assessed")).toBeTruthy();
    expect(screen.queryByText("Untrusted")).toBeNull();
    expect(screen.queryByText("Trusted")).toBeNull();
    expect(screen.queryByText(/NOT_ASSESSED/)).toBeNull();
  });

  it("explains a certificate that is no longer declared without claiming TLS stopped (spec 100)", () => {
    wrap(component({
      certificate: { ...CERT, trusted: null, authorizationError: "NOT_ASSESSED" },
      tlsAbsent: true,
      changedAt: "2026-12-10T00:00:00.000Z",
      previous: { fingerprintSha256: "AA:BB:CC", issuer: "CN=Good CA", notAfter: "2026-07-01T00:00:00.000Z", classification: "CERTIFICATE_NOT_DECLARED" },
    }));
    expect(screen.getAllByText(/Certificate no longer declared/).length).toBeGreaterThan(0);
    expect(screen.getByText(/no longer declares its own certificate/i)).toBeTruthy();
    expect(screen.queryByText(/no longer serves TLS/i)).toBeNull();
  });

  it("renders nothing for a component with no certificate facts", () => {
    const { container } = wrap(component(null));
    expect(container.textContent).toBe("");
  });
});

describe("attention mapper", () => {
  it("maps CERTIFICATE_CHANGED as a warning", () => {
    const row = mapAttentionItem({
      key: "component:c1", kind: "CERTIFICATE_CHANGED", kinds: ["CERTIFICATE_CHANGED"],
      failureCount: null, owner: null, affectedProducts: null, label: "Shop — PRODUCTION certificate changed",
      detail: "ISSUER_CHANGED · 2h ago", href: "/components/shop-cert", at: "2026-12-10T00:00:00Z",
    });
    expect(row.tone).toBe("warning");
    expect(row.kindLabels).toEqual(["Certificate changed"]);
  });
});
