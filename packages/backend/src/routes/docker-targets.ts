import type { FastifyInstance } from "fastify";
import { createDockerTargetSchema, listDockerTargetsQuerySchema, probeDockerTargetSchema, testDockerTargetSchema, updateDockerTargetSchema } from "@componode/core";
import { registerKindAliasRoutes } from "./target-route-helpers.js";

// Permanent alias of the canonical /hub-targets API for kind DOCKER (spec 107, ADR-139).
export async function dockerTargetRoutes(app: FastifyInstance) {
  registerKindAliasRoutes(app, {
    kind: "DOCKER",
    prefix: "/docker-targets",
    label: "Docker",
    schemas: { list: listDockerTargetsQuerySchema, create: createDockerTargetSchema, update: updateDockerTargetSchema, test: testDockerTargetSchema },
    includeUsage: false,
    probe: probeDockerTargetSchema,
  });
}
