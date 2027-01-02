import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import { CommandMenuProvider } from "@/ux/components/app/command-menu";
import { SessionProvider } from "@/ux/components/app/session-context";
import { UxImportersPage } from "@/ux/app/importers/index";
import { UxImporterDetailPage } from "@/ux/app/importers/$id";
import { UxRunDetailPage } from "@/ux/app/importers/$id.runs.$runId";
import { routes } from "@/routes";

/**
 * Spec 118: which reads the importer screens send and which actions they
 * offer per role. Only the HTTP client is faked.
 */

const state = {
  role: "VIEWER",
  requests: [] as string[],
  /** Agent-bound config: non-admins receive the id but no agent record. */
  agentBound: false,
  runStatus: "FAILED",
  enabled: true,
  lastRun: null as unknown,
};

const pageOf = (data: unknown[]) => ({
  data,
  pagination: { page: 1, pageSize: 25, total: data.length, pageCount: 1, hasNext: false },
});

const isAdmin = () => state.role === "ADMIN";

const config = () => ({
  id: "cfg1",
  importerName: "github",
  label: "org-scan",
  scope: {},
  schedule: null,
  enabled: state.enabled,
  credentialIds: ["c1"],
  agentId: state.agentBound ? "agent-uuid-1" : null,
  agent: state.agentBound && isAdmin() ? { id: "agent-uuid-1", name: "edge-agent", status: "OFFLINE" } : null,
  agentIncompatible: false,
  secretRefsDeprecated: true,
  credentials: isAdmin() ? [{ id: "c1", label: "org-token" }] : null,
  lastRun: state.lastRun,
  runHistory: [],
});

const run = () => ({
  id: "run1",
  configId: "cfg1",
  status: state.runStatus,
  triggeredBy: null,
  startedAt: "2026-11-01T10:00:00Z",
  completedAt: null,
  assetsProcessed: 0,
  assetsCreated: 0,
  assetsUpdated: 0,
  instancesOrphaned: 0,
  componentsRetired: 0,
  credentialIds: ["c1"],
  errorType: state.runStatus === "FAILED" ? "CREDENTIAL_REVOKED" : null,
  errorMessage: state.runStatus === "FAILED" ? "Credential problem" : null,
  agentId: state.agentBound ? "agent-uuid-1" : null,
  agentName: state.agentBound && isAdmin() ? "edge-agent" : null,
});

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  api: vi.fn(async (path: string) => {
    state.requests.push(path);
    const route = path.split("?")[0]!;
    if (route === "/auth/session") {
      return { user: { id: "u1", username: "u", displayName: "U", role: state.role } };
    }
    if (route === "/credentials") {
      if (!isAdmin()) throw { code: "AUTH_FORBIDDEN", message: "Forbidden" };
      return pageOf([{ id: "c1", label: "org-token" }]);
    }
    if (route === "/importer-configs") return pageOf([config()]);
    if (route === "/importer-configs/cfg1") return { config: config() };
    if (route === "/importer-configs/cfg1/runs") return pageOf([run()]);
    if (route === "/importer-configs/cfg1/runs/run1") return { run: run() };
    if (route === "/importer-configs/cfg1/runs/run1/errors") return pageOf([]);
    if (route === "/importer-configs/cfg1/runs/run1/changes") return { ...pageOf([]), errors: [] };
    if (route === "/users") return { users: [] };
    if (route === "/settings/importer-policy") return { policy: { requireOpenshiftTarget: false } };
    if (route.endsWith("/run-aggregates")) return { days: [] };
    throw { code: "NOT_FOUND", message: path };
  }),
}));

function wrap(el: React.ReactNode, at = "/", path = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[at]}>
        <TooltipProvider>
          <Routes>
            <Route path={path} element={el} />
          </Routes>
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const detailPage = () => wrap(<UxImporterDetailPage />, "/importers/cfg1", "/importers/:id");
const runPage = () => wrap(<UxRunDetailPage />, "/importers/cfg1/runs/run1", "/importers/:id/runs/:runId");

const askedCredentials = () => state.requests.some((r) => r.split("?")[0] === "/credentials");
const askedUsers = () => state.requests.some((r) => r.split("?")[0] === "/users");
const button = (name: string) => screen.queryByRole("button", { name });
const link = (name: string) => screen.queryByRole("link", { name });

/** The role arrives with the session read, after the first paint. */
const settled = async () => {
  await waitFor(() => expect(state.requests).toContain("/auth/session"));
  await new Promise((r) => setTimeout(r, 20));
};

beforeEach(() => {
  state.requests = [];
  state.role = "VIEWER";
  state.agentBound = false;
  state.runStatus = "FAILED";
  state.enabled = true;
  state.lastRun = null;
});
afterEach(cleanup);

