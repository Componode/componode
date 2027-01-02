import { describe, it, expect, vi, beforeEach } from "vitest";
import { toast } from "sonner";
import { handleGlobalError } from "@/app";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), warning: vi.fn() } }));

describe("global error toast", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the permission message for a 403 from the API", () => {
    handleGlobalError({ code: "AUTH_FORBIDDEN", message: "Forbidden", status: 403 });
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("You don't have permission to do that.");
  });
});
