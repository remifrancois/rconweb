import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireCap } from "./capabilities.js";
import type { AppContext } from "./context.js";

export function registerLogRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, runScript } = ctx;
  app.post("/api/servers/:id/logs", guard.can("servers.control", "matches.run"), async (req, reply) => {
    const server = ctx.loadServer(req);
    requireCap(server, "logs", "Live logs");
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    if (ctx.hub.canStream(server)) {
      if (enabled) await ctx.hub.follow(server).catch((e: Error) => Promise.reject(Object.assign(e, { statusCode: 502, expose: true })));
      else ctx.hub.unfollow(server.id);
      ctx.logSettings.rotate(server.id);
      ctx.logSettings.setEnabled(server.id, enabled);
      ctx.live.setLogsEnabled(server.id, enabled);
      ctx.audit.add(req.user!.username, server.id, enabled ? "logs-enable" : "logs-disable", "over the admin connection");
      return { ok: true, results: [] };
    }
    if (!ctx.receiver) return reply.code(400).send({ error: "The log receiver is disabled (LOG_PORT=0)" });
    let res;
    if (enabled) {
      const secret = ctx.logSettings.rotate(server.id);
      ctx.logSettings.setEnabled(server.id, true);
      res = await runScript(req, server, "logs-enable", ctx.receiver.enableCommands(server, secret));
      if (!res.ok) ctx.logSettings.setEnabled(server.id, false);
    } else {
      ctx.logSettings.setEnabled(server.id, false);
      res = await runScript(req, server, "logs-disable", ctx.receiver.disableCommands(server));
    }
    ctx.live.setLogsEnabled(server.id, enabled && res.ok);
    return res;
  });

  app.get("/api/servers/:id/live", guard.signedIn, async (req) => {
    const server = ctx.loadServer(req);
    const state = ctx.live.get(server.id);
    state.logsEnabled = ctx.logSettings.get(server.id)?.enabled ?? false;
    return state;
  });

  app.get("/api/chat", guard.signedIn, async (req) => {
    const q = z
      .object({
        serverId: z.coerce.number().int().positive().optional(),
        q: z.string().trim().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
        beforeId: z.coerce.number().int().positive().optional(),
      })
      .parse(req.query);
    return ctx.chat.search({ ...q, q: q.q || undefined });
  });
}