const ROLES = [
  { role: "VIEWER", canRun: false, canManage: false },
  { role: "EDITOR", canRun: true, canManage: false },
  { role: "ADMIN", canRun: true, canManage: true },
];

describe.each(ROLES)("$role importer screens (spec 118)", ({ role, canRun, canManage }) => {
  beforeEach(() => {
    state.role = role;
  });

  it("list offers only permitted actions", async () => {
    wrap(<UxImportersPage />);
    await screen.findByRole("link", { name: "org-scan" });
    await settled();
    await waitFor(() => expect(Boolean(link("Add importer"))).toBe(canManage));
    expect(Boolean(link("Guided Docker setup"))).toBe(canManage);
    expect(Boolean(screen.queryByRole("switch"))).toBe(canManage);
    expect(Boolean(button("Run now"))).toBe(canRun);
    // The label comes with the row; no role reads the credential list.
    expect(askedCredentials()).toBe(false);
    expect(Boolean(screen.queryByText("org-token"))).toBe(canManage);
  });

  it("list labels a paused importer for roles without the switch", async () => {
    state.enabled = false;
    wrap(<UxImportersPage />);
    await screen.findByRole("link", { name: "org-scan" });
    await settled();
    await waitFor(() => expect(Boolean(screen.queryByRole("switch"))).toBe(canManage));
    // The status filter also says "Paused", so look inside the card.
    const card = screen.getByRole("link", { name: "org-scan" }).closest("li")!;
    expect(card.textContent?.includes("Paused")).toBe(!canManage);
  });

  it("detail renders with permitted actions and reads", async () => {
    detailPage();
    await screen.findByText("The last run failed");
    await settled();
    await waitFor(() => expect(Boolean(link("Configure"))).toBe(canManage));
    expect(Boolean(button("Convert secrets"))).toBe(canManage);
    expect(Boolean(button("Run now"))).toBe(canRun);
    expect(askedCredentials()).toBe(canManage);
    expect(askedUsers()).toBe(canManage);
    if (canManage) {
      expect(await screen.findByText(/Rotate the credential “org-token”/)).toBeTruthy();
    } else {
      expect(screen.queryByText("Credential")).toBeNull();
      expect(screen.queryByText(/Rotate the credential/)).toBeNull();
      expect(screen.getByText(/Ask an administrator/)).toBeTruthy();
    }
  });

  it("detail names the agent only for ADMIN", async () => {
    state.agentBound = true;
    detailPage();
    await screen.findByText("The last run failed");
    await settled();
    expect(screen.queryByText("Hub (in-process)")).toBeNull();
    if (canManage) {
      expect(await screen.findByRole("link", { name: "edge-agent" })).toBeTruthy();
    } else {
      expect(screen.getByText("Import agent")).toBeTruthy();
      expect(link("edge-agent")).toBeNull();
    }
  });

  it("run page offers Cancel run and names the agent only when permitted", async () => {
    state.agentBound = true;
    state.runStatus = "PENDING";
    runPage();
    await screen.findByText("Timing");
    await settled();
    await waitFor(() => expect(Boolean(button("Cancel run"))).toBe(canRun));
    expect(askedCredentials()).toBe(canManage);
    expect(askedUsers()).toBe(canManage);
    if (canManage) {
      expect(await screen.findByRole("link", { name: "edge-agent" })).toBeTruthy();
      expect(screen.getByText("Credential")).toBeTruthy();
    } else {
      expect(screen.getByText("Import agent")).toBeTruthy();
      expect(document.body.textContent).not.toContain("agent-uuid-1");
      expect(screen.queryByText("Credential")).toBeNull();
    }
  });

  it("command menu offers Add importer to ADMIN only", async () => {
    wrap(
      <SessionProvider>
        <CommandMenuProvider>
          <div>shell</div>
        </CommandMenuProvider>
      </SessionProvider>,
    );
    await screen.findByText("shell");
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    await screen.findByText("Light theme");
    expect(Boolean(screen.queryByText("Add importer"))).toBe(canManage);
    expect(Boolean(screen.queryByText("Create product"))).toBe(canRun);
  });

  it.each(["importers/new", "importers/:id/edit"])("route %s is ADMIN-only", async (path) => {
    const element = routes.find((r) => r.path === "/")!.children!.find((r) => r.path === path)!.element;
    wrap(element, `/${path.replace(":id", "cfg1")}`, `/${path}`);
    await settled();
    await waitFor(() =>
      expect(Boolean(screen.queryByText(/have access to this page/))).toBe(!canManage),
    );
    if (!canManage) expect(askedCredentials()).toBe(false);
  });
});

it("list renders while the latest run has not completed", async () => {
  state.lastRun = { id: "run1", status: "RUNNING", completedAt: null, assetsProcessed: 3 };
  wrap(<UxImportersPage />);
  expect(await screen.findByText(/3 assets/)).toBeTruthy();
});
