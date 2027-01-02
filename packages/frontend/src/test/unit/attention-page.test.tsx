import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import { UxAttentionPage } from "@/ux/app/attention";
import { SEGMENT_LABELS } from "@/ux/lib/nav";

/** Spec 119 US1: the full attention worklist. */

const state = {
  requests: [] as string[],
  role: "ADMIN",
  /** A page the server never answers, to hold the clamp in flight. */
  hang: null as null | string,
  fail: null as null | { code: string; message: string },
  total: 60,
};

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  api: vi.fn(async (path: string) => {
    if (path === "/auth/session") return { user: { id: "u1", role: state.role } };
    state.requests.push(path);
    if (state.hang && path.includes(state.hang)) await new Promise(() => {});
    if (state.fail) throw state.fail;
    const q = new URLSearchParams(path.split("?")[1]);
    const page = Number(q.get("page") ?? 1);
    const pageCount = Math.ceil(state.total / 25);
    return {
      data:
        state.total === 0 || page > pageCount
          ? []
          : [
              {
                key: "importer:1",
                kind: "FAILED_RUN",
                kinds: ["FAILED_RUN"],
                label: "org-scan",
                detail: "Authentication failed",
                href: "/importers/1/runs/2",
                at: null,
                failureCount: 3,
                owner: null,
                affectedProducts: null,
              },
            ],
      pagination: { page, pageSize: 25, total: state.total, pageCount, hasNext: page < pageCount },
      importerIssues: 1,
    };
  }),
}));

let search = "";
function Location() {
  search = useLocation().search;
  return null;
}

function renderAt(url: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <TooltipProvider>
          <UxAttentionPage />
          <Location />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const lastQuery = () => new URLSearchParams(state.requests.at(-1)!.split("?")[1]);

beforeEach(() => {
  state.requests = [];
  state.fail = null;
  state.total = 60;
  state.role = "ADMIN";
  state.hang = null;
});
afterEach(cleanup);

describe("attention page (spec 119)", () => {
  it("has a breadcrumb label", () => {
    expect(SEGMENT_LABELS.attention).toBe("Attention");
  });

  it("reads one page with the default order and lists the row", async () => {
    renderAt("/attention");
    expect(await screen.findByText("org-scan")).toBeTruthy();
    expect(screen.getByText("3 failed runs")).toBeTruthy();
    expect(state.requests).toEqual(["/dashboard/attention"]);
    expect(screen.getByText("1–25 of 60")).toBeTruthy();
  });

  it("sends kind, search, sort and page from the URL", async () => {
    renderAt(
      "/attention?kind=FAILED_RUN,STALE_SOURCE,OFFLINE_AGENT&q=org&sort=latest&order=desc&page=2",
    );
    await screen.findByText("org-scan");
    const q = lastQuery();
    expect(q.get("kind")).toBe("FAILED_RUN,STALE_SOURCE,OFFLINE_AGENT");
    expect(q.get("search")).toBe("org");
    expect(q.get("sort")).toBe("latest");
    expect(q.get("order")).toBe("desc");
    expect(q.get("page")).toBe("2");
    expect(screen.getByRole("combobox", { name: "Kind" }).textContent).toContain(
      "Importer issues",
    );
  });

  it("ignores an unknown kind in the URL", async () => {
    renderAt("/attention?kind=NOPE");
    await screen.findByText("org-scan");
    expect(state.requests).toEqual(["/dashboard/attention"]);
  });

  it("writes the search to the URL and resets the page", async () => {
    renderAt("/attention?page=2");
    await screen.findByText("org-scan");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "edge" } });
    await waitFor(() => expect(lastQuery().get("search")).toBe("edge"));
    expect(search).toBe("?q=edge");
  });

  it("clamps a page past the end", async () => {
    renderAt("/attention?page=9");
    await waitFor(() => expect(search).toBe("?page=3"));
    expect(await screen.findByText("org-scan")).toBeTruthy();
  });

  it("never says nothing needs attention while a page past the end is clamped", async () => {
    state.hang = "page=3";
    renderAt("/attention?page=9");
    await waitFor(() => expect(search).toBe("?page=3"));
    expect(screen.queryByText("Nothing needs attention")).toBeNull();
  });

  const kindOptions = async () => {
    await screen.findByText("org-scan");
    fireEvent.click(screen.getByRole("combobox", { name: "Kind" }));
    return (await screen.findAllByRole("option")).map((o) => o.textContent);
  };

  it("offers agent and credential kinds to ADMIN", async () => {
    renderAt("/attention");
    await waitFor(async () => expect(await kindOptions()).toContain("Agent offline"));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toContain("Credential expiring");
  });

  it.each(["EDITOR", "VIEWER"])("offers no admin-only kind to %s", async (role) => {
    state.role = role;
    renderAt("/attention");
    const options = await kindOptions();
    expect(options).toContain("Importer issues");
    expect(options).not.toContain("Agent offline");
    expect(options).not.toContain("Credential expiring");
  });

  it("says nothing needs attention when the list is empty", async () => {
    state.total = 0;
    renderAt("/attention");
    expect(await screen.findByText("Nothing needs attention")).toBeTruthy();
  });

  it("says no matches when a filtered list is empty", async () => {
    state.total = 0;
    renderAt("/attention?kind=STALE_SOURCE");
    expect(await screen.findByText("No items match")).toBeTruthy();
    expect(screen.queryByText("Nothing needs attention")).toBeNull();
  });

  it("shows a failed read as an error", async () => {
    state.fail = { code: "INTERNAL_ERROR", message: "boom" };
    renderAt("/attention");
    expect(await screen.findByText("boom")).toBeTruthy();
    expect(screen.queryByText("Nothing needs attention")).toBeNull();
  });

  it("shows a forbidden read as no access", async () => {
    state.fail = { code: "AUTH_FORBIDDEN", message: "Forbidden" };
    renderAt("/attention");
    expect(await screen.findByText(/don't have access/i)).toBeTruthy();
  });
});
