import type { FastifyInstance } from "fastify";
import { createOpenshiftTargetSchema, listOpenshiftTargetsQuerySchema, testOpenshiftTargetSchema, updateOpenshiftTargetSchema } from "@componode/core";
import { registerKindAliasRoutes } from "./target-route-helpers.js";

// Permanent alias of the canonical /hub-targets API for kind OPENSHIFT (spec 104, spec 107 / ADR-139).
export async function openshiftTargetRoutes(app: FastifyInstance) {
  registerKindAliasRoutes(app, {
    kind: "OPENSHIFT",
    prefix: "/openshift-targets",
    label: "OpenShift",
    schemas: { list: listOpenshiftTargetsQuerySchema, create: createOpenshiftTargetSchema, update: updateOpenshiftTargetSchema, test: testOpenshiftTargetSchema },
    includeUsage: true,
  });
}
