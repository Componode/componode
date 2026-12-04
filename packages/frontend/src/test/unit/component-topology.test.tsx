import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import type { ReactNode } from "react";
import { api } from "@/api/client";
import { ComponentTopologyPanel } from "@/ux/components/catalog/component-topology";

/** Spec 093 / ADR-136 — factual one-hop observed-topology inspection. */

vi.mock("@/api/client", () => ({ api: vi.fn() }));
const mockApi = vi.mocked(api);

const componentRef = (id: string, slug: string, over: Record<string, unknown> = {}) => ({
  id,
  name: slug,
  slug,
  category: "CONTAINER",
  provider: "DOCKER",
  resourceType: "docker:container",
  lifecycle: "ACTIVE",
  ...over,
});

const instance = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  componentId: "subcomp-1",
  slug: `${id}-slug`,
  externalId: `${id}-external`,
  environment: "PRODUCTION",
  effectiveEnvironment: "PRODUCTION",
  status: "RUNNING",
  ...over,
});

const provenance = (sourceId: string, over: Record<string, unknown> = {}) => ({
  sourceId,
  sourceLabel: `Docker engine ${sourceId}`,
  importerName: "docker",
  externalIdentity: `engine-${sourceId}`,
  configId: `config-${sourceId}`,
  importRunId: `run-${sourceId}`,
  createdAt: "2026-01-01T00:00:00.000Z",
  lastObservedAt: "2026-01-03T00:00:00.000Z",
  ...over,
});

const row = (over: Record<string, unknown> = {}) => ({
  relation: "RUNS_ON",
  subjectInstance: instance("inst-1"),
  subjectComponent: componentRef("subcomp-1", "payments-worker"),
  targetComponent: componentRef("target-1", "docker-engine", {
    category: "COMPUTE",
    resourceType: "docker-engine",
  }),
  destination: null,
  provenance: [provenance("src-1"), provenance("src-2", { lastObservedAt: "2026-01-04T00:00:00.000Z" })],
  ...over,
});

const response = (rows: unknown[] = [row()], over: Record<string, unknown> = {}) => ({
  component: componentRef("subcomp-1", "payments-worker"),
  direction: "forward",
  data: rows,
  pagination: { page: 1, pageSize: 25, total: rows.length, pageCount: 1, hasNext: false },
  visibility: { hiddenClaimCount: 0 },
  ...over,
});

function wrap(children: ReactNode, initialEntries = ["/components/payments-worker?tab=topology"]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>
        <TooltipProvider>{children}</TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockApi.mockReset();
  mockApi.mockImplementation((url: unknown) => {
    const u = String(url);
    if (u.includes("direction=reverse")) {
      return Promise.resolve(response([row()], { direction: "reverse" }));
    }
    return Promise.resolve(response());
  });
});

afterEach(cleanup);

const urls = () => mockApi.mock.calls.map((call) => String(call[0]));

