import type { FastifyInstance } from "fastify";
import type { AppContext } from "./context.js";
import { registerAdminToolRoutes } from "./admin-tools.js";
import { registerAgentRoutes } from "./agents.js";
import { registerAuditRoutes } from "./audit.js";
import { registerAuthRoutes } from "./auth.js";
import { registerBanRoutes } from "./bans.js";
import { registerLanRoutes } from "./lan.js";
import { registerLogRoutes } from "./logs.js";
import { registerMatchRoutes } from "./matches.js";
import { registerMessageRoutes } from "./messages.js";
import { registerMetaRoutes } from "./meta.js";
import { registerMetricsRoutes } from "./metrics.js";
import { registerPresetRoutes } from "./presets.js";
import { registerRankRoutes } from "./rank.js";
import { registerRconRoutes } from "./rcon.js";
import { registerScheduleRoutes } from "./schedules.js";
import { registerServerRoutes } from "./servers.js";
import { registerTournamentRoutes } from "./tournaments.js";
import { registerUserRoutes } from "./users.js";
import { registerWebhookRoutes } from "./webhooks.js";
import { registerWsRoutes } from "./ws.js";

/** Registers every API route. The static web app and SPA fallback are registered after this, in app.ts. */
export function registerRoutes(app: FastifyInstance, ctx: AppContext): void {
  registerAuthRoutes(app, ctx);
  registerMetaRoutes(app, ctx);
  registerServerRoutes(app, ctx);
  registerRconRoutes(app, ctx);
  registerAuditRoutes(app, ctx);
  registerUserRoutes(app, ctx);
  registerPresetRoutes(app, ctx);
  registerLogRoutes(app, ctx);
  registerMatchRoutes(app, ctx);
  registerMessageRoutes(app, ctx);
  registerScheduleRoutes(app, ctx);
  registerBanRoutes(app, ctx);
  registerAdminToolRoutes(app, ctx);
  registerTournamentRoutes(app, ctx);
  registerLanRoutes(app, ctx);
  registerWebhookRoutes(app, ctx);
  registerRankRoutes(app, ctx);
  registerMetricsRoutes(app, ctx);
  registerAgentRoutes(app, ctx);
  registerWsRoutes(app, ctx);
}
