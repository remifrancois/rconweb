import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { BUILTIN_PRESETS, GAME_IDS, presetCommands, toSteamId64, type GameId, type Integrations, type Player, type Role, type ServerConfig } from "@rcon/shared";
import type { ServerHub } from "../services/hub.js";
import type { ServerRepo, AuditRepo } from "../services/repos.js";
import type { ChatRepo, LogSettingsRepo, MessageRepo, PresetRepo, ScheduleRepo } from "../services/repos2.js";
import type { LiveTracker } from "../services/live.js";
import type { LogReceiver } from "../services/log-receiver.js";
import { MatchError, resolvePreset, type MatchManager } from "../services/match.js";
import { sayCommand, type Scheduler } from "../services/scheduler.js";
import { parseBanList, unbanCommands } from "../services/bans.js";
import type { GeoIp, SteamApi } from "../services/enrich.js";

type Guard = { preHandler: (req: FastifyRequest, reply: FastifyReply) => Promise<void> };

export interface Phase2Context {
  servers: ServerRepo;
  audit: AuditRepo;
  hub: ServerHub;
  live: LiveTracker;
  chat: ChatRepo;
  logSettings: LogSettingsRepo;
  presets: PresetRepo;
  messages: MessageRepo;
  schedules: ScheduleRepo;
  matches: MatchManager;
  scheduler: Scheduler;
  receiver: LogReceiver | null;
  steam: SteamApi;
  geo: GeoIp;
  guard: Record<Role, Guard>;
  loadServer: (req: FastifyRequest) => ServerConfig;
  pushConsole: (username: string, server: ServerConfig, command: string, output: string, ok: boolean) => void;
}

const idParam = z.object({ id: z.coerce.number().int().positive() });
const oneLine = z.string().trim().min(1).max(180).regex(/^[^\r\n]*$/, "One line only");
const gameEnum = z.enum(GAME_IDS as [GameId, ...GameId[]]);
const serverIds = z.array(z.number().int().positive()).max(200);

const handleMatchError = (reply: FastifyReply, e: unknown) => {
  if (e instanceof MatchError) return reply.code(e.statusCode).send({ error: e.message });
  throw e;
};

/** Adds GeoIP country and Steam profile to players. CS2 status has no SteamID, so it is taken from the logs. */
export async function enrichPlayers(ctx: Phase2Context, serverId: number, players: Player[]): Promise<Player[]> {
  const fromLogs = new Map(Object.values(ctx.live.get(serverId).players).map((p) => [p.name, p.steamId]));
  for (const p of players) {
    if (!p.bot && !p.steamId) p.steamId = fromLogs.get(p.name) ?? null;
    p.country = p.bot ? null : ctx.geo.country(p.ip);
  }
  const profiles = await ctx.steam.profiles(players.filter((p) => !p.bot).map((p) => p.steamId));
  for (const p of players) {
    const id = toSteamId64(p.steamId);
    p.steam = id ? (profiles.get(id) ?? null) : null;
  }
  return players;
}

