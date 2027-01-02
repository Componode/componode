import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { TooltipProvider } from "@/ux/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/ux/components/ui/sidebar";

const suggestionsQuery = vi.fn();
const agentsQuery = vi.fn();
const logoutMutation = vi.fn();
const setCommandOpen = vi.fn();

vi.mock("@/api/hooks/suggestions", () => ({
  useSuggestions: (...args: unknown[]) => suggestionsQuery(...args),
}));
vi.mock("@/api/hooks/agents", () => ({
  useAgents: (...args: unknown[]) => agentsQuery(...args),
}));
vi.mock("@/api/hooks/auth", () => ({
  useLogout: () => ({ mutate: logoutMutation, isPending: false }),
}));
vi.mock("@/ux/components/app/session-context", () => ({
  useSession: () => ({
    user: {
      id: "u1",
      username: "admin",
      displayName: "Admin User",
      email: "admin@example.test",
      role: "ADMIN",
      isActive: true,
      lastActiveAt: null,
      createdAt: "2026-01-01T00:00:00Z",
    },
  }),
}));
vi.mock("@/ux/components/app/command-menu", () => ({
  useCommandMenu: () => ({ setOpen: setCommandOpen }),
}));

import { AppSidebar } from "@/ux/components/app/app-sidebar";

const MOBILE_WIDTH = 767;
const DESKTOP_WIDTH = 1280;
let originalInnerWidth: number;

const wrap = (children: ReactNode, entry = "/") =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <TooltipProvider>{children}</TooltipProvider>
    </MemoryRouter>,
  );

const openMobileDrawer = async (children: ReactNode = null, entry = "/") => {
  wrap(
    <SidebarProvider>
      <SidebarTrigger />
      {children}
      <AppSidebar />
    </SidebarProvider>,
    entry,
  );
  fireEvent.click(screen.getByRole("button", { name: "Toggle Sidebar" }));
  return screen.findByRole("dialog", { name: "Sidebar" });
};

beforeEach(() => {
  originalInnerWidth = window.innerWidth;
  Object.defineProperty(window, "innerWidth", {
    value: MOBILE_WIDTH,
    writable: true,
    configurable: true,
  });
  suggestionsQuery.mockReturnValue({ data: { items: [], total: 0 }, isPending: false });
  agentsQuery.mockReturnValue({ data: undefined, isPending: false });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  Object.defineProperty(window, "innerWidth", {
    value: originalInnerWidth,
    writable: true,
    configurable: true,
  });
});

describe("mobile navigation drawer closes on navigation (spec 095)", () => {
  it("closes the drawer when a primary nav link is activated", async () => {
    const drawer = await openMobileDrawer();

    fireEvent.click(within(drawer).getByRole("link", { name: "Components" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Sidebar" })).toBeNull(),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Toggle Sidebar" }),
      ),
    );
  });

  it("closes the drawer when the activated link targets the current route", async () => {
    const drawer = await openMobileDrawer(null, "/components");

    fireEvent.click(within(drawer).getByRole("link", { name: "Components" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Sidebar" })).toBeNull(),
    );
  });

  it("closes the drawer when the brand link is activated", async () => {
    const drawer = await openMobileDrawer(null, "/components");

    fireEvent.click(within(drawer).getByRole("link", { name: /Componode/ }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Sidebar" })).toBeNull(),
    );
  });

  it("closes the drawer when navigation happens outside the drawer content", async () => {
    await openMobileDrawer(<Link to="/products">Outside jump</Link>, "/components");

    fireEvent.click(
      screen.getByRole("link", { name: "Outside jump", hidden: true }),
    );

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Sidebar" })).toBeNull(),
    );
  });

  it("closes the drawer when a portaled user-menu link targets the current route", async () => {
    const drawer = await openMobileDrawer(null, "/settings/profile");

    const menuTrigger = within(drawer).getByRole("button", {
      name: /Admin User/,
    });
    fireEvent.pointerDown(menuTrigger);
    fireEvent.click(menuTrigger);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Profile" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Sidebar" })).toBeNull(),
    );
  });

  it("keeps explicit dismissal working", async () => {
    const drawer = await openMobileDrawer();

    fireEvent.click(within(drawer).getByRole("button", { name: "Close" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Sidebar" })).toBeNull(),
    );
  });

  it("does not mount the drawer on desktop", async () => {
    Object.defineProperty(window, "innerWidth", {
      value: DESKTOP_WIDTH,
      writable: true,
      configurable: true,
    });
    wrap(
      <SidebarProvider>
        <SidebarTrigger />
        <AppSidebar />
      </SidebarProvider>,
    );

    expect(screen.queryByRole("dialog", { name: "Sidebar" })).toBeNull();
  });
});
