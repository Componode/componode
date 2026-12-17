import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";

/**
 * Spec 096 / ADR-137: acknowledge a Certificate Component's change so its
 * Needs-attention entry clears. Invalidates the dashboard and component reads.
 */
export function useAcknowledgeCertificate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (componentId: string) =>
      api<{ component: { id: string; details: Record<string, unknown> } }>(
        `/components/${componentId}/certificate/acknowledge`,
        { method: "POST", body: JSON.stringify({}) },
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["components"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
}
