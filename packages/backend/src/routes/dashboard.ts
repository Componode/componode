import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { listAttentionQuerySchema } from "@componode/core";
import { getDashboardSummary } from "../services/dashboard-service.js";
import { listAttention } from "../services/attention-service.js";
import { isAdmin } from "../services/role-redaction.js";
import { validationFailed } from "./route-helpers.js";

/**
 * GET /api/v1/dashboard/summary — read-only aggregates for the
 * health-and-attention dashboard (spec 004 / contracts/api.md).
 * Side-effect-free GET (ADR-094); authenticated (ADR-054/097).
 */
export async function dashboardRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/dashboard/summary",
    { preHandler: [app.verifySession] },
    async (_req: FastifyRequest, reply: FastifyReply) =>
      reply.status(200).send(await getDashboardSummary()),
  );

  // Spec 119: the attention worklist. Side-effect-free; role filtering happens
  // before paging and totals (ADR-142 d5).
  app.get(
    "/dashboard/attention",
    { preHandler: [app.verifySession] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const parsed = listAttentionQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return validationFailed(reply, parsed.error.issues);
      }
      const result = await listAttention(parsed.data, { includeAdminItems: isAdmin(req) });
      return reply.status(200).send(result);
    },
  );
}
