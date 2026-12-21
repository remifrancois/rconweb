import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { GAME_IDS, type GameId, type Role, type ServerConfig } from "@rcon/shared";
import type { AuditRepo, ServerRepo } from "../services/repos.js";
import type { LanRepo, TournamentRepo, WebhookRepo } from "../services/repos3.js";
import type { ServerHub } from "../services/hub.js";
import type { MatchManager } from "../services/match.js";
import type { LiveTracker } from "../services/live.js";
import { resolvePreset, MatchError } from "../services/match.js";
import { TournamentFlowError, type TournamentService } from "../services/tournaments.js";
import { Notifier, validateWebhookUrl, WEBHOOK_EVENTS } from "../services/notify.js";
import { checkBearer, renderMetrics } from "../services/metrics.js";
import { ALL_SERVERS, type RankRepo } from "../services/rank.js";

type Guard = { preHandler: (req: FastifyRequest, reply: FastifyReply) => Promise<void> };

export interface Phase3Context {
  servers: ServerRepo;
  audit: AuditRepo;
  hub: ServerHub;
  live: LiveTracker;
  matches: MatchManager;
  presets: Parameters<typeof resolvePreset>[0];
  tournaments: TournamentRepo;
  flow: TournamentService;
  lan: LanRepo;
  webhooks: WebhookRepo;
  notifier: Notifier;
  metricsToken: string | null;
  enableLogs: (server: ServerConfig) => Promise<boolean>;
  rank: RankRepo;
  guard: Record<Role, Guard>;
}

const idParam = z.object({ id: z.coerce.number().int().positive() });
const tmParams = z.object({ id: z.coerce.number().int().positive(), mid: z.string().regex(/^[A-Za-z0-9\-]{1,24}$/) });
const mapName = z.string().regex(/^[A-Za-z0-9_\-.]{1,64}$/, "Invalid map name");
const bestOf = z.union([z.literal(1), z.literal(3), z.literal(5)]);

const teamInput = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,16}$/),
  name: z.string().trim().min(1).max(32),
  tag: z.string().trim().max(8).optional(),
  seed: z.number().int().min(1).max(512),
  players: z.array(z.object({ name: z.string().trim().min(1).max(32), steamId: z.string().max(32).optional() })).max(10),
});

const tournamentInput = z.object({
  name: z.string().trim().min(1).max(80),
  game: z.enum(GAME_IDS as [GameId, ...GameId[]]),
  format: z.enum(["single-elim", "double-elim", "round-robin", "swiss"]),
  teams: z.array(teamInput).max(128),
  options: z.object({
    bestOf,
    finalBestOf: bestOf.optional(),
    grandFinalReset: z.boolean().optional(),
    thirdPlace: z.boolean().optional(),
    groups: z.number().int().min(1).max(16).optional(),
    swissRounds: z.number().int().min(1).max(12).optional(),
    mapPool: z.array(mapName).max(20),
  }),
  settings: z.object({
    presetId: z.string().max(40),
    knife: z.boolean(),
    serverIds: z.array(z.number().int().positive()).max(100),
    password: z.string().max(64),
    record: z.boolean(),
    autoAdvance: z.boolean(),
    playersPerTeam: z.number().int().min(1).max(10),
  }),
  lanEventId: z.number().int().positive().nullable(),
});

const mapResult = z.object({
  map: mapName,
  score1: z.number().int().min(0).max(99),
  score2: z.number().int().min(0).max(99),
  winnerId: z.string().max(16).nullable().optional(),
});

function flowError(reply: FastifyReply, e: unknown) {
  if (e instanceof TournamentFlowError || e instanceof MatchError) return reply.code(e.statusCode).send({ error: e.message });
  throw e;
}

