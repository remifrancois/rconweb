import type { FastifyReply, FastifyRequest } from "fastify";
import { hasPermission, type Permission, type ServerConfig } from "@rcon/shared";
import type { AppearanceRepo } from "../services/appearance.js";
import type { SqliteSessionStore } from "../lib/session-store.js";
import type { AuditRepo, RoleRepo, ServerRepo, UserRepo } from "../services/repos.js";
import type { ChatRepo, LogSettingsRepo, MessageRepo, PresetRepo, ScheduleRepo } from "../services/repos2.js";
import type { AgentRepo, LanRepo, TournamentRepo, WebhookRepo } from "../services/repos3.js";
import type { RankRepo } from "../services/rank.js";
import type { ServerHub } from "../services/hub.js";
import type { LiveFeeds } from "../services/live-feeds.js";
import type { LiveTracker } from "../services/live.js";
import type { LogReceiver } from "../services/log-receiver.js";
import type { MatchManager } from "../services/match.js";
import type { Scheduler } from "../services/scheduler.js";
import type { GeoIp, SteamApi } from "../services/enrich.js";
import type { Notifier } from "../services/notify.js";
import type { TournamentService } from "../services/tournaments.js";
import type { LanServices } from "../services/lan/index.js";
import type { AgentPki } from "../services/agent-pki.js";

export type Guard = { preHandler: (req: FastifyRequest, reply: FastifyReply) => Promise<void> };

const allow = (test: (user: NonNullable<FastifyRequest["user"]>) => boolean): Guard => ({
  preHandler: async (req, reply) => {
    if (!req.user) return reply.code(401).send({ error: "Not signed in" });
    if (!test(req.user)) return reply.code(403).send({ error: "Your role does not allow this" });
  },
});

/** Route guards. Every route has one, except health, metrics and sign-in. */
export const guards = {
  /** Any account: reading. */
  signedIn: allow(() => true),
  /** Any account whose role has at least one of the permissions. */
  can: (...anyOf: Permission[]): Guard => allow((user) => hasPermission(user, ...anyOf)),
  /** The built-in admin role: users and roles. */
  admin: allow((user) => user.role === "admin"),
};

export interface ScriptResult {
  ok: boolean;
  results: Awaited<ReturnType<ServerHub["execScript"]>>;
}

/** Everything the route modules share: repositories, services, role guards and the common helpers. */
export interface AppContext {
  // repositories
  servers: ServerRepo;
  users: UserRepo;
  roles: RoleRepo;
  appearance: AppearanceRepo;
  audit: AuditRepo;
  chat: ChatRepo;
  logSettings: LogSettingsRepo;
  presets: PresetRepo;
  messages: MessageRepo;
  schedules: ScheduleRepo;
  tournaments: TournamentRepo;
  lan: LanRepo;
  lanx: LanServices;
  webhooks: WebhookRepo;
  agents: AgentRepo;
  rank: RankRepo;
  store: SqliteSessionStore;
  // services
  hub: ServerHub;
  feeds: LiveFeeds;
  live: LiveTracker;
  matches: MatchManager;
  scheduler: Scheduler;
  receiver: LogReceiver | null;
  steam: SteamApi;
  geo: GeoIp;
  notifier: Notifier;
  flow: TournamentService;
  pki: AgentPki | null;
  // configuration
  metricsToken: string | null;
  /** Usernames offered by the password-less demo sign-in, or null when demo mode is off. */
  demoAccounts: string[] | null;
  /** Code that must be typed to create the first admin, or null. */
  setupCode: string | null;
  /** How often each live feed is checked against its session. */
  feedCheckMs: number;
  // helpers
  guard: typeof guards;
  loadServer: (req: FastifyRequest) => ServerConfig;
  pushConsole: (username: string, server: ServerConfig, command: string, output: string, ok: boolean) => void;
  logCommand: (req: FastifyRequest, server: ServerConfig, action: string, commands: string[]) => void;
  runScript: (req: FastifyRequest, server: ServerConfig, action: string, lines: string[]) => Promise<ScriptResult>;
  enableLogs: (server: ServerConfig) => Promise<boolean>;
  /** Tells connected panels the server list changed and re-polls the given server. */
  serversChanged: (server: ServerConfig) => void;
}
