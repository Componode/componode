import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { MutationObserver, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "@/app";
import { useTriggerImportRun } from "@/api/hooks/importers";

/** Spec 119: counts and rows must not outlive the change that moved them. */

vi.mock("@/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/api/client")>()),
  api: vi.fn(async () => ({ runId: "r1" })),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), warning: vi.fn() } }));

const invalidated = (client: QueryClient, key: unknown[]) =>
  client.getQueryState(key)?.isInvalidated;

afterEach(cleanup);

describe("refresh after mutations (spec 119)", () => {
  it("invalidates the dashboard reads after any successful mutation", async () => {
    const client = createQueryClient();
    client.setQueryData(["dashboard", "summary"], {});
    client.setQueryData(["dashboard", "attention", {}], {});
    await new MutationObserver(client, { mutationFn: async () => 1 }).mutate();
    expect(invalidated(client, ["dashboard", "summary"])).toBe(true);
    expect(invalidated(client, ["dashboard", "attention", {}])).toBe(true);
  });

  it("leaves them alone when the mutation fails", async () => {
    const client = createQueryClient();
    client.setQueryData(["dashboard", "summary"], {});
    const failing = new MutationObserver(client, {
      mutationFn: async () => {
        throw { code: "INTERNAL_ERROR", message: "boom" };
      },
    });
    await expect(failing.mutate()).rejects.toBeTruthy();
    expect(invalidated(client, ["dashboard", "summary"])).toBe(false);
  });

  it("refreshes the importer list after Run now", async () => {
    const client = new QueryClient();
    client.setQueryData(["importer-configs", "list", {}], {});
    const { result } = renderHook(() => useTriggerImportRun(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    await result.current.mutateAsync("cfg1");
    expect(invalidated(client, ["importer-configs", "list", {}])).toBe(true);
  });
});
