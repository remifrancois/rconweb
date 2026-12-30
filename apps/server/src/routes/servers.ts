import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { GAMES, SERVER_GAME_IDS, supportedPlayerActions, type ServerConfig } from "@rcon/shared";
import { enrichPlayers } from "../services/player-enrich.js";
import { ROLE_RANK } from "./context.js";
import type { AppContext } from "./context.js";

const serverInput = z.object({
  name: z.string().trim().min(1).max(80),
  game: z.enum(SERVER_GAME_IDS as [string, ...string[]]),
  host: z
    .string()
    .trim()
    .min(1)
    .max(253)
    .regex(/^[A-Za-z0-9.\-:\[\]]+$/, "Host must be an IP address or hostname"),
  port: z.number().int().min(1).max(65535),
  rconPort: z.number().int().min(1).max(65535).nullable().optional(),
  rconUser: z.string().trim().max(64).regex(/^[^\u0000-\u001f\u007f]*$/, "Invalid user name").optional(),
  rconPassword: z.string().max(128).optional(),
  adminPlugin: z.enum(["none", "amxmodx", "sourcemod", "cssharp"]),
  group: z.string().trim().max(60).optional(),
  notes: z.string().max(2000).optional(),
});

/** Rejects an admin plugin the game cannot run, and drops RCON settings for games without RCON. */
function normalizeInput(input: z.infer<typeof serverInput> & { game: ServerConfig["game"] }): z.infer<typeof serverInput> & { game: ServerConfig["game"] } {
  const module = GAMES[input.game];
  if (!module.plugins.includes(input.adminPlugin)) {
    throw Object.assign(new Error(`${module.name} does not support the ${input.adminPlugin} admin plugin`), { statusCode: 400 });
  }
  if (module.caps.rcon) return module.rconUser === null ? { ...input, rconUser: "" } : input;
  return { ...input, rconUser: "", rconPassword: undefined, rconPort: null };
}

export function registerServerRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit, hub, servers, live, loadServer } = ctx;
  app.get("/api/servers", guard.viewer, async () => {
    const list = servers.list();
    return list.map((s) => ({
      ...s,
      status: hub.getStatus(s.id) ?? null,
      playerActions: supportedPlayerActions(s.game, s.adminPlugin),
    }));
  });

  app.get("/api/servers/:id", guard.viewer, async (req) => {
    const s = loadServer(req);
    return { ...s, status: hub.getStatus(s.id) ?? null, playerActions: supportedPlayerActions(s.game, s.adminPlugin) };
  });

  app.post("/api/servers", guard.admin, async (req, reply) => {
    const input = normalizeInput(serverInput.parse(req.body) as z.infer<typeof serverInput> & { game: ServerConfig["game"] });
    const s = servers.create(input);
    audit.add(req.user!.username, s.id, "server-create", `${s.name} ${s.host}:${s.port}`);
    hub.emit({ type: "servers-changed" });
    void hub.refresh(s);
    return reply.code(201).send(s);
  });

  app.put("/api/servers/:id", guard.admin, async (req) => {
    const existing = loadServer(req);
    const input = normalizeInput(serverInput.parse(req.body) as z.infer<typeof serverInput> & { game: ServerConfig["game"] });
    const s = servers.update(existing.id, input)!;
    hub.forget(s.id);
    audit.add(req.user!.username, s.id, "server-update", `${s.name} ${s.host}:${s.port}${input.rconPassword ? " (password changed)" : ""}`);
    hub.emit({ type: "servers-changed" });
    void hub.refresh(s);
    return s;
  });

  app.delete("/api/servers/:id", guard.admin, async (req) => {
    const s = loadServer(req);
    servers.delete(s.id);
    hub.forget(s.id);
    live.forget(s.id);
    ctx.matches.forget(s.id);
    audit.add(req.user!.username, null, "server-delete", `${s.name} ${s.host}:${s.port}`);
    hub.emit({ type: "servers-changed" });
    return { ok: true };
  });

  app.post("/api/servers/:id/refresh", guard.viewer, async (req) => hub.refresh(loadServer(req)));

  app.get("/api/servers/:id/players", guard.viewer, async (req) => {
    const s = loadServer(req);
    // Viewers get the public A2S list only; RCON status (IPs, SteamIDs) needs operator.
    const canRcon = ROLE_RANK[req.user!.role] >= ROLE_RANK.operator;
    const res = await hub.players(canRcon ? s : { ...s, hasPassword: false });
    if (canRcon) await enrichPlayers(ctx, s.id, res.players);
    return res;
  });

  app.get("/api/servers/:id/maps", guard.operator, async (req) => ({ maps: await hub.maps(loadServer(req)) }));
}
