import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import type { ReactNode } from "react";
import { api } from "@/api/client";
import { ProductComponentsTab } from "@/ux/components/products/product-supporting-infrastructure";
import type { ProductComponentRow } from "@/ux/lib/view-types";

/** Spec 094 / ADR-136 — Product-scoped factual supporting infrastructure. */

vi.mock("@/api/client", () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

const rows: ProductComponentRow[] = [
  {
    id: "c1", name: "payments-api", slug: "payments-api", category: "SERVICE", lifecycle: "ACTIVE", provider: "AWS", resourceType: "ecs:service", instanceCount: 2, componentGroupName: null, lastSeenAt: "2026-01-04T00:00:00Z", sources: ["Direct", "Inherited: Core"], worstStatus: "RUNNING",
  },
  {
    id: "c2", name: "worker", slug: "worker", category: "CONTAINER", lifecycle: "ACTIVE", provider: "DOCKER", resourceType: "docker:container", instanceCount: 0, componentGroupName: null, lastSeenAt: null, sources: ["Group: Shared workers"], worstStatus: null,
  },
];

const componentRef = (id: string, slug: string, over: Record<string, unknown> = {}) => ({
  id, name: slug, slug, category: "COMPUTE", provider: "AWS", resourceType: "ec2:instance", lifecycle: "ACTIVE", ...over,
});
const instanceRef = (id: string, over: Record<string, unknown> = {}) => ({
  id, componentId: "c1", slug: `${id}-slug`, externalId: `${id}-external`, environment: "PRODUCTION", effectiveEnvironment: "PRODUCTION", status: "RUNNING", ...over,
});
const provenance = (sourceId: string, over: Record<string, unknown> = {}) => ({
  sourceId, sourceLabel: `AWS ${sourceId}`, importerName: "aws", externalIdentity: `acct-${sourceId}`, configId: `config-${sourceId}`, importRunId: `run-${sourceId}`, createdAt: "2026-01-01T00:00:00Z", lastObservedAt: "2026-01-03T00:00:00Z", ...over,
});
const topoRow = (over: Record<string, unknown> = {}) => ({
  relation: "RUNS_ON", subjectInstance: instanceRef("i1"), subjectComponent: componentRef("c1", "payments-api"), targetComponent: componentRef("t1", "prod-compute"), destination: null, provenance: [provenance("src1"), provenance("src2", { lastObservedAt: "2026-01-04T00:00:00Z" })], ...over,
});
const detailResponse = (data: unknown[] = [topoRow()], over: Record<string, unknown> = {}) => ({
  component: componentRef("c1", "payments-api"), direction: "forward", data, pagination: { page: 1, pageSize: 25, total: data.length, pageCount: 1, hasNext: false }, visibility: { hiddenClaimCount: 1 }, ...over,
});
const summaryResponse = (over: Record<string, unknown> = {}) => ({
  product: { id: "p1", name: "Shop", slug: "shop" }, includeGone: false,
  scope: { reachableComponentCount: 2, componentsWithVisibleSupport: 1, componentsWithoutVisibleSupport: 1, hiddenClaimCount: 1 },
  components: [
    { component: componentRef("c1", "payments-api", { category: "SERVICE", resourceType: "ecs:service" }), depSources: [{ kind: "DIRECT" }, { kind: "INHERITED", product: { id: "core", name: "Core", slug: "core" } }], visibleTargetCount: 2, hiddenClaimCount: 1 },
    { component: componentRef("c2", "worker", { category: "CONTAINER", provider: "DOCKER", resourceType: "docker:container" }), depSources: [{ kind: "GROUP", group: { id: "g1", name: "Shared workers", slug: "shared-workers" } }], visibleTargetCount: 0, hiddenClaimCount: 0 },
  ],
  ...over,
});

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><TooltipProvider>{children}</TooltipProvider></MemoryRouter></QueryClientProvider>);
}
const urls = () => mockApi.mock.calls.map((call) => String(call[0]));

beforeEach(() => {
  mockApi.mockReset();
  mockApi.mockImplementation((url: unknown) => {
    const u = String(url);
    if (u.includes("supporting-infrastructure/summary")) return Promise.resolve(summaryResponse({ includeGone: u.includes("includeGone=true") }));
    if (u.includes("/observed-topology")) return Promise.resolve(detailResponse());
    return Promise.reject(new Error(`unexpected ${u}`));
  });
});
afterEach(cleanup);

