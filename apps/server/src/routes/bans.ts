import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { GAMES } from "@rcon/shared";
import { parseBanList, parseMinecraftBans, unbanCommands } from "../services/bans.js";
import type { AppContext } from "./context.js";

export function registerBanRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, hub, runScript } = ctx;
  app.get("/api/servers/:id/bans", guard.can("players.moderate"), async (req, reply) => {
    const server = ctx.loadServer(req);
    if (!GAMES[server.game].caps.ban) return [];
    if (GAMES[server.game].protocol === "minecraft-tcp") {
      const players = await hub.exec(server, "banlist players");
      if (!players.ok) return reply.code(502).send({ error: players.error });
      const ips = await hub.exec(server, "banlist ips");
      return parseMinecraftBans(players.output, ips.ok ? ips.output : "");
    }
    const own = await hub.bans(server);
    if (own) return own;
    const ids = await hub.exec(server, "listid");
    if (!ids.ok) return reply.code(502).send({ error: ids.error });
    const ips = server.game === "cs2" ? null : await hub.exec(server, "listip");
    return [...parseBanList(ids.output, "id"), ...(ips?.ok ? parseBanList(ips.output, "ip") : [])];
  });

  app.post("/api/servers/:id/unban", guard.can("players.moderate"), async (req) => {
    const server = ctx.loadServer(req);
    const { kind, value } = z.object({ kind: z.enum(["id", "ip"]), value: z.string().trim().max(128) }).parse(req.body);
    return runScript(req, server, "unban", hub.unbanCommands(server, kind, value) ?? unbanCommands(server.game, server.adminPlugin, kind, value));
  });
}
