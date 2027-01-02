import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import { UxImportersPage } from "@/ux/app/importers/index";
import { UxSourcesPage } from "@/ux/app/sources/index";
import { FreshnessCard } from "@/ux/components/dashboard/freshness-card";
import { SourceDetail } from "@/ux/components/sources/source-detail";
import { mapImporterSource } from "@/api/mappers/operations";

/** Spec 119 US3: freshness badges, filters and dashboard links. */

const state = { requests: [] as string[], failConfigs: false };
const HOURS_AGO = () => new Date(Date.now() - 3 * 3_600_000).toISOString();

const pageOf = (data: unknown[]) => ({
  data,
  pagination: { page: 1, pageSize: 25, total: data.length, pageCount: 1, hasNext: false },
});

const config = (id: string, label: string, freshness: unknown) => ({
  id, importerName: "github", label, scope: {}, schedule: "0 * * * *", enabled: true,
  credentialIds: [], credentials: null, agentId: null, agent: null, agentIncompatible: false,
  secretRefsDeprecated: false, lastRun: null, runHistory: [], freshness,
});

const source = (id: string, label: string, freshness: unknown) => ({
  id, importerName: "github", externalIdentity: `github:${id}`, label, status: "ACTIVE",
  boundConfig: null, lastCompletedRunAt: HOURS_AGO(), freshness,
  activeComponentMemberships: 0, activeInstanceMemberships: 0,
  createdAt: HOURS_AGO(), updatedAt: HOURS_AGO(),
});

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  api: vi.fn(async (path: string) => {
    state.requests.push(path);
    const route = path.split("?")[0]!;
    if (route === "/auth/session") {
      return { user: { id: "u1", username: "u", displayName: "U", role: "VIEWER" } };
    }
    if (route === "/importer-configs") {
      if (state.failConfigs) throw { code: "INTERNAL_ERROR", message: "boom" };
      return pageOf([
        config("a", "old-scan", { state: "STALE", lastCompletedRunAt: HOURS_AGO() }),
        config("b", "retired-scan", null),
      ]);
    }
    if (route === "/importer-sources") {
      return pageOf([source("s1", "old-source", { state: "STALE", lastCompletedRunAt: HOURS_AGO() })]);
    }
    throw { code: "NOT_FOUND", message: path };
  }),
}));

function wrap(el: React.ReactElement, at = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <TooltipProvider>{el}</TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}

const cardOf = (label: string) =>
  screen.getByRole("link", { name: label }).closest("li")!.textContent!;

beforeEach(() => {
  state.requests = [];
  state.failConfigs = false;
});
afterEach(cleanup);

describe("freshness (spec 119 US3)", () => {
  it("badges importer cards with the age; no badge for a retired source", async () => {
    wrap(<UxImportersPage />);
    await screen.findByRole("link", { name: "old-scan" });
    expect(cardOf("old-scan")).toMatch(/Stale.*3 hr\. ago/);
    expect(cardOf("retired-scan")).not.toMatch(/Stale|Fresh|Never imported/);
  });

  it("keeps the loaded importer rows when a refresh fails, and offers retry", async () => {
    const client = wrap(<UxImportersPage />);
    await screen.findByRole("link", { name: "old-scan" });
    state.failConfigs = true;
    await client.refetchQueries({ queryKey: ["importer-configs"] });
    expect(await screen.findByText(/could not be refreshed/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "old-scan" })).toBeTruthy();
    state.failConfigs = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.queryByText(/could not be refreshed/)).toBeNull());
  });

  it("sends the importer list freshness filter from the URL", async () => {
    wrap(<UxImportersPage />, "/importers?freshness=NEVER_IMPORTED");
    await waitFor(() =>
      expect(state.requests.some((r) => r.includes("freshness=NEVER_IMPORTED"))).toBe(true),
    );
  });

  it("badges source rows and sends the source list filter", async () => {
    wrap(<UxSourcesPage />, "/sources?freshness=STALE");
    const row = (await screen.findByRole("link", { name: "old-source" })).closest("tr")!;
    expect(row.textContent).toMatch(/Stale.*3 hr\. ago/);
    expect(state.requests.some((r) => r.includes("freshness=STALE"))).toBe(true);
  });

  it("shows freshness on source detail", () => {
    wrap(
      <SourceDetail
        source={mapImporterSource(
          source("s1", "old-source", { state: "STALE", lastCompletedRunAt: HOURS_AGO() }) as never,
        )}
        runs={[]}
        memberships={undefined}
        events={[]}
      />,
    );
    expect(screen.getByText("Freshness")).toBeTruthy();
    expect(screen.getByText("Stale")).toBeTruthy();
  });

  it("links every dashboard freshness count to its filtered list", () => {
    wrap(
      <FreshnessCard
        freshness={{
          sources: { FRESH: 1, STALE: 2, UNSCHEDULED: 3, NEVER_IMPORTED: 4, UNMONITORED: 5 },
          neverImportedConfigs: 6,
        }}
      />,
    );
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([
      "/sources?freshness=FRESH",
      "/sources?freshness=STALE",
      "/sources?freshness=UNSCHEDULED",
      "/sources?freshness=NEVER_IMPORTED",
      "/sources?freshness=UNMONITORED",
      "/importers?freshness=NEVER_IMPORTED",
    ]);
  });
});
