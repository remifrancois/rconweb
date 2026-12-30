import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ServerConfig } from "@rcon/shared";
import type { AppOptions } from "./options.js";
import { SqliteSessionStore } from "./lib/session-store.js";
import { SESSION_TTL_MS } from "./plugins.js";
import { AuditRepo, ServerRepo, RoleRepo, UserRepo } from "./services/repos.js";
import { ServerHub } from "./services/hub.js";
import { LiveFeeds } from "./services/live-feeds.js";
import { redactSecrets } from "./lib/redact.js";
import { ChatRepo, LogSettingsRepo, MatchRepo, MessageRepo, PresetRepo, ScheduleRepo } from "./services/repos2.js";
import { LiveTracker } from "./services/live.js";
import { LogReceiver } from "./services/log-receiver.js";
import { MatchManager } from "./services/match.js";
import { Scheduler } from "./services/scheduler.js";
import { GeoIp, SteamApi } from "./services/enrich.js";
import { AgentRepo, LanRepo, TournamentRepo, WebhookRepo } from "./services/repos3.js";
import { TournamentService } from "./services/tournaments.js";
import { Notifier } from "./services/notify.js";
import { AppearanceRepo } from "./services/appearance.js";
import { RankRepo, RankService, sayText } from "./services/rank.js";
import { createLanServices } from "./services/lan/index.js";
import { AgentPki } from "./services/agent-pki.js";
import { idParam, user } from "./routes/shared.js";
import { guards, type AppContext } from "./routes/context.js";

/** Builds the repositories and services and bundles them, with the role guards and shared helpers, into the route context. */
export async function createContext(app: FastifyInstance, opts: AppOptions): Promise<AppContext> {
  const servers = new ServerRepo(opts.db, opts.box);
  const users = new UserRepo(opts.db);
  const roles = new RoleRepo(opts.db);
  const appearance = new AppearanceRepo(opts.db);
  const audit = new AuditRepo(opts.db);
  const hub = new ServerHub(servers, opts.pollIntervalSec);
  const store = new SqliteSessionStore(opts.db, SESSION_TTL_MS);

  const demoAccounts = opts.demoAccounts?.length ? opts.demoAccounts : null;

  const guard = guards;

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
  hub.onStream = (id, e) => live.ingestStream(id, e);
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
    hub.emit({ type: "console", serverId: server.id, username, command: redactSecrets(command), output: redactSecrets(output), ok, ts: new Date().toISOString() });
  };

  const runScript: AppContext["runScript"] = async (req, server, action, lines) => {
    audit.add(user(req), server.id, action, lines.join(" ; "));
    const results = await hub.execScript(server, lines);
    for (const r of results) pushConsole(user(req), server, r.command, r.ok ? r.output : (r.error ?? ""), r.ok);
    return { ok: results.every((r) => r.ok), results };
  };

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
  new RankService({ repo: rank, live, getServer: (id) => servers.get(id), say: async (s, text) => void (hub.hasAuthFailure(s.id) || (await hub.execMany(s, [sayText(text)]))) });

  const lanRepo = new LanRepo(opts.db);
  const lanx = createLanServices({
    db: opts.db,
    lan: lanRepo,
    tournaments: tournamentRepo,
    rank,
    getServer: (id) => servers.get(id),
    exec: (s, cmds) => hub.execMany(s, cmds),
    notify: (event, text) => notifier.send(event, text),
    audit: (serverId, action, detail) => audit.add("lan", serverId, action, detail),
    matchOf: (id) => matches.get(id),
    dataDir: opts.dataDir,
    log: (m) => app.log.warn(m),
  });
  const scheduler = new Scheduler({
    messages,
    schedules,
    getServer: (id) => servers.get(id),
    script: (s, lines) => hub.execScript(s, lines),
    audit: (serverId, action, detail) => audit.add("scheduler", serverId, action, detail),
    extraTick: (now) => lanx.tick(now),
    skip: (id) => hub.hasAuthFailure(id),
    log: (m) => app.log.warn(m),
  });

  return {
    servers,
    users,
    roles,
    appearance,
    audit,
    chat,
    logSettings,
    presets,
    messages,
    schedules,
    tournaments: tournamentRepo,
    lan: lanRepo,
    lanx,
    webhooks,
    agents: new AgentRepo(opts.db),
    rank,
    store,
    hub,
    feeds: new LiveFeeds(users, store),
    live,
    matches,
    scheduler,
    receiver,
    steam: new SteamApi(opts.steamApiKey ?? null),
    geo: await GeoIp.open(opts.geoipPath ?? null),
    notifier,
    flow: tournaments,
    pki: opts.dataDir ? await AgentPki.load(opts.dataDir, opts.box).catch((e: Error) => {
          app.log.warn(`server manager disabled: ${e.message}`);
          return null;
        }) : null,
    metricsToken: opts.metricsToken ?? null,
    demoAccounts,
    setupCode: opts.setupCode ?? null,
    feedCheckMs: opts.feedCheckMs ?? 30_000,
    guard,
    loadServer,
    pushConsole,
    logCommand,
    runScript,
    enableLogs,
    serversChanged: (s) => {
      hub.emit({ type: "servers-changed" });
      void hub.refresh(s);
    },
  };
}
