import type { FastifyInstance, FastifyReply } from "fastify";
import type { AuthenticatedRequest } from "../plugins/session.js";
import { getDashboardSummary } from "../services/dashboard-service.js";

/**
 * GET /api/v1/dashboard/summary — read-only aggregates for the
 * health-and-attention dashboard (spec 004 / contracts/api.md).
 * Side-effect-free GET (ADR-094); authenticated (ADR-054/097).
 */
export async function dashboardRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    "/dashboard/summary",
    { preHandler: [app.verifySession] },
    async (req: AuthenticatedRequest, reply: FastifyReply) => {
      // ADR-142 d5: credential and agent items are ADMIN-only data.
      const summary = await getDashboardSummary({
        includeAdminItems: req.user?.role === "ADMIN",
      });
      return reply.status(200).send(summary);
    },
  );
}
