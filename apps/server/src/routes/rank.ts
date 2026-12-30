import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { ALL_SERVERS } from "../services/rank.js";
import { idParam, user } from "./shared.js";
import type { AppContext } from "./context.js";

export function registerRankRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit } = ctx;
  const rankScope = z.object({ serverId: z.coerce.number().int().min(0).default(ALL_SERVERS) });

  app.get("/api/rank", guard.signedIn, async (req) => {
    const q = rankScope
      .extend({
        q: z.string().trim().max(64).optional(),
        sort: z.enum(["skill", "kills", "kd", "hs", "playtime"]).default("skill"),
        limit: z.coerce.number().int().min(1).max(200).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(req.query);
    return ctx.rank.list({ ...q, q: q.q || undefined });
  });

  app.get("/api/rank/summary", guard.signedIn, async (req) => ctx.rank.summary(rankScope.parse(req.query).serverId));

  app.get("/api/rank/player/:steamId", guard.signedIn, async (req, reply) => {
    const { steamId } = z.object({ steamId: z.string().regex(/^(STEAM_\d:\d:\d+|\[U:\d:\d+\]|\d{17})$/) }).parse(req.params);
    return ctx.rank.player(steamId, rankScope.parse(req.query).serverId) ?? reply.code(404).send({ error: "No stats for this player" });
  });

  app.get("/api/servers/:id/rank-chat", guard.signedIn, async (req) => ({ enabled: ctx.rank.chatEnabled(idParam.parse(req.params).id) }));

  app.post("/api/servers/:id/rank-chat", guard.can("servers.control"), async (req) => {
    const { id } = idParam.parse(req.params);
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    ctx.rank.setChatEnabled(id, enabled);
    audit.add(user(req), id, "rank-chat", enabled ? "on" : "off");
    return { enabled };
  });

  app.delete("/api/rank", guard.can("rank.manage"), async (req) => {
    const { serverId } = z.object({ serverId: z.coerce.number().int().positive().optional() }).parse(req.query);
    ctx.rank.reset(serverId ?? null);
    audit.add(user(req), serverId ?? null, "rank-reset", serverId ? "server" : "all servers");
    return { ok: true };
  });
}