describe("ComponentTopologyPanel (spec 093)", () => {
  it("renders forward factual claims, instance attribution, target links, mount destinations, and freshness", async () => {
    mockApi.mockResolvedValueOnce(
      response([
        row(),
        row({
          relation: "MOUNTS",
          subjectInstance: instance("inst-2"),
          targetComponent: componentRef("target-2", "shared-volume", {
            category: "STORAGE",
            resourceType: "docker:volume",
          }),
          destination: "/var/lib/app data",
          provenance: [provenance("src-3")],
        }),
      ]),
    );
    wrap(<ComponentTopologyPanel componentId="subcomp-1" />);

    expect(await screen.findByText("runs on")).toBeTruthy();
    expect(screen.getByText("mounts")).toBeTruthy();
    expect(screen.getByText("inst-1-external")).toBeTruthy();
    expect(screen.getByText("inst-1-slug")).toBeTruthy();
    expect(screen.getByText("inst-2-external")).toBeTruthy();
    expect(screen.getByText("/var/lib/app data")).toBeTruthy();
    expect(screen.getByText(/Compute · docker-engine/)).toBeTruthy();
    expect(screen.getByText(/Storage · docker:volume/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "docker-engine" }).getAttribute("href")).toBe("/components/docker-engine");
    expect(screen.getByRole("link", { name: "shared-volume" }).getAttribute("href")).toBe("/components/shared-volume");
    expect(screen.getByText("Instance topology")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /suppress/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /edit/i })).toBeNull();
  });

  it("groups corroboration into one logical row and expands every readable provenance entry", async () => {
    wrap(<ComponentTopologyPanel componentId="subcomp-1" />);
    const toggle = await screen.findByRole("button", { name: /2 provenance entries/i });
    expect(screen.getAllByText("runs on")).toHaveLength(1);
    fireEvent.click(toggle);

    expect(await screen.findByText("Docker engine src-1")).toBeTruthy();
    expect(screen.getByText("Docker engine src-2")).toBeTruthy();
    expect(screen.getAllByText("docker").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole("link", { name: /^source$/i })[0]?.getAttribute("href")).toBe("/sources/src-1");
    expect(screen.getAllByRole("link", { name: /run/i })[0]?.getAttribute("href")).toBe("/importers/config-src-1/runs/run-src-1");
    expect(screen.getAllByText(/last observed/i).length).toBeGreaterThanOrEqual(2);
  });

  it("switches to observed workloads and links the owning subject Component without causal copy", async () => {
    wrap(<ComponentTopologyPanel componentId="target-1" />);
    await screen.findByRole("link", { name: "docker-engine" });
    fireEvent.click(screen.getByRole("radio", { name: "Observed workloads" }));

    expect((await screen.findByRole("link", { name: "payments-worker" })).getAttribute("href")).toBe("/components/payments-worker");
    expect(screen.getByText(/do not prove causal dependency or impact/i)).toBeTruthy();
    expect(screen.queryByText(/blast radius|critical dependency/i)).toBeNull();
    await waitFor(() => expect(urls().some((u) => u.includes("direction=reverse"))).toBe(true));
    expect(urls().some((u) => u.includes("page=2"))).toBe(false);
  });

  it("renders hidden, empty, and gone semantics honestly", async () => {
    mockApi.mockImplementation((url: unknown) => {
      const u = String(url);
      if (u.includes("includeGone=true")) {
        return Promise.resolve(
          response([
            row({ subjectInstance: instance("inst-gone", { status: "GONE" }) }),
          ], { visibility: { hiddenClaimCount: 0 } }),
        );
      }
      return Promise.resolve(response([], { visibility: { hiddenClaimCount: 3 } }));
    });
    wrap(<ComponentTopologyPanel componentId="subcomp-1" />);

    expect(await screen.findByText(/No visible observed topology was reported for this component's instances/i)).toBeTruthy();
    expect(screen.getByText(/3 observed topology claims are hidden/i)).toBeTruthy();
    expect(screen.getByText(/reporting Source is retired, unbound, or its bound configuration/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /include gone/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /include gone/i }));
    expect(await screen.findByText("Gone")).toBeTruthy();
    await waitFor(() => expect(urls().some((u) => u.includes("includeGone=true"))).toBe(true));
    expect(screen.queryByText(/No visible observed topology was reported/i)).toBeNull();
  });

  it("uses bounded server pagination controls and resets page when direction changes", async () => {
    mockApi.mockImplementation(() =>
      Promise.resolve(
        response([row()], {
          pagination: { page: 1, pageSize: 1, total: 30, pageCount: 30, hasNext: true },
        }),
      ),
    );
    wrap(<ComponentTopologyPanel componentId="subcomp-1" />);
    expect(await screen.findByText(/of 30/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go to next page" }));
    await waitFor(() => expect(urls().some((u) => u.includes("page=2"))).toBe(true));
    fireEvent.click(screen.getByRole("radio", { name: "Observed workloads" }));
    await waitFor(() => {
      const reverse = urls().filter((u) => u.includes("direction=reverse"));
      expect(reverse.some((u) => u.includes("page=1"))).toBe(true);
    });
  });

  it("renders retryable errors and standard forbidden state", async () => {
    mockApi.mockRejectedValueOnce({ code: "INTERNAL", message: "temporary" });
    wrap(<ComponentTopologyPanel componentId="subcomp-1" />);
    fireEvent.click(await screen.findByRole("button", { name: /try again/i }));
    expect(await screen.findByText("runs on")).toBeTruthy();
    cleanup();

    mockApi.mockReset();
    mockApi.mockRejectedValue({ code: "AUTH_FORBIDDEN", message: "no" });
    wrap(<ComponentTopologyPanel componentId="subcomp-1" />);
    expect(await screen.findByText(/don't have access/i)).toBeTruthy();
    cleanup();

    mockApi.mockReset();
    mockApi.mockRejectedValue({ code: "COMPONENT_NOT_FOUND", message: "missing" });
    wrap(<ComponentTopologyPanel componentId="missing" />);
    expect(await screen.findByText("Component not found")).toBeTruthy();
  });
});
