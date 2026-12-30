import type { FastifyInstance } from "fastify";
import { GAMES, PLUGIN_LABELS, QUICK_ACTIONS, type Integrations } from "@rcon/shared";
import type { AppContext } from "./context.js";

export function registerMetaRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard } = ctx;
  app.get("/api/health", async () => ({ ok: true }));

  app.get("/api/meta", guard.signedIn, async () => ({
    games: GAMES,
    plugins: PLUGIN_LABELS,
    quickActions: QUICK_ACTIONS,
  }));

  app.get("/api/integrations", guard.signedIn, async (): Promise<Integrations> => ({
    logReceiver: ctx.receiver?.address ?? { udp: "", http: "", publicAddress: "" },
    steam: ctx.steam.enabled,
    geoip: ctx.geo.enabled,
  }));
}
