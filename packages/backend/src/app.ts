import Fastify, {
  type FastifyInstance,
  type FastifyLoggerOptions,
  type FastifyServerOptions,
} from "fastify";
import cookie from "@fastify/cookie";
import websocket from "@fastify/websocket";
import staticPlugin from "@fastify/static";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { errorHandler } from "./plugins/error-handler.js";
import { loggerOptions } from "./plugins/logging.js";
import { helmetPlugin } from "./plugins/helmet.js";
import { rateLimitPlugin } from "./plugins/rate-limit.js";
import { corsPlugin } from "./plugins/cors.js";
import { csrfPlugin } from "./plugins/csrf.js";
import { sessionPlugin } from "./plugins/session.js";
import { metricsPlugin } from "./plugins/metrics.js";
import { tracingPlugin } from "./plugins/tracing.js";
import { authRoutes } from "./routes/auth.js";
import { healthRoutes } from "./routes/health.js";
import { metricsRoutes } from "./routes/metrics.js";
import { userRoutes } from "./routes/users.js";
import { settingsRoutes } from "./routes/settings.js";
import { sessionRoutes } from "./routes/sessions.js";
import { importerRoutes } from "./routes/importers.js";
import { importerSourceRoutes } from "./routes/importer-sources.js";
import { credentialRoutes } from "./routes/credentials.js";
import { dockerTargetRoutes } from "./routes/docker-targets.js";
import { openshiftTargetRoutes } from "./routes/openshift-targets.js";
import { hubTargetRoutes } from "./routes/hub-targets.js";
import { componentRoutes } from "./routes/components.js";
import { componentInstanceRoutes } from "./routes/component-instances.js";
import { componentGroupRoutes } from "./routes/component-groups.js";
import { dashboardRoutes } from "./routes/dashboard.js";
import { searchRoutes } from "./routes/search.js";
import { packageRoutes } from "./routes/packages.js";
import { productRoutes } from "./routes/products.js";
import { suggestionRoutes } from "./routes/suggestions.js";
import { orgRoutes } from "./routes/org.js";
import { auditRoutes } from "./routes/audit.js";
import { agentRoutes } from "./routes/agents.js";
import { agentChannelRoutes } from "./routes/agent-channel.js";
import { urlCheckRoutes } from "./routes/url-checks.js";
import { agentAuthPlugin } from "./plugins/agent-auth.js";
import { AgentSessionService } from "./services/agent-session-service.js";
import { RemoteRunService } from "./services/remote-run-service.js";
import { setRemoteRunDispatcher } from "./services/import-run-service.js";
import {
  setUrlCheckAgentDispatch,
  setUrlCheckAgentOnlineChecker,
} from "./services/probe-dispatcher.js";
import { stopUrlCheckScheduler } from "./services/url-check-scheduler.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Resolve the Fastify `trustProxy` option from TRUSTED_PROXY_IP (ADR-093).
 * Accepts a single IP, a comma-separated IP list, or an integer hop count.
 * Defaults to `false` — X-Forwarded-* headers are only honored when an
 * operator explicitly configures trusted proxies.
 */