export function registerPhase3Routes(app: FastifyInstance, ctx: Phase3Context): void {
  const { guard, audit } = ctx;
  const user = (req: FastifyRequest) => req.user!.username;
  const flow = async <T>(reply: FastifyReply, fn: () => T | Promise<T>) => {
    try {
      return await fn();
    } catch (e) {
      return flowError(reply, e);
    }
  };

  // ------------------------------------------------------------------ tournaments

  app.get("/api/tournaments", guard.viewer, async () => ctx.tournaments.list());

  app.get("/api/tournaments/:id", guard.viewer, async (req, reply) => {
    const t = ctx.tournaments.get(idParam.parse(req.params).id);
    return t ?? reply.code(404).send({ error: "Tournament not found" });
  });

  app.post("/api/tournaments", guard.admin, async (req, reply) => {
    const t = ctx.tournaments.create(tournamentInput.parse(req.body));
    audit.add(user(req), null, "tournament-create", t.name);
    return reply.code(201).send(t);
  });

  app.put("/api/tournaments/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const existing = ctx.tournaments.get(id);
    if (!existing) return reply.code(404).send({ error: "Tournament not found" });
    const input = tournamentInput.parse(req.body);
    if (existing.status !== "draft") {
      // Once started only the name, settings and LAN link can change.
      Object.assign(input, { game: existing.game, format: existing.format, teams: existing.teams, options: existing.options });
    }
    const t = ctx.tournaments.update(id, input)!;
    audit.add(user(req), null, "tournament-update", t.name);
    ctx.hub.emit({ type: "tournament", id });
    return t;
  });

  app.delete("/api/tournaments/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const t = ctx.tournaments.get(id);
    if (!t) return reply.code(404).send({ error: "Tournament not found" });
    if (t.data?.matches.some((m) => m.status === "live")) return reply.code(409).send({ error: "A game is live. End it first" });
    ctx.tournaments.delete(id);
    audit.add(user(req), null, "tournament-delete", t.name);
    return { ok: true };
  });

  app.post("/api/tournaments/:id/start", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    return flow(reply, () => {
      const t = ctx.flow.start(id);
      audit.add(user(req), null, "tournament-start", t.name);
      return t;
    });
  });

  app.post("/api/tournaments/:id/reset", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    return flow(reply, () => {
      const t = ctx.flow.reset(id);
      audit.add(user(req), null, "tournament-reset", t.name);
      return t;
    });
  });

  app.post("/api/tournaments/:id/matches/:mid/veto/start", guard.operator, async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    return flow(reply, () => ctx.flow.vetoStart(id, mid));
  });

  app.post("/api/tournaments/:id/matches/:mid/veto", guard.operator, async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    const body = z.object({ team: z.union([z.literal(0), z.literal(1)]), map: mapName }).parse(req.body);
    return flow(reply, () => {
      const t = ctx.flow.vetoStep(id, mid, body.team, body.map);
      audit.add(user(req), null, "tournament-veto", `${t.name} ${mid}: team ${body.team + 1} ${body.map}`);
      return t;
    });
  });

  const launchQuery = z.object({ serverId: z.coerce.number().int().positive().optional(), map: mapName.optional() });

  /** Preview of the exact RCON workflow that "Start this game" will run. */
  app.get("/api/tournaments/:id/matches/:mid/plan", guard.operator, async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    const q = launchQuery.parse(req.query);
    return flow(reply, () => ctx.flow.plan(id, mid, q).plan);
  });

  app.post("/api/tournaments/:id/matches/:mid/launch", guard.operator, async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    const body = launchQuery.parse(req.body ?? {});
    return flow(reply, async () => {
      const res = await ctx.flow.launch(id, mid, body);
      const s = ctx.servers.get(res.plan.serverId);
      audit.add(user(req), res.plan.serverId, "tournament-launch", `${id}/${mid} map ${res.plan.mapIndex + 1}: ${res.plan.map} on ${s?.name}`);
      return res;
    });
  });

  app.post("/api/tournaments/:id/matches/:mid/map-result", guard.operator, async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    const body = mapResult.parse(req.body);
    return flow(reply, () => {
      const t = ctx.flow.recordMap(id, mid, body);
      audit.add(user(req), null, "tournament-map-result", `${id}/${mid} ${body.map} ${body.score1}-${body.score2}`);
      return t;
    });
  });

  app.post("/api/tournaments/:id/matches/:mid/result", guard.admin, async (req, reply) => {
    const { id, mid } = tmParams.parse(req.params);
    const body = z.object({ maps: z.array(mapResult.extend({ winnerId: z.string().max(16).nullable() })).min(1).max(5) }).parse(req.body);
    return flow(reply, () => {
      const t = ctx.flow.reportManual(id, mid, body.maps);
      audit.add(user(req), null, "tournament-result", `${id}/${mid} ${body.maps.map((m) => `${m.map} ${m.score1}-${m.score2}`).join(", ")}`);
      return t;
    });
  });

  // ------------------------------------------------------------------ LAN events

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

  app.get("/api/lan", guard.viewer, async () => ctx.lan.list());
  app.get("/api/lan/:id", guard.viewer, async (req, reply) => ctx.lan.get(idParam.parse(req.params).id) ?? reply.code(404).send({ error: "Event not found" }));

  app.post("/api/lan", guard.admin, async (req, reply) => {
    const e = ctx.lan.create(lanInput.parse(req.body));
    audit.add(user(req), null, "lan-create", e.name);
    return reply.code(201).send(e);
  });

  app.put("/api/lan/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const e = ctx.lan.update(id, lanInput.parse(req.body));
    if (!e) return reply.code(404).send({ error: "Event not found" });
    audit.add(user(req), null, "lan-update", e.name);
    ctx.hub.emit({ type: "lan", id });
    return e;
  });

  app.delete("/api/lan/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const e = ctx.lan.get(id);
    if (!e || !ctx.lan.delete(id)) return reply.code(404).send({ error: "Event not found" });
    audit.add(user(req), null, "lan-delete", e.name);
    return { ok: true };
  });

  app.get("/api/lan/:id/players", guard.viewer, async (req) => ctx.lan.players(idParam.parse(req.params).id));

  app.post("/api/lan/:id/players", guard.operator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!ctx.lan.get(id)) return reply.code(404).send({ error: "Event not found" });
    const { players } = z.object({ players: z.array(playerInput).min(1).max(1000) }).parse(req.body);
    const n = ctx.lan.addPlayers(id, players);
    ctx.hub.emit({ type: "lan", id });
    return { added: n };
  });

  app.put("/api/lan/players/:id", guard.operator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const p = ctx.lan.updatePlayer(id, playerInput.parse(req.body));
    if (!p) return reply.code(404).send({ error: "Player not found" });
    ctx.hub.emit({ type: "lan", id: p.eventId });
    return p;
  });

  app.post("/api/lan/players/:id/checkin", guard.operator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const { checkedIn } = z.object({ checkedIn: z.boolean() }).parse(req.body);
    const p = ctx.lan.checkIn(id, checkedIn);
    if (!p) return reply.code(404).send({ error: "Player not found" });
    ctx.hub.emit({ type: "lan", id: p.eventId });
    return p;
  });

  app.delete("/api/lan/players/:id", guard.operator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const p = ctx.lan.player(id);
    if (!p || !ctx.lan.deletePlayer(id)) return reply.code(404).send({ error: "Player not found" });
    ctx.hub.emit({ type: "lan", id: p.eventId });
    return { ok: true };
  });

  /** One action on every server of the event. */
  app.post("/api/lan/:id/bulk", guard.operator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const e = ctx.lan.get(id);
    if (!e) return reply.code(404).send({ error: "Event not found" });
    const body = z
      .object({
        action: z.enum(["command", "preset", "logs-on", "restart", "say"]),
        command: z.string().trim().max(1000).regex(/^[^\r\n]*$/).optional(),
        presetId: z.string().max(40).optional(),
      })
      .parse(req.body);
    const servers = e.serverIds.map((sid) => ctx.servers.get(sid)).filter((s): s is ServerConfig => !!s?.hasPassword);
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
              lines = [`say "${body.command.replace(/["]/g, "'").replace(/;/g, ",").slice(0, 180)}"`];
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
  app.get("/api/lan/:id/wall", guard.viewer, async (req, reply) => {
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

  // ------------------------------------------------------------------ webhooks

  const webhookInput = z.object({
    name: z.string().trim().min(1).max(60),
    kind: z.enum(["discord", "json"]),
    url: z.string().max(500).optional(),
    events: z.array(z.enum(WEBHOOK_EVENTS as [string, ...string[]])).max(WEBHOOK_EVENTS.length),
    enabled: z.boolean().default(true),
  });

  app.get("/api/webhooks", guard.admin, async () => ({ webhooks: ctx.webhooks.list(), events: WEBHOOK_EVENTS }));

  app.post("/api/webhooks", guard.admin, async (req, reply) => {
    const body = webhookInput.parse(req.body);
    if (!body.url) return reply.code(400).send({ error: "URL required" });
    const w = ctx.webhooks.create({ ...body, url: validateWebhookUrl(body.kind, body.url), events: body.events as typeof WEBHOOK_EVENTS });
    audit.add(user(req), null, "webhook-create", `${w.name} (${w.urlHost})`);
    return reply.code(201).send(w);
  });

  app.put("/api/webhooks/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = webhookInput.parse(req.body);
    const w = ctx.webhooks.update(id, { ...body, url: body.url ? validateWebhookUrl(body.kind, body.url) : undefined, events: body.events as typeof WEBHOOK_EVENTS });
    if (!w) return reply.code(404).send({ error: "Webhook not found" });
    audit.add(user(req), null, "webhook-update", w.name);
    return w;
  });

  app.delete("/api/webhooks/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const w = ctx.webhooks.get(id);
    if (!w || !ctx.webhooks.delete(id)) return reply.code(404).send({ error: "Webhook not found" });
    audit.add(user(req), null, "webhook-delete", w.name);
    return { ok: true };
  });

  app.post("/api/webhooks/:id/test", guard.admin, async (req) => ({ ok: await ctx.notifier.test(idParam.parse(req.params).id) }));

  // ------------------------------------------------------------------ rank / statistics

  const rankScope = z.object({ serverId: z.coerce.number().int().min(0).default(ALL_SERVERS) });

  app.get("/api/rank", guard.viewer, async (req) => {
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

  app.get("/api/rank/summary", guard.viewer, async (req) => ctx.rank.summary(rankScope.parse(req.query).serverId));

  app.get("/api/rank/player/:steamId", guard.viewer, async (req, reply) => {
    const { steamId } = z.object({ steamId: z.string().regex(/^(STEAM_\d:\d:\d+|\[U:\d:\d+\]|\d{17})$/) }).parse(req.params);
    return ctx.rank.player(steamId, rankScope.parse(req.query).serverId) ?? reply.code(404).send({ error: "No stats for this player" });
  });

  app.get("/api/servers/:id/rank-chat", guard.viewer, async (req) => ({ enabled: ctx.rank.chatEnabled(idParam.parse(req.params).id) }));

  app.post("/api/servers/:id/rank-chat", guard.operator, async (req) => {
    const { id } = idParam.parse(req.params);
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    ctx.rank.setChatEnabled(id, enabled);
    audit.add(user(req), id, "rank-chat", enabled ? "on" : "off");
    return { enabled };
  });

  app.delete("/api/rank", guard.admin, async (req) => {
    const { serverId } = z.object({ serverId: z.coerce.number().int().positive().optional() }).parse(req.query);
    ctx.rank.reset(serverId ?? null);
    audit.add(user(req), serverId ?? null, "rank-reset", serverId ? "server" : "all servers");
    return { ok: true };
  });

  // ------------------------------------------------------------------ Prometheus

  app.get("/metrics", async (req, reply) => {
    // Disabled unless METRICS_TOKEN is set; Prometheus sends it as a bearer token.
    if (!ctx.metricsToken) return reply.code(404).send({ error: "Not found" });
    if (!checkBearer(req.headers.authorization, ctx.metricsToken)) {
      return reply.code(401).header("www-authenticate", 'Bearer realm="metrics"').send({ error: "Unauthorized" });
    }
    return reply.type("text/plain; version=0.0.4").send(
      renderMetrics({
        servers: () => ctx.servers.list(),
        status: (sid) => ctx.hub.getStatus(sid),
        match: (sid) => ctx.matches.get(sid),
        counters: () => ({ ...ctx.hub.stats, logLines: ctx.live.lineCount }),
      }),
    );
  });
}