describe("Product supporting infrastructure (spec 094)", () => {
  it("shows collapsed distinct-target affordances and lazily expands factual rows with provenance and no write controls", async () => {
    wrap(<ProductComponentsTab productSlug="shop" components={rows} />);
    expect(await screen.findByRole("button", { name: "Supporting infrastructure (2) for payments-api" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Supporting infrastructure for worker" })).toBeTruthy();
    expect(urls().some((u) => u.includes("/observed-topology"))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Supporting infrastructure (2) for payments-api" }));
    expect(await screen.findByText("runs on")).toBeTruthy();
    expect(screen.getByText(/storage mounts/)).toBeTruthy();
    expect(screen.getByText("i1-external")).toBeTruthy();
    expect(screen.getByRole("link", { name: "prod-compute" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /suppress|infer|impact|edit|delete/i })).toBeNull();

    const provenance = screen.getByRole("button", { name: /2 provenance entries/i });
    expect(provenance.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(provenance);
    expect(await screen.findByText("AWS src1")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Import run" })).toHaveLength(2);
  });

  it("renders all factual relations/destinations and uses server-backed pagination controls", async () => {
    mockApi.mockImplementation((url: unknown) => {
      const u = String(url);
      if (u.includes("supporting-infrastructure/summary")) return Promise.resolve(summaryResponse());
      if (u.includes("/observed-topology")) return Promise.resolve(detailResponse([
        topoRow(),
        topoRow({ relation: "ATTACHED_TO", subjectInstance: instanceRef("i2"), targetComponent: componentRef("t2", "prod-network") }),
        topoRow({ relation: "MOUNTS", subjectInstance: instanceRef("i3"), targetComponent: componentRef("t3", "shared-volume"), destination: "/var/lib/app data", provenance: [provenance("src3")] }),
      ], { pagination: { page: 1, pageSize: 25, total: 26, pageCount: 2, hasNext: true } }));
      return Promise.reject(new Error(`unexpected ${u}`));
    });
    wrap(<ProductComponentsTab productSlug="shop" components={rows} />);
    fireEvent.click(await screen.findByRole("button", { name: "Supporting infrastructure (2) for payments-api" }));
    expect(await screen.findByText("attached to")).toBeTruthy();
    expect(screen.getByText("mounts")).toBeTruthy();
    expect(screen.getByText("/var/lib/app data")).toBeTruthy();
    expect(screen.getByText(/1–25 of 26/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go to next page" }));
    await waitFor(() => expect(urls().some((u) => u.includes("page=2"))).toBe(true));
  });

  it("renders attribution, scope counts, hidden-count copy, and one global include-gone mode", async () => {
    wrap(<ProductComponentsTab productSlug="shop" components={rows} />);
    expect(await screen.findByText(/1 of 2 reachable Components have visible reported support/)).toBeTruthy();
    expect(screen.getByText(/1 has no visible reported support/)).toBeTruthy();
    expect(screen.getByText(/1 observed topology claim is hidden/)).toBeTruthy();
    expect(screen.getByText("Direct, Inherited: Core")).toBeTruthy();
    expect(screen.getByText("Group: Shared workers")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Include gone" }));
    await waitFor(() => expect(urls().some((u) => u.includes("supporting-infrastructure/summary?includeGone=true"))).toBe(true));
    expect(await screen.findByText(/included/)).toBeTruthy();
  });

  it.each([
    [{ code: "AUTH_FORBIDDEN", message: "forbidden" }, /don't have access/i],
    [{ code: "PRODUCT_NOT_FOUND", message: "missing" }, "Product not found"],
  ])("distinguishes summary access and missing-product states", async (apiError, expected) => {
    mockApi.mockImplementation((url: unknown) => {
      const u = String(url);
      if (u.includes("supporting-infrastructure/summary")) return Promise.reject(apiError);
      if (u.includes("/observed-topology")) return Promise.resolve(detailResponse());
      return Promise.reject(new Error(`unexpected ${u}`));
    });
    wrap(<ProductComponentsTab productSlug="shop" components={rows} />);
    expect(await screen.findByText(expected)).toBeTruthy();
  });

  it("keeps hidden evidence count-only, renders honest empty states, and retries detail errors", async () => {
    let fail = true;
    mockApi.mockImplementation((url: unknown) => {
      const u = String(url);
      if (u.includes("supporting-infrastructure/summary")) return Promise.resolve(summaryResponse());
      if (u.includes("/observed-topology")) {
        if (fail) return Promise.reject(new Error("boom"));
        return Promise.resolve(detailResponse([], { visibility: { hiddenClaimCount: 2 } }));
      }
      return Promise.reject(new Error(`unexpected ${u}`));
    });
    wrap(<ProductComponentsTab productSlug="shop" components={rows} />);
    fireEvent.click(await screen.findByRole("button", { name: "Supporting infrastructure (2) for payments-api" }));
    expect(await screen.findByText("Supporting infrastructure could not be loaded")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText(/No visible supporting infrastructure was reported/)).toBeTruthy();
    expect(screen.getByText(/This does not prove that no infrastructure exists/)).toBeTruthy();
  });
});
