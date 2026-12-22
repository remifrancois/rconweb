import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { PLAYER_ACTIONS, QUICK_ACTIONS, type PlayerAction, type ServerConfig } from "@rcon/shared";
import { renderPlayerAction, renderQuickAction } from "../services/templates.js";
import { sayCommand } from "../services/scheduler.js";
import { oneLine } from "./shared.js";
import type { AppContext } from "./context.js";

export function registerRconRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, hub, servers, loadServer, pushConsole, logCommand, runScript, notifier } = ctx;
  app.post("/api/servers/:id/command", guard.operator, async (req) => {
    const s = loadServer(req);
    const { command } = z.object({ command: z.string().trim().min(1).max(1000).regex(/^[^\r\n]*$/, "One line only") }).parse(req.body);
    logCommand(req, s, "command", [command]);
    const result = await hub.exec(s, command);
    pushConsole(req.user!.username, s, command, result.ok ? result.output : (result.error ?? ""), result.ok);
    return result;
  });

  app.post("/api/servers/:id/action", guard.operator, async (req, reply) => {
    const s = loadServer(req);
    const body = z.object({ actionId: z.string().max(64), params: z.record(z.string(), z.unknown()).default({}) }).parse(req.body);
    const action = QUICK_ACTIONS.find((a) => a.id === body.actionId);
    if (action?.danger && req.user!.role !== "admin") return reply.code(403).send({ error: "Only admins can do this" });
    const commands = renderQuickAction(body.actionId, s.game, body.params, s.adminPlugin);
    logCommand(req, s, `action:${body.actionId}`, commands);
    const results = await hub.execMany(s, commands);
    for (const r of results) pushConsole(req.user!.username, s, r.command, r.ok ? r.output : (r.error ?? ""), r.ok);
    return { ok: results.every((r) => r.ok), results };
  });

  app.post("/api/servers/:id/player-action", guard.operator, async (req) => {
    const s = loadServer(req);
    const body = z
      .object({
        action: z.enum(PLAYER_ACTIONS as [PlayerAction, ...PlayerAction[]]),
        userId: z.number().int().nonnegative().optional(),
        name: z.string().max(128).optional(),
        ip: z.string().max(64).optional(),
        steamId: z.string().max(64).optional(),
        reason: z.string().max(200).optional(),
        minutes: z.number().int().nonnegative().optional(),
        damage: z.number().int().min(0).max(100).optional(),
        seconds: z.number().int().min(1).max(120).optional(),
        message: z.string().max(200).optional(),
        newName: z.string().max(64).optional(),
      })
      .parse(req.body);
    const commands = renderPlayerAction(s.game, s.adminPlugin, body);
    logCommand(req, s, `player:${body.action}`, commands);
    if (body.action === "ban" || body.action === "banip") {
      notifier.send("ban", `⛔ ${req.user!.username} banned ${body.name ?? body.ip ?? body.steamId ?? `#${body.userId}`} on ${s.name}${body.minutes ? ` for ${body.minutes} min` : " permanently"}${body.reason ? `: ${body.reason}` : ""}`);
    }
    const results = await hub.execMany(s, commands);
    for (const r of results) pushConsole(req.user!.username, s, r.command, r.ok ? r.output : (r.error ?? ""), r.ok);
    return { ok: results.every((r) => r.ok), results };
  });

  app.post("/api/broadcast", guard.operator, async (req) => {
    const body = z
      .object({
        serverIds: z.array(z.number().int().positive()).min(1).max(200),
        command: z.string().trim().min(1).max(1000).regex(/^[^\r\n]*$/, "One line only"),
      })
      .parse(req.body);
    const targets = body.serverIds.map((id) => servers.get(id)).filter((s): s is ServerConfig => !!s);
    const results = await Promise.all(
      targets.map(async (s) => {
        logCommand(req, s, "broadcast", [body.command]);
        const r = await hub.exec(s, body.command);
        pushConsole(req.user!.username, s, body.command, r.ok ? r.output : (r.error ?? ""), r.ok);
        return r;
      }),
    );
    return { results };
  });

  app.post("/api/servers/:id/say", guard.operator, async (req) => {
    const server = ctx.loadServer(req);
    const { message } = z.object({ message: oneLine }).parse(req.body);
    return runScript(req, server, "say", [sayCommand(message, server.game)]);
  });
}
