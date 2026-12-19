import type { FastifyInstance, FastifyReply } from "fastify";
import type { ZodType } from "zod";
import type { HubTargetKind } from "@componode/core";
import type { AuthenticatedRequest } from "../plugins/session.js";
import { requireRole } from "../plugins/rbac.js";
import { toActor } from "../services/actor.js";
import { validationFailed } from "./route-helpers.js";
import * as svc from "../services/hub-target-service.js";

const pre = (app: FastifyInstance, perm: string) => ({ preHandler: [app.verifySession, requireRole(perm as never)] });
const idOf = (req: unknown) => (req as { params: { id: string } }).params.id;

export interface AliasRouteOptions {
  kind: HubTargetKind;
  /** Alias path prefix, e.g. `/docker-targets`. */
  prefix: string;
  /** Singular label in the 404 message, e.g. `Docker`. */
  label: string;
  schemas: { list: ZodType; create: ZodType; update: ZodType; test: ZodType };
  /** Detail response carries `usage.configCount` (OpenShift alias). */
  includeUsage: boolean;
  /** Probe body schema; present only for kinds with the probe alias. */
  probe?: ZodType;
}

/**
 * Permanent per-kind alias routes (spec 107, ADR-139): the historical
 * `/docker-targets*` and `/openshift-targets*` URL sets keep their exact
 * schemas, response shapes and permissions but call the generic service with a
 * fixed kind.
 */
export function registerKindAliasRoutes(app: FastifyInstance, o: AliasRouteOptions) {
  const { kind, prefix } = o;
  const missing = (reply: FastifyReply) => reply.status(404).send({ code: "TARGET_NOT_FOUND", message: `${o.label} target not found` });

  app.get(prefix, pre(app, "importer:target:read"), async (req, reply) => {
    const p = o.schemas.list.safeParse(req.query);
    if (!p.success) return validationFailed(reply, p.error.issues);
    return svc.listTargets(kind, p.data as svc.ListQuery);
  });
  app.post(prefix, pre(app, "importer:target:create"), async (req: AuthenticatedRequest, reply) => {
    const p = o.schemas.create.safeParse(req.body);
    if (!p.success) return validationFailed(reply, p.error.issues);
    return reply.status(201).send({ target: await svc.createTarget(kind, p.data as never, toActor(req)) });
  });
  if (o.probe) {
    const probeSchema = o.probe;
    app.post(`${prefix}/probe`, pre(app, "importer:target:test"), async (req, reply) => {
      const p = probeSchema.safeParse(req.body);
      if (!p.success) return validationFailed(reply, p.error.issues);
      return svc.probeTarget({ ...(p.data as object), kind } as never);
    });
  }
  app.get(`${prefix}/:id`, pre(app, "importer:target:read"), async (req, reply) => {
    const target = await svc.getTarget(kind, idOf(req));
    if (!target) return missing(reply);
    return o.includeUsage ? { target, usage: { configCount: await svc.countTargetUsage(kind, target.targetId) } } : { target };
  });
  app.patch(`${prefix}/:id`, pre(app, "importer:target:update"), async (req: AuthenticatedRequest, reply) => {
    const p = o.schemas.update.safeParse(req.body);
    if (!p.success) return validationFailed(reply, p.error.issues);
    const target = await svc.updateTarget(kind, idOf(req), p.data as never, toActor(req));
    return target ? { target } : missing(reply);
  });
  for (const [action, enabled] of [["enable", true], ["disable", false]] as const) {
    app.post(`${prefix}/:id/${action}`, pre(app, "importer:target:update"), async (req: AuthenticatedRequest, reply) => {
      const target = await svc.setTargetEnabled(kind, idOf(req), enabled, toActor(req));
      return target ? { target } : missing(reply);
    });
  }
  app.post(`${prefix}/:id/test`, pre(app, "importer:target:test"), async (req: AuthenticatedRequest, reply) => {
    const p = o.schemas.test.safeParse(req.body ?? {});
    if (!p.success) return validationFailed(reply, p.error.issues);
    return svc.testTarget(kind, idOf(req), p.data as never, toActor(req));
  });
  app.delete(`${prefix}/:id`, pre(app, "importer:target:delete"), async (req: AuthenticatedRequest, reply) => {
    const target = await svc.deleteTarget(kind, idOf(req), toActor(req));
    return target ? reply.status(204).send() : missing(reply);
  });
}
