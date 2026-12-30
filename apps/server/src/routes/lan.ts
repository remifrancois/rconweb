import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { hasPermission, type ServerConfig } from "@rcon/shared";
import { resolvePreset } from "../services/match.js";
import { assertAllowed } from "../services/console-policy.js";
import { sayCommand } from "../services/scheduler.js";
import { commandLine, idParam, user } from "./shared.js";
import type { AppContext } from "./context.js";

export function registerLanRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit } = ctx;
  const lanInput = z.object({
    name: z.string().trim().min(1).max(80),
    venue: z.string().trim().max(120).default(""),
    startsAt: z.string().datetime({ offset: true }).nullable().default(null),
    endsAt: z.string().datetime({ offset: true }).nullable().default(null),
    notes: z.string().max(4000).default(""),
    serverIds: z.array(z.number().int().positive()).max(200).default([]),
  });
  const playerInput = z.object({
    name: z.string().trim().min(1).max(32),
    steamId: z.string().trim().max(32).nullable().default(null),
    team: z.string().trim().max(32).default(""),
    seat: z.string().trim().max(16).default(""),
  });

  app.get("/api/lan", guard.signedIn, async () => ctx.lan.list());
  app.get("/api/lan/:id", guard.signedIn, async (req, reply) => ctx.lan.get(idParam.parse(req.params).id) ?? reply.code(404).send({ error: "Event not found" }));

  app.post("/api/lan", guard.can("lan.manage"), async (req, reply) => {
    const e = ctx.lan.create(lanInput.parse(req.body));
    audit.add(user(req), null, "lan-create", e.name);
    return reply.code(201).send(e);
  });

  app.put("/api/lan/:id", guard.can("lan.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const e = ctx.lan.update(id, lanInput.parse(req.body));
    if (!e) return reply.code(404).send({ error: "Event not found" });
    audit.add(user(req), null, "lan-update", e.name);
    ctx.hub.emit({ type: "lan", id });
    return e;
  });

  app.delete("/api/lan/:id", guard.can("lan.manage"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const e = ctx.lan.get(id);
    if (!e || !ctx.lan.delete(id)) return reply.code(404).send({ error: "Event not found" });
    audit.add(user(req), null, "lan-delete", e.name);
    return { ok: true };
  });

  app.get("/api/lan/:id/players", guard.signedIn, async (req) => ctx.lan.players(idParam.parse(req.params).id));

  app.post("/api/lan/:id/players", guard.can("lan.run"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!ctx.lan.get(id)) return reply.code(404).send({ error: "Event not found" });
    const { players } = z.object({ players: z.array(playerInput).min(1).max(1000) }).parse(req.body);
    const n = ctx.lan.addPlayers(id, players);
    ctx.hub.emit({ type: "lan", id });
    return { added: n };
  });

  app.put("/api/lan/players/:id", guard.can("lan.run"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const p = ctx.lan.updatePlayer(id, playerInput.parse(req.body));
    if (!p) return reply.code(404).send({ error: "Player not found" });
    ctx.hub.emit({ type: "lan", id: p.eventId });
    return p;
  });

  app.post("/api/lan/players/:id/checkin", guard.can("lan.run"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const { checkedIn } = z.object({ checkedIn: z.boolean() }).parse(req.body);
    const p = ctx.lan.checkIn(id, checkedIn);
    if (!p) return reply.code(404).send({ error: "Player not found" });
    ctx.hub.emit({ type: "lan", id: p.eventId });
    return p;
  });

  app.delete("/api/lan/players/:id", guard.can("lan.run"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const p = ctx.lan.player(id);
    if (!p || !ctx.lan.deletePlayer(id)) return reply.code(404).send({ error: "Player not found" });
    ctx.hub.emit({ type: "lan", id: p.eventId });
    return { ok: true };
  });

  /** One action on every server of the event. */
  app.post("/api/lan/:id/bulk", guard.can("lan.run"), async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const e = ctx.lan.get(id);
    if (!e) return reply.code(404).send({ error: "Event not found" });
    const body = z
      .object({
        action: z.enum(["command", "preset", "logs-on", "restart", "say"]),
        command: commandLine.optional(),
        presetId: z.string().max(40).optional(),
      })
      .parse(req.body);
    const servers = e.serverIds.map((sid) => ctx.servers.get(sid)).filter((s): s is ServerConfig => !!s?.hasPassword);
    if (body.action === "command") {
      if (!hasPermission(req.user, "console.use")) return reply.code(403).send({ error: "Your role does not allow console commands" });
      if (body.command) for (const s of servers) assertAllowed(req.user!, [body.command], s.game);
    }
    const results = await Promise.all(
      servers.map(async (s) => {
        try {
          let lines: string[];
          switch (body.action) {
            case "command":
              if (!body.command) throw new Error("Command required");
              lines = [body.command];
              break;
            case "say":
              if (!body.command) throw new Error("Message required");
              lines = [sayCommand(body.command, s.game)];
              break;
            case "preset":
              lines = resolvePreset(ctx.presets, body.presetId ?? "", s);
              break;
            case "restart":
              lines = [s.game === "cs16" ? "sv_restart 1" : "mp_restartgame 1"];
              break;
            case "logs-on":
              return { serverId: s.id, ok: await ctx.enableLogs(s) };
          }
          audit.add(user(req), s.id, `lan-bulk:${body.action}`, lines.join(" ; ").slice(0, 500));
          const r = await ctx.hub.execScript(s, lines);
          return { serverId: s.id, ok: r.every((x) => x.ok), error: r.find((x) => !x.ok)?.error };
        } catch (err) {
          return { serverId: s.id, ok: false, error: (err as Error).message };
        }
      }),
    );
    return { results };
  });

  /** Everything the big-screen wall view needs, in one call. */
  app.get("/api/lan/:id/wall", guard.signedIn, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const e = ctx.lan.get(id);
    if (!e) return reply.code(404).send({ error: "Event not found" });
    const players = ctx.lan.players(id);
    return {
      event: e,
      checkedIn: players.filter((p) => p.checkedInAt).length,
      players: players.length,
      servers: e.serverIds
        .map((sid) => ctx.servers.get(sid))
        .filter((s): s is ServerConfig => !!s)
        .map((s) => {
          const live = ctx.live.get(s.id);
          return { id: s.id, name: s.name, game: s.game, status: ctx.hub.getStatus(s.id) ?? null, match: ctx.matches.get(s.id), scoreCT: live.scoreCT, scoreT: live.scoreT };
        }),
      tournaments: ctx.tournaments.list().filter((t) => t.lanEventId === id && t.status !== "draft"),
    };
  });
}