export function registerPhase2Routes(app: FastifyInstance, ctx: Phase2Context): void {
  const { guard, audit, hub } = ctx;
  const user = (req: FastifyRequest) => req.user!.username;

  const runScript = async (req: FastifyRequest, server: ServerConfig, action: string, lines: string[]) => {
    audit.add(user(req), server.id, action, lines.join(" ; "));
    const results = await hub.execScript(server, lines);
    for (const r of results) ctx.pushConsole(user(req), server, r.command, r.ok ? r.output : (r.error ?? ""), r.ok);
    return { ok: results.every((r) => r.ok), results };
  };

  // ------------------------------------------------------------------ integrations

  app.get("/api/integrations", guard.viewer, async (): Promise<Integrations> => ({
    logReceiver: ctx.receiver?.address ?? { udp: "", http: "", publicAddress: "" },
    steam: ctx.steam.enabled,
    geoip: ctx.geo.enabled,
  }));

  // ------------------------------------------------------------------ presets

  const presetInput = z.object({
    name: z.string().trim().min(1).max(80),
    description: z.string().max(300).default(""),
    game: gameEnum,
    body: z.string().max(20_000),
  });

  app.get("/api/presets", guard.viewer, async () => ({ builtin: BUILTIN_PRESETS, saved: ctx.presets.list() }));

  app.post("/api/presets", guard.admin, async (req, reply) => {
    const p = ctx.presets.create(presetInput.parse(req.body));
    audit.add(user(req), null, "preset-create", p.name);
    return reply.code(201).send(p);
  });

  app.put("/api/presets/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const p = ctx.presets.update(id, presetInput.parse(req.body));
    if (!p) return reply.code(404).send({ error: "Preset not found" });
    audit.add(user(req), null, "preset-update", p.name);
    return p;
  });

  app.delete("/api/presets/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const p = ctx.presets.get(id);
    if (!p || !ctx.presets.delete(id)) return reply.code(404).send({ error: "Preset not found" });
    audit.add(user(req), null, "preset-delete", p.name);
    return { ok: true };
  });

  app.post("/api/servers/:id/preset", guard.operator, async (req, reply) => {
    const server = ctx.loadServer(req);
    const { presetId } = z.object({ presetId: z.string().max(40) }).parse(req.body);
    try {
      return await runScript(req, server, `preset:${presetId}`, resolvePreset(ctx.presets, presetId, server));
    } catch (e) {
      return handleMatchError(reply, e);
    }
  });

  // ------------------------------------------------------------------ logs and live state

  app.post("/api/servers/:id/logs", guard.operator, async (req, reply) => {
    const server = ctx.loadServer(req);
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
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

  app.get("/api/servers/:id/live", guard.viewer, async (req) => {
    const server = ctx.loadServer(req);
    const state = ctx.live.get(server.id);
    state.logsEnabled = ctx.logSettings.get(server.id)?.enabled ?? false;
    return state;
  });

  app.get("/api/chat", guard.viewer, async (req) => {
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

  app.post("/api/servers/:id/say", guard.operator, async (req) => {
    const server = ctx.loadServer(req);
    const { message } = z.object({ message: oneLine }).parse(req.body);
    return runScript(req, server, "say", [sayCommand(message)]);
  });

  // ------------------------------------------------------------------ matches

  const matchInput = z.object({
    presetId: z.string().max(40),
    map: z
      .string()
      .regex(/^[A-Za-z0-9_\-.]{1,64}$/)
      .nullable()
      .default(null),
    team1: z.string().trim().max(32).default("Team A"),
    team2: z.string().trim().max(32).default("Team B"),
    readyNeeded: z.number().int().min(1).max(64),
    knife: z.boolean().default(false),
    password: z.string().max(64).optional(),
  });

  app.get("/api/servers/:id/match", guard.viewer, async (req) => ctx.matches.get(ctx.loadServer(req).id));

  app.post("/api/servers/:id/match", guard.operator, async (req, reply) => {
    const server = ctx.loadServer(req);
    const input = matchInput.parse(req.body);
    try {
      audit.add(user(req), server.id, "match-start", `${input.team1} vs ${input.team2} (${input.presetId}${input.map ? `, ${input.map}` : ""})`);
      return await ctx.matches.start(server, input);
    } catch (e) {
      return handleMatchError(reply, e);
    }
  });

  app.post("/api/servers/:id/match/:action", guard.operator, async (req, reply) => {
    const server = ctx.loadServer(req);
    const { action } = z.object({ action: z.enum(["force-start", "pause", "unpause", "end", "go-live", "swap"]) }).parse(req.params);
    try {
      audit.add(user(req), server.id, `match-${action}`, "");
      return await ctx.matches.control(server.id, action);
    } catch (e) {
      return handleMatchError(reply, e);
    }
  });

  app.get("/api/matches", guard.viewer, async () => ctx.matches.history(100));

  // ------------------------------------------------------------------ messages

  const messageInput = z.object({
    text: oneLine,
    intervalMin: z.number().int().min(1).max(1440).nullable().default(null),
    serverIds: serverIds.default([]),
    enabled: z.boolean().default(true),
  });

  app.get("/api/messages", guard.viewer, async () => ctx.messages.list());

  app.post("/api/messages", guard.operator, async (req, reply) => {
    const m = ctx.messages.create(messageInput.parse(req.body));
    audit.add(user(req), null, "message-create", m.text);
    return reply.code(201).send(m);
  });

  app.put("/api/messages/:id", guard.operator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const m = ctx.messages.update(id, messageInput.parse(req.body));
    if (!m) return reply.code(404).send({ error: "Message not found" });
    audit.add(user(req), null, "message-update", m.text);
    return m;
  });

  app.delete("/api/messages/:id", guard.operator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!ctx.messages.delete(id)) return reply.code(404).send({ error: "Message not found" });
    audit.add(user(req), null, "message-delete", String(id));
    return { ok: true };
  });

  app.post("/api/messages/:id/send", guard.operator, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = z.object({ serverIds: serverIds.optional() }).parse(req.body ?? {});
    const m = ctx.messages.get(id);
    if (!m) return reply.code(404).send({ error: "Message not found" });
    const targets = body.serverIds?.length ? body.serverIds : m.serverIds;
    if (!targets.length) return reply.code(400).send({ error: "Pick at least one server" });
    ctx.messages.markSent(id, new Date().toISOString());
    return { results: await ctx.scheduler.sendTo(targets, [sayCommand(m.text)], `message:${user(req)}`, m.text) };
  });

  // ------------------------------------------------------------------ schedules (admin: they run commands unattended)

  const scheduleInput = z
    .object({
      name: z.string().trim().min(1).max(80),
      kind: z.enum(["daily", "interval"]),
      time: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM")
        .nullable()
        .default(null),
      intervalMin: z.number().int().min(1).max(10_080).nullable().default(null),
      serverIds: serverIds.min(1),
      commands: z.string().min(1).max(10_000),
      enabled: z.boolean().default(true),
    })
    .refine((s) => (s.kind === "daily" ? !!s.time : !!s.intervalMin), "Daily schedules need a time, interval schedules need minutes")
    .refine((s) => presetCommands(s.commands).length > 0, "Add at least one command");

  app.get("/api/schedules", guard.viewer, async () => ctx.schedules.list());

  app.post("/api/schedules", guard.admin, async (req, reply) => {
    const s = ctx.schedules.create(scheduleInput.parse(req.body));
    audit.add(user(req), null, "schedule-create", `${s.name}: ${s.commands}`);
    return reply.code(201).send(s);
  });

  app.put("/api/schedules/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const s = ctx.schedules.update(id, scheduleInput.parse(req.body));
    if (!s) return reply.code(404).send({ error: "Schedule not found" });
    audit.add(user(req), null, "schedule-update", `${s.name}: ${s.commands}`);
    return s;
  });

  app.delete("/api/schedules/:id", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const s = ctx.schedules.get(id);
    if (!s || !ctx.schedules.delete(id)) return reply.code(404).send({ error: "Schedule not found" });
    audit.add(user(req), null, "schedule-delete", s.name);
    return { ok: true };
  });

  app.post("/api/schedules/:id/run", guard.admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const s = ctx.schedules.get(id);
    if (!s) return reply.code(404).send({ error: "Schedule not found" });
    ctx.schedules.markRun(id, new Date().toISOString());
    return { results: await ctx.scheduler.sendTo(s.serverIds, presetCommands(s.commands), `schedule-run:${user(req)}`, s.name) };
  });

  // ------------------------------------------------------------------ bans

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

/** Re-points logs at the receiver when a server stopped sending them (e.g. after a server restart). */
export function startLogKeeper(ctx: Phase2Context, everyMs = 5 * 60_000): NodeJS.Timeout {
  const t = setInterval(async () => {
    if (!ctx.receiver) return;
    for (const { id, secret } of ctx.logSettings.enabledServers()) {
      const server = ctx.servers.get(id);
      const status = ctx.hub.getStatus(id);
      const last = ctx.live.get(id).lastLogAt;
      if (!server?.hasPassword || !status?.online || ctx.hub.hasAuthFailure(id)) continue;
      if (last && Date.now() - new Date(last).getTime() < everyMs) continue;
      await ctx.hub.execScript(server, ctx.receiver.enableCommands(server, secret));
    }
  }, everyMs);
  t.unref?.();
  return t;
}
