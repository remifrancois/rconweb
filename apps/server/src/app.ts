import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import session from "@fastify/session";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import { z } from "zod";
import {
  GAMES,
  GAME_IDS,
  PLUGIN_LABELS,
  QUICK_ACTIONS,
  supportedPlayerActions,
  type Role,
  type ServerConfig,
  type User,
  type WsEvent,
} from "@rcon/shared";
import type { DB } from "./lib/db.js";
import { DUMMY_HASH, hashPassword, verifyPassword, type SecretBox } from "./lib/crypto.js";
import { SqliteSessionStore } from "./lib/session-store.js";
import { AuditRepo, ServerRepo, UserRepo } from "./services/repos.js";
import { ServerHub } from "./services/hub.js";
import { renderPlayerAction, renderQuickAction, TemplateError } from "./services/templates.js";
import { ChatRepo, LogSettingsRepo, MatchRepo, MessageRepo, PresetRepo, ScheduleRepo } from "./services/repos2.js";
import { LiveTracker } from "./services/live.js";
import { LogReceiver } from "./services/log-receiver.js";
import { MatchManager } from "./services/match.js";
import { Scheduler } from "./services/scheduler.js";
import { GeoIp, SteamApi } from "./services/enrich.js";
import { enrichPlayers, registerPhase2Routes, startLogKeeper, type Phase2Context } from "./routes/phase2.js";
import { AgentRepo, LanRepo, TournamentRepo, WebhookRepo } from "./services/repos3.js";
import { TournamentService } from "./services/tournaments.js";
import { Notifier } from "./services/notify.js";
import { registerPhase3Routes } from "./routes/phase3.js";
import { RankRepo, RankService, sayText } from "./services/rank.js";
import { AgentPki } from "./services/agent-pki.js";
import { registerAgentRoutes } from "./routes/agents.js";
import { registerAdminToolRoutes } from "./routes/admin-tools.js";

declare module "fastify" {
  interface Session {
    userId?: number;
  }
  interface FastifyRequest {
    user: User | null;
  }
}

export interface AppOptions {
  db: DB;
  box: SecretBox;
  sessionSecret: string;
  port: number;
  pollIntervalSec: number;
  /** Hostnames the panel answers to. Anything else is rejected (DNS rebinding protection). */
  allowedHosts: string[];
  extraOrigins: string[];
  webDist?: string;
  /** Starts the status poller, scheduler and log keeper. Off in tests. */
  startPoller?: boolean;
  logger?: boolean;
  /** Game log receiver. Omit to disable. */
  logReceiver?: { host: string; port: number; publicAddress: string };
  steamApiKey?: string | null;
  geoipPath?: string | null;
  /** Bearer token for GET /metrics. Unset = endpoint disabled. */
  metricsToken?: string | null;
  /** Data dir for the agent PKI. Unset = server manager disabled. */
  dataDir?: string;
  /** Delay before the next map of a series auto-launches. */
  nextMapDelayMs?: number;
  /**
   * DEMO ONLY (set by scripts/demo, never by the real entrypoint): usernames anyone can sign in as
   * without a password via POST /api/auth/demo. When unset the route does not exist.
   */
  demoAccounts?: string[];
  /**
   * LOCAL DEV ONLY (env DEMO_BYPASS=1, loopback host only): skips the first-admin setup. Creates an
   * admin "demo" with a random password if the panel has no user yet, and enables the password-less
   * "Enter demo mode" button for that account.
   */
  demoBypass?: boolean;
}

const SESSION_TTL_MS = 7 * 24 * 3600_000;
const ROLE_RANK: Record<Role, number> = { viewer: 0, operator: 1, admin: 2 };

const serverInput = z.object({
  name: z.string().trim().min(1).max(80),
  game: z.enum(GAME_IDS as [string, ...string[]]),
  host: z
    .string()
    .trim()
    .min(1)
    .max(253)
    .regex(/^[A-Za-z0-9.\-:\[\]]+$/, "Host must be an IP address or hostname"),
  port: z.number().int().min(1).max(65535),
  rconPort: z.number().int().min(1).max(65535).nullable().optional(),
  rconPassword: z.string().max(128).optional(),
  adminPlugin: z.enum(["none", "amxmodx", "sourcemod", "cssharp"]),
  group: z.string().trim().max(60).optional(),
  notes: z.string().max(2000).optional(),
});