export function resolveTrustProxy(): FastifyServerOptions["trustProxy"] {
  const raw = process.env.TRUSTED_PROXY_IP?.trim();
  if (!raw) return false;
  // proxy-addr (Fastify's trustProxy implementation) accepts a numeric hop
  // count, but the FastifyServerOptions type omits `number` — cast it.
  if (/^\d+$/.test(raw)) return Number.parseInt(raw, 10) as unknown as boolean;
  const parts = raw
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length === 1 ? parts[0]! : parts;
}

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    // Pass Pino options so Fastify creates a compatible internal logger.
    // The exported `logger` instance is used by services outside of Fastify.
    logger: loggerOptions as unknown as FastifyLoggerOptions,
    trustProxy: resolveTrustProxy(),
    bodyLimit: 1024 * 1024, // 1MB max request body (FR-022)
  });

  // Register cookie plugin first (needed by session + CSRF)
  await app.register(cookie, {
    secret: process.env.COOKIE_SECRET,
  });

  // Security plugins
  await helmetPlugin(app);
  await corsPlugin(app);
  await rateLimitPlugin(app);
  await csrfPlugin(app);

  // Observability plugins
  await metricsPlugin(app);
  await tracingPlugin(app);

  // Error handling
  await errorHandler(app);

  // Session plugin (decorates app with verifySession)
  await sessionPlugin(app);

  // Agent bearer auth + outbound WebSocket stream (spec 025, ADR-116)
  await app.register(websocket);
  await agentAuthPlugin(app);
  const agentSessions = new AgentSessionService(app.log);
  agentSessions.start();
  app.decorate("agentSessions", agentSessions);
  // URL Check probes (spec 051): the dispatcher reaches the live session
  // service through this seam — the scheduler runs outside the app context.
  setUrlCheckAgentDispatch((agentId, payload) =>
    agentSessions.dispatchUrlCheckProbe(agentId, payload),
  );
  // Offline agents bypass admission control (spec 052 FR-004): their
  // misses are cheap AGENT_OFFLINE writes, never deferred probe work.
  setUrlCheckAgentOnlineChecker((agentId) =>
    agentSessions.isConnected(agentId),
  );

  // Remote run dispatch (spec 027): the dispatcher owns agent job state;
  // the session service routes job frames to it and notifies on session
  // ready/lost; import-run-service gets the narrow dispatcher seam.
  const remoteRuns = new RemoteRunService(agentSessions, { log: app.log });
  agentSessions.setRunHandler(remoteRuns);
  setRemoteRunDispatcher(remoteRuns);
  app.decorate("remoteRuns", remoteRuns);

  app.addHook("onClose", async () => {
    setUrlCheckAgentDispatch(null);
    setUrlCheckAgentOnlineChecker(null);
    stopUrlCheckScheduler();
    remoteRuns.stop();
    setRemoteRunDispatcher(null);
    await agentSessions.stop();
  });

  // Register routes
  await app.register(authRoutes, { prefix: "/api/v1" });
  await app.register(healthRoutes, { prefix: "/api/v1" });
  await app.register(userRoutes, { prefix: "/api/v1" });
  await app.register(settingsRoutes, { prefix: "/api/v1" });
  await app.register(sessionRoutes, { prefix: "/api/v1" });
  await app.register(importerRoutes, { prefix: "/api/v1" });
  await app.register(importerSourceRoutes, { prefix: "/api/v1" });
  await app.register(credentialRoutes, { prefix: "/api/v1" });
  await app.register(dockerTargetRoutes, { prefix: "/api/v1" });
  await app.register(openshiftTargetRoutes, { prefix: "/api/v1" });
  await app.register(hubTargetRoutes, { prefix: "/api/v1" });
  await app.register(componentRoutes, { prefix: "/api/v1" });
  await app.register(componentInstanceRoutes, { prefix: "/api/v1" });
  await app.register(componentGroupRoutes, { prefix: "/api/v1" });
  await app.register(urlCheckRoutes, { prefix: "/api/v1" });
  await app.register(dashboardRoutes, { prefix: "/api/v1" });
  await app.register(searchRoutes, { prefix: "/api/v1" });
  await app.register(packageRoutes, { prefix: "/api/v1" });
  await app.register(productRoutes, { prefix: "/api/v1" });
  await app.register(suggestionRoutes, { prefix: "/api/v1" });
  await app.register(orgRoutes, { prefix: "/api/v1" });
  await app.register(auditRoutes, { prefix: "/api/v1" });
  await app.register(agentRoutes, { prefix: "/api/v1" });
  await app.register(agentChannelRoutes, {
    prefix: "/api/v1",
    sessions: agentSessions,
  });

  // Metrics endpoint — unauthenticated, no prefix (ADR-069)
  await app.register(metricsRoutes);

  // Serve frontend static assets in production
  if (process.env.NODE_ENV === "production") {
    const frontendDist = join(__dirname, "..", "..", "frontend", "dist");
    await app.register(staticPlugin, {
      root: frontendDist,
      prefix: "/",
    });
  }

  return app;
}
