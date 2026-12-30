import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { GAMES, SERVER_GAME_IDS, hasPermission, supportedPlayerActions, type ServerConfig } from "@rcon/shared";
import { enrichPlayers } from "../services/player-enrich.js";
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
  app.get("/api/servers", guard.signedIn, async () => {
    const list = servers.list();
    return list.map((s) => ({
      ...s,
      status: hub.getStatus(s.id) ?? null,
      playerActions: supportedPlayerActions(s.game, s.adminPlugin),
    }));
  });

  app.get("/api/servers/:id", guard.signedIn, async (req) => {
    const s = loadServer(req);
    return { ...s, status: hub.getStatus(s.id) ?? null, playerActions: supportedPlayerActions(s.game, s.adminPlugin) };
  });

  app.post("/api/servers", guard.can("servers.manage"), async (req, reply) => {
    const input = normalizeInput(serverInput.parse(req.body) as z.infer<typeof serverInput> & { game: ServerConfig["game"] });
    const s = servers.create(input);
    audit.add(req.user!.username, s.id, "server-create", `${s.name} ${s.host}:${s.port}`);
    hub.emit({ type: "servers-changed" });
    void hub.refresh(s);
    return reply.code(201).send(s);
  });

  app.put("/api/servers/:id", guard.can("servers.manage"), async (req) => {
    const existing = loadServer(req);
    const input = normalizeInput(serverInput.parse(req.body) as z.infer<typeof serverInput> & { game: ServerConfig["game"] });
    // The stored password goes to whatever address is set here, so sending it elsewhere takes knowing it.
    const moved = input.host !== existing.host || input.port !== existing.port || (input.rconPort ?? null) !== existing.rconPort || input.game !== existing.game;
    if (moved && existing.hasPassword && !input.rconPassword && GAMES[input.game].caps.rcon && !hasPermission(req.user, "console.full")) {
      throw Object.assign(new Error("Type the RCON password again to change the address, port or game"), { statusCode: 400 });
    }
    const s = servers.update(existing.id, input)!;
    hub.forget(s.id);
    audit.add(req.user!.username, s.id, "server-update", `${s.name} ${s.host}:${s.port}${input.rconPassword ? " (password changed)" : ""}`);
    hub.emit({ type: "servers-changed" });
    void hub.refresh(s);
    return s;
  });

  app.delete("/api/servers/:id", guard.can("servers.manage"), async (req) => {
    const s = loadServer(req);
    servers.delete(s.id);
    hub.forget(s.id);
    live.forget(s.id);
    ctx.matches.forget(s.id);
    audit.add(req.user!.username, null, "server-delete", `${s.name} ${s.host}:${s.port}`);
    hub.emit({ type: "servers-changed" });
    return { ok: true };
  });

  app.post("/api/servers/:id/refresh", guard.signedIn, async (req) => hub.refresh(loadServer(req)));

  app.get("/api/servers/:id/players", guard.signedIn, async (req) => {
    const s = loadServer(req);
    // Everyone gets the public list; RCON status (IPs, SteamIDs) is for people who moderate.
    const canRcon = hasPermission(req.user, "players.moderate");
    const res = await hub.players(canRcon ? s : { ...s, hasPassword: false });
    if (canRcon) await enrichPlayers(ctx, s.id, res.players);
    return res;
  });

  app.get("/api/servers/:id/maps", guard.can("servers.control", "matches.run"), async (req) => ({ maps: await hub.maps(loadServer(req)) }));
}
