import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { parseBanList, unbanCommands } from "../services/bans.js";
import type { AppContext } from "./context.js";

export function registerBanRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, hub, runScript } = ctx;
  app.get("/api/servers/:id/bans", guard.operator, async (req, reply) => {
    const server = ctx.loadServer(req);
    const ids = await hub.exec(server, "listid");
    if (!ids.ok) return reply.code(502).send({ error: ids.error });
    const ips = server.game === "cs2" ? null : await hub.exec(server, "listip");
    return [...parseBanList(ids.output, "id"), ...(ips?.ok ? parseBanList(ips.output, "ip") : [])];
  });

  app.post("/api/servers/:id/unban", guard.operator, async (req) => {
    const server = ctx.loadServer(req);
    const { kind, value } = z.object({ kind: z.enum(["id", "ip"]), value: z.string().trim().max(64) }).parse(req.body);
    return runScript(req, server, "unban", unbanCommands(server.game, server.adminPlugin, kind, value));
  });
}
