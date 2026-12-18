import type { FastifyInstance } from "fastify";
import { listHubTargetsQuerySchema } from "@componode/core";
import { requireRole } from "../plugins/rbac.js";
import { validationFailed } from "./route-helpers.js";
import { listTargets } from "../services/hub-target-service.js";

// Spec 104 FR-006 — read-only combined list over every target kind. Per-kind
// management stays on /docker-targets and /openshift-targets.
export async function hubTargetRoutes(app: FastifyInstance) {
  app.get("/hub-targets", { preHandler: [app.verifySession, requireRole("importer:target:read")] }, async (req, reply) => {
    const p = listHubTargetsQuerySchema.safeParse(req.query);
    if (!p.success) return validationFailed(reply, p.error.issues);
    const { kind, ...query } = p.data;
    return listTargets(kind, query);
  });
}
