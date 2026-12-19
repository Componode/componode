import type { FastifyInstance, FastifyReply } from "fastify";
import { createHubTargetSchema, listHubTargetsQuerySchema, probeHubTargetSchema, testHubTargetSchema, updateHubTargetSchema } from "@componode/core";
import type { AuthenticatedRequest } from "../plugins/session.js";
import { requireRole } from "../plugins/rbac.js";
import { toActor } from "../services/actor.js";
import { validationFailed } from "./route-helpers.js";
import * as svc from "../services/hub-target-service.js";

// Spec 107 / ADR-139 — canonical management API for every Hub target kind.
// `/docker-targets*` and `/openshift-targets*` remain permanent aliases.
const missing = (reply: FastifyReply) => reply.status(404).send({ code: "TARGET_NOT_FOUND", message: "Target not found" });
const idOf = (req: unknown) => (req as { params: { id: string } }).params.id;

export async function hubTargetRoutes(app: FastifyInstance) {
  const pre = (perm: string) => ({ preHandler: [app.verifySession, requireRole(perm as never)] });

  app.get("/hub-targets", pre("importer:target:read"), async (req, reply) => {
    const p = listHubTargetsQuerySchema.safeParse(req.query);
    if (!p.success) return validationFailed(reply, p.error.issues);
    const { kind, ...query } = p.data;
    return svc.listTargets(kind, query);
  });
  app.get("/hub-targets/kinds", pre("importer:target:read"), async () => ({ kinds: await svc.listKinds() }));
  app.post("/hub-targets", pre("importer:target:create"), async (req: AuthenticatedRequest, reply) => {
    const p = createHubTargetSchema.safeParse(req.body);
    if (!p.success) return validationFailed(reply, p.error.issues);
    const { kind, ...input } = p.data;
    return reply.status(201).send({ target: await svc.createTarget(kind, input, toActor(req)) });
  });
  app.post("/hub-targets/probe", pre("importer:target:test"), async (req, reply) => {
    const p = probeHubTargetSchema.safeParse(req.body);
    if (!p.success) return validationFailed(reply, p.error.issues);
    return svc.probeTarget(p.data);
  });
  app.get("/hub-targets/:id", pre("importer:target:read"), async (req, reply) => {
    const kind = await svc.kindOfTarget(idOf(req));
    const target = kind ? await svc.getTarget(kind, idOf(req)) : null;
    if (!kind || !target) return missing(reply);
    return { target, usage: { configCount: await svc.countTargetUsage(kind, target.targetId) } };
  });
  app.patch("/hub-targets/:id", pre("importer:target:update"), async (req: AuthenticatedRequest, reply) => {
    const p = updateHubTargetSchema.safeParse(req.body);
    if (!p.success) return validationFailed(reply, p.error.issues);
    const kind = await svc.kindOfTarget(idOf(req));
    const target = kind ? await svc.updateTarget(kind, idOf(req), p.data, toActor(req)) : null;
    return target ? { target } : missing(reply);
  });
  for (const [action, enabled] of [["enable", true], ["disable", false]] as const) {
    app.post(`/hub-targets/:id/${action}`, pre("importer:target:update"), async (req: AuthenticatedRequest, reply) => {
      const kind = await svc.kindOfTarget(idOf(req));
      const target = kind ? await svc.setTargetEnabled(kind, idOf(req), enabled, toActor(req)) : null;
      return target ? { target } : missing(reply);
    });
  }
  app.post("/hub-targets/:id/test", pre("importer:target:test"), async (req: AuthenticatedRequest, reply) => {
    const p = testHubTargetSchema.safeParse(req.body ?? {});
    if (!p.success) return validationFailed(reply, p.error.issues);
    const kind = await svc.kindOfTarget(idOf(req));
    if (!kind) return missing(reply);
    return svc.testTarget(kind, idOf(req), p.data, toActor(req));
  });
  app.delete("/hub-targets/:id", pre("importer:target:delete"), async (req: AuthenticatedRequest, reply) => {
    const kind = await svc.kindOfTarget(idOf(req));
    const target = kind ? await svc.deleteTarget(kind, idOf(req), toActor(req)) : null;
    return target ? reply.status(204).send() : missing(reply);
  });
}