const credentials = z.object({
  username: z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_.\-]+$/),
  password: z.string().min(10).max(256),
});

const idParam = z.object({ id: z.coerce.number().int().positive() });

export async function buildApp(opts: AppOptions): Promise<{ app: FastifyInstance; hub: ServerHub; ctx: Phase2Context; tournaments: TournamentService }> {
  const app = Fastify({
    logger: opts.logger ?? false,
    bodyLimit: 64 * 1024,
    trustProxy: false,
  });
  const servers = new ServerRepo(opts.db, opts.box);
  const users = new UserRepo(opts.db);
  const audit = new AuditRepo(opts.db);
  const hub = new ServerHub(servers, opts.pollIntervalSec);
  const store = new SqliteSessionStore(opts.db, SESSION_TTL_MS);

  const allowedOrigins = new Set<string>(opts.extraOrigins);
  for (const h of opts.allowedHosts) allowedOrigins.add(`http://${h}:${opts.port}`);
  const allowedHostHeaders = new Set(opts.allowedHosts.flatMap((h) => [h, `${h}:${opts.port}`]));

  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, _req, reply) => {
    if (err instanceof z.ZodError) {
      return reply.code(400).send({ error: err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") });
    }
    if (err instanceof TemplateError) return reply.code(400).send({ error: err.message });
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    if (status >= 500) app.log.error(err);
    return reply.code(status).send({ error: status >= 500 ? "Internal error" : err.message });
  });

  // DNS rebinding: a malicious site resolving to 127.0.0.1 would send its own Host header.
  app.addHook("onRequest", async (req, reply) => {
    const host = (req.headers.host ?? "").toLowerCase();
    if (!allowedHostHeaders.has(host)) {
      return reply.code(421).send({ error: "Unknown host" });
    }
    // CSRF: browsers always send Origin on cross-site state-changing requests and on WebSocket upgrades.
    const origin = req.headers.origin;
    const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method) || req.headers.upgrade === "websocket";
    if (unsafe && origin !== undefined && !allowedOrigins.has(origin)) {
      return reply.code(403).send({ error: "Cross-origin request blocked" });
    }
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        connectSrc: ["'self'"],
        // Steam avatars come from Valve's CDN.
        imgSrc: ["'self'", "data:", "https://avatars.steamstatic.com", "https://avatars.akamai.steamstatic.com", "https://avatars.cloudflare.steamstatic.com"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null,
      },
    },
    // Plain http on loopback: HSTS would break the panel.
    hsts: false,
  });
  await app.register(rateLimit, { global: false });
  await app.register(cookie);
  await app.register(session, {
    secret: opts.sessionSecret,
    cookieName: "rcon_sid",
    store,
    saveUninitialized: false,
    rolling: true,
    cookie: { httpOnly: true, sameSite: "strict", secure: "auto", maxAge: SESSION_TTL_MS, path: "/" },
  });
  await app.register(websocket);

  app.decorateRequest("user", null);
  app.addHook("preHandler", async (req) => {
    const uid = req.session?.userId;
    req.user = uid ? users.get(uid) : null;
  });

  const requireRole =
    (role: Role) =>
    async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
      if (!req.user) return reply.code(401).send({ error: "Not signed in" });
      if (ROLE_RANK[req.user.role] < ROLE_RANK[role]) return reply.code(403).send({ error: "Insufficient role" });
    };
  const viewer = { preHandler: requireRole("viewer") };
  const operator = { preHandler: requireRole("operator") };
  const admin = { preHandler: requireRole("admin") };

  // Phase 2 services: logs, live state, matches, presets, messages, schedules, enrichment.
  const chat = new ChatRepo(opts.db);
  const logSettings = new LogSettingsRepo(opts.db);
  const presets = new PresetRepo(opts.db);
  const live = new LiveTracker(chat, (e) => hub.emit(e));
  const receiver = opts.logReceiver
    ? new LogReceiver({
        ...opts.logReceiver,
        servers,
        settings: logSettings,
        onLine: (id, body) => live.ingest(id, body),
        logger: { warn: (m) => app.log.warn(m), info: (m) => app.log.info(m) },
      })
    : null;
  const matches = new MatchManager({
    getServer: (id) => servers.get(id),
    exec: (s, cmds) => hub.execMany(s, cmds),
    script: (s, lines) => hub.execScript(s, lines),
    currentMap: async (s) => (await hub.refresh(s)).info?.map ?? null,
    live,
    repo: new MatchRepo(opts.db),
    presets,
    emit: (e) => hub.emit(e),
    log: (m) => app.log.warn(m),
  });
  const messages = new MessageRepo(opts.db);
  const schedules = new ScheduleRepo(opts.db);
  const scheduler = new Scheduler({
    messages,
    schedules,
    getServer: (id) => servers.get(id),
    script: (s, lines) => hub.execScript(s, lines),
    audit: (serverId, action, detail) => audit.add("scheduler", serverId, action, detail),
  });

  const loadServer = (req: FastifyRequest): ServerConfig => {
    const { id } = idParam.parse(req.params);
    const s = servers.get(id);
    if (!s) throw Object.assign(new Error("Server not found"), { statusCode: 404 });
    return s;
  };

  const logCommand = (req: FastifyRequest, server: ServerConfig, action: string, commands: string[]) => {
    audit.add(req.user!.username, server.id, action, commands.join(" ; "));
  };

  const pushConsole = (username: string, server: ServerConfig, command: string, output: string, ok: boolean) => {
    hub.emit({ type: "console", serverId: server.id, username, command, output, ok, ts: new Date().toISOString() });
  };

  // ------------------------------------------------------------------ auth

  app.get("/api/health", async () => ({ ok: true }));

  if (opts.demoBypass && users.count() === 0) {
    users.createFirstAdmin("demo", hashPassword(randomBytes(24).toString("hex")));
  }
  const demoAccounts = opts.demoAccounts?.length ? opts.demoAccounts : opts.demoBypass ? ["demo"] : null;
  app.get("/api/auth/state", async (req) => ({
    setupRequired: users.count() === 0,
    user: req.user,
    demo: demoAccounts ? demoAccounts.map((u) => ({ username: u, role: users.findForLogin(u)?.user.role ?? null })) : undefined,
  }));

  const authLimit = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  app.post("/api/auth/setup", authLimit, async (req, reply) => {
    const body = credentials.parse(req.body);
    const user = users.createFirstAdmin(body.username, hashPassword(body.password));
    if (!user) return reply.code(409).send({ error: "Setup already done" });
    await req.session.regenerate();
    req.session.userId = user.id;
    audit.add(user.username, null, "setup", "first admin created");
    return { user };
  });

  if (demoAccounts) {
    app.log.warn("DEMO MODE: password-less sign-in is enabled for " + demoAccounts.join(", "));
    app.post("/api/auth/demo", authLimit, async (req, reply) => {
      const { username } = z.object({ username: z.enum(demoAccounts as [string, ...string[]]).default(demoAccounts[0]!) }).parse(req.body ?? {});
      const found = users.findForLogin(username);
      if (!found) return reply.code(404).send({ error: "Demo account not found" });
      await req.session.regenerate();
      req.session.userId = found.user.id;
      audit.add(found.user.username, null, "demo-login", req.ip);
      return { user: found.user };
    });
  }

  app.post("/api/auth/login", authLimit, async (req, reply) => {
    const body = z.object({ username: z.string().max(64), password: z.string().max(256) }).parse(req.body);
    const found = users.findForLogin(body.username.trim());
    const ok = verifyPassword(body.password, found?.hash ?? DUMMY_HASH) && !!found;
    if (!ok || !found) {
      audit.add(body.username.slice(0, 32), null, "login-failed", req.ip);
      return reply.code(401).send({ error: "Invalid username or password" });
    }
    await req.session.regenerate();
    req.session.userId = found.user.id;
    audit.add(found.user.username, null, "login", req.ip);
    return { user: found.user };
  });

  app.post("/api/auth/logout", async (req) => {
    await req.session.destroy();
    return { ok: true };
  });

  // ------------------------------------------------------------------ metadata

  app.get("/api/meta", viewer, async () => ({
    games: GAMES,
    plugins: PLUGIN_LABELS,
    quickActions: QUICK_ACTIONS,
  }));

  // ------------------------------------------------------------------ servers

  app.get("/api/servers", viewer, async () => {
    const list = servers.list();
    return list.map((s) => ({
      ...s,
      status: hub.getStatus(s.id) ?? null,
      playerActions: supportedPlayerActions(s.game, s.adminPlugin),
    }));
  });

  app.get("/api/servers/:id", viewer, async (req) => {
    const s = loadServer(req);
    return { ...s, status: hub.getStatus(s.id) ?? null, playerActions: supportedPlayerActions(s.game, s.adminPlugin) };
  });

  app.post("/api/servers", admin, async (req, reply) => {
    const input = serverInput.parse(req.body) as z.infer<typeof serverInput> & { game: ServerConfig["game"] };
    const s = servers.create(input);
    audit.add(req.user!.username, s.id, "server-create", `${s.name} ${s.host}:${s.port}`);
    hub.emit({ type: "servers-changed" });
    void hub.refresh(s);
    return reply.code(201).send(s);
  });

  app.put("/api/servers/:id", admin, async (req) => {
    const existing = loadServer(req);
    const input = serverInput.parse(req.body) as z.infer<typeof serverInput> & { game: ServerConfig["game"] };
    const s = servers.update(existing.id, input)!;
    hub.forget(s.id);
    audit.add(req.user!.username, s.id, "server-update", `${s.name} ${s.host}:${s.port}${input.rconPassword ? " (password changed)" : ""}`);
    hub.emit({ type: "servers-changed" });
    void hub.refresh(s);
    return s;
  });

  app.delete("/api/servers/:id", admin, async (req) => {
    const s = loadServer(req);
    servers.delete(s.id);
    hub.forget(s.id);
    live.forget(s.id);
    audit.add(req.user!.username, null, "server-delete", `${s.name} ${s.host}:${s.port}`);
    hub.emit({ type: "servers-changed" });
    return { ok: true };
  });

  app.post("/api/servers/:id/refresh", viewer, async (req) => hub.refresh(loadServer(req)));

  app.get("/api/servers/:id/players", viewer, async (req) => {
    const s = loadServer(req);
    // Viewers get the public A2S list only; RCON status (IPs, SteamIDs) needs operator.
    const canRcon = ROLE_RANK[req.user!.role] >= ROLE_RANK.operator;
    const res = await hub.players(canRcon ? s : { ...s, hasPassword: false });
    if (canRcon) await enrichPlayers(ctx, s.id, res.players);
    return res;
  });

  app.get("/api/servers/:id/maps", operator, async (req) => ({ maps: await hub.maps(loadServer(req)) }));

  app.post("/api/servers/:id/command", operator, async (req) => {
    const s = loadServer(req);
    const { command } = z.object({ command: z.string().trim().min(1).max(1000).regex(/^[^\r\n]*$/, "One line only") }).parse(req.body);
    logCommand(req, s, "command", [command]);
    const result = await hub.exec(s, command);
    pushConsole(req.user!.username, s, command, result.ok ? result.output : (result.error ?? ""), result.ok);
    return result;
  });

  app.post("/api/servers/:id/action", operator, async (req, reply) => {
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

  app.post("/api/servers/:id/player-action", operator, async (req) => {
    const s = loadServer(req);
    const body = z
      .object({
        action: z.enum(["kick", "ban", "banip", "mute", "unmute", "gag", "ungag"]),
        userId: z.number().int().nonnegative().optional(),
        name: z.string().max(128).optional(),
        ip: z.string().max(64).optional(),
        steamId: z.string().max(64).optional(),
        reason: z.string().max(200).optional(),
        minutes: z.number().int().nonnegative().optional(),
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

  app.post("/api/broadcast", operator, async (req) => {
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

  // ------------------------------------------------------------------ audit & users

  app.get("/api/audit", admin, async (req) => {
    const q = z
      .object({ limit: z.coerce.number().int().min(1).max(1000).default(200), serverId: z.coerce.number().int().positive().optional() })
      .parse(req.query);
    return audit.list(q);
  });

  app.get("/api/users", admin, async () => users.list());

  const roleEnum = z.enum(["admin", "operator", "viewer"]);

  app.post("/api/users", admin, async (req, reply) => {
    const body = credentials.extend({ role: roleEnum }).parse(req.body);
    if (users.findForLogin(body.username)) return reply.code(409).send({ error: "Username already taken" });
    const u = users.create(body.username, hashPassword(body.password), body.role);
    audit.add(req.user!.username, null, "user-create", `${u.username} (${u.role})`);
    return reply.code(201).send(u);
  });

  app.put("/api/users/:id", admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const body = z.object({ role: roleEnum.optional(), password: z.string().min(10).max(256).optional() }).parse(req.body);
    const target = users.get(id);
    if (!target) return reply.code(404).send({ error: "User not found" });
    if (target.role === "admin" && body.role && body.role !== "admin" && users.adminCount() <= 1) {
      return reply.code(400).send({ error: "Keep at least one admin" });
    }
    const u = users.update(id, { role: body.role, passwordHash: body.password ? hashPassword(body.password) : undefined });
    if (body.password || body.role) store.destroyForUser(id);
    audit.add(req.user!.username, null, "user-update", `${target.username}${body.role ? ` role=${body.role}` : ""}${body.password ? " password" : ""}`);
    return u;
  });

  app.delete("/api/users/:id", admin, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const target = users.get(id);
    if (!target) return reply.code(404).send({ error: "User not found" });
    if (target.id === req.user!.id) return reply.code(400).send({ error: "You cannot delete yourself" });
    if (target.role === "admin" && users.adminCount() <= 1) return reply.code(400).send({ error: "Keep at least one admin" });
    users.delete(id);
    store.destroyForUser(id);
    audit.add(req.user!.username, null, "user-delete", target.username);
    return { ok: true };
  });

  const ctx: Phase2Context = {
    servers,
    audit,
    hub,
    live,
    chat,
    logSettings,
    presets,
    messages,
    schedules,
    matches,
    scheduler,
    receiver,
    steam: new SteamApi(opts.steamApiKey ?? null),
    geo: await GeoIp.open(opts.geoipPath ?? null),
    guard: { viewer, operator, admin },
    loadServer,
    pushConsole,
  };
  registerPhase2Routes(app, ctx);
  registerAdminToolRoutes(app, { hub, audit, loadServer, pushConsole, guard: { viewer, operator, admin } });

  // ------------------------------------------------------------------ phase 3 & 4

  const enableLogs = async (server: ServerConfig): Promise<boolean> => {
    if (!receiver || !server.hasPassword) return false;
    const secret = logSettings.rotate(server.id);
    logSettings.setEnabled(server.id, true);
    const res = await hub.execScript(server, receiver.enableCommands(server, secret));
    const ok = res.every((r) => r.ok);
    if (!ok) logSettings.setEnabled(server.id, false);
    live.setLogsEnabled(server.id, ok);
    audit.add("panel", server.id, "logs-enable", ok ? "auto" : "auto (failed)");
    return ok;
  };
  const webhooks = new WebhookRepo(opts.db, opts.box);
  const notifier = new Notifier(webhooks, (m) => app.log.warn(m));
  const tournamentRepo = new TournamentRepo(opts.db);
  const tournaments = new TournamentService({
    repo: tournamentRepo,
    matches,
    presets,
    logSettings,
    getServer: (id) => servers.get(id),
    getStatus: (id) => hub.getStatus(id),
    logCommands: (s) => (receiver ? receiver.enableCommands(s, "…") : null),
    enableLogs,
    exec: (s, cmds) => hub.execMany(s, cmds),
    emit: (e) => hub.emit(e),
    notify: (event, text) => notifier.send(event, text),
    nextMapDelayMs: opts.nextMapDelayMs,
    log: (m) => app.log.warn(m),
  });
  const rank = new RankRepo(opts.db);
  new RankService({ repo: rank, live, getServer: (id) => servers.get(id), say: async (s, text) => void (await hub.execMany(s, [sayText(text)])) });
  registerPhase3Routes(app, {
    rank,
    servers,
    audit,
    hub,
    live,
    matches,
    presets,
    tournaments: tournamentRepo,
    flow: tournaments,
    lan: new LanRepo(opts.db),
    webhooks,
    notifier,
    metricsToken: opts.metricsToken ?? null,
    enableLogs,
    guard: { viewer, operator, admin },
  });

  registerAgentRoutes(app, {
    pki: opts.dataDir ? await AgentPki.load(opts.dataDir) : null,
    agents: new AgentRepo(opts.db),
    servers,
    audit,
    admin,
    onServersChanged: (s) => {
      hub.emit({ type: "servers-changed" });
      void hub.refresh(s);
    },
  });

  // Webhook triggers: match live/end and server up/down (after two failed polls, to avoid flapping).
  const wentLive = new Set<number>();
  const downCount = new Map<number, number>();
  const announcedDown = new Set<number>();
  hub.events.on("event", (e: WsEvent) => {
    if (e.type === "match" && e.match) {
      const m = e.match;
      const name = servers.get(m.serverId)?.name ?? `#${m.serverId}`;
      if (m.phase === "live" && !wentLive.has(m.id)) {
        wentLive.add(m.id);
        notifier.send("match-start", `▶️ ${m.settings.team1} vs ${m.settings.team2} is live on ${name}${m.settings.map ? ` (${m.settings.map})` : ""}`);
      }
      if (m.phase === "ended" && wentLive.delete(m.id)) {
        notifier.send("match-end", `🏁 ${m.settings.team1} ${m.score1} - ${m.score2} ${m.settings.team2} on ${name}${m.endedBy === "admin" ? " (ended by admin)" : ""}`);
      }
    }
    if (e.type === "status") {
      const id = e.status.serverId;
      const name = servers.get(id)?.name ?? `#${id}`;
      if (e.status.online) {
        downCount.delete(id);
        if (announcedDown.delete(id)) notifier.send("server-up", `✅ ${name} is back online`);
      } else {
        const n = (downCount.get(id) ?? 0) + 1;
        downCount.set(id, n);
        if (n === 2) {
          announcedDown.add(id);
          notifier.send("server-down", `🔴 ${name} is not answering (${e.status.error ?? "offline"})`);
        }
      }
    }
  });

  // ------------------------------------------------------------------ websocket

  app.get("/api/ws", { websocket: true, preHandler: requireRole("viewer") }, (socket, req) => {
    const send = (event: WsEvent) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(event));
    };
    for (const status of hub.allStatuses()) send({ type: "status", status });
    hub.events.on("event", send);
    const ping = setInterval(() => socket.ping(), 30_000);
    socket.on("close", () => {
      clearInterval(ping);
      hub.events.off("event", send);
    });
    // The socket is push-only; ignore anything the client sends.
    socket.on("message", () => undefined);
    void req;
  });

  // ------------------------------------------------------------------ static web app

  if (opts.webDist && fs.existsSync(path.join(opts.webDist, "index.html"))) {
    await app.register(fastifyStatic, { root: opts.webDist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/") || req.method !== "GET") return reply.code(404).send({ error: "Not found" });
      return reply.sendFile("index.html");
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: "Not found" }));
  }

  if (receiver) {
    app.addHook("onReady", async () => receiver.start());
    app.addHook("onClose", async () => receiver.stop());
  }
  matches.restore();
  app.addHook("onClose", async () => matches.stop());
  if (opts.startPoller !== false) {
    let keeper: NodeJS.Timeout | null = null;
    app.addHook("onReady", async () => {
      hub.start();
      scheduler.start();
      keeper = startLogKeeper(ctx);
    });
    app.addHook("onClose", async () => {
      hub.stop();
      scheduler.stop();
      if (keeper) clearInterval(keeper);
    });
  }

  return { app, hub, ctx, tournaments };
}
