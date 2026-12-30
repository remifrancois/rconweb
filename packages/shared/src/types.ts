import type { Permission } from "./permissions.js";

import type { Tournament, TournamentFormat, TournamentOptions, TournamentTeam } from "./tournament/types.js";

/** Every game the panel knows (see games/index.ts). Only games with the `server` capability can be added as servers. */
export type GameId =
  | "cs16" | "css" | "cs2"
  | "tf2" | "l4d2" | "gmod"
  | "q3a" | "ql" | "qw"
  | "doom3" | "quake4"
  | "mohaa"
  | "bf1942" | "bf2"
  | "bfbc2" | "bf3" | "bf4"
  | "arma3" | "dayz"
  | "hll" | "rust"
  | "punkbuster"
  | "tmf" | "tm2020"
  | "minecraft"
  | "ut99" | "ut2004"
  | "wc3" | "fortnite";

/** Admin plugin installed on the server. Decides which kick/ban/mute commands are used. */
export type AdminPlugin = "none" | "amxmodx" | "sourcemod" | "cssharp";

/** Id of a role: a built-in one ("admin", "operator", "viewer") or a custom one. */
export type Role = string;

export interface User {
  id: number;
  username: string;
  role: Role;
  /** Name of a custom role, or null for the built-in ones (the page translates those). */
  roleName: string | null;
  permissions: Permission[];
  createdAt: string;
}

export interface ServerConfig {
  id: number;
  name: string;
  game: GameId;
  host: string;
  port: number;
  /** Separate RCON port, when it differs from the game port (rare). */
  rconPort: number | null;
  /** Remote administration user name, for the protocols that have one (see GameModule.rconUser). */
  rconUser: string;
  adminPlugin: AdminPlugin;
  /** Free-form group, e.g. a LAN name or "Scrims". */
  group: string;
  notes: string;
  hasPassword: boolean;
  createdAt: string;
}

export interface ServerInput {
  name: string;
  game: GameId;
  host: string;
  port: number;
  rconPort?: number | null;
  rconUser?: string;
  /** Omit or leave empty on update to keep the stored password. */
  rconPassword?: string;
  adminPlugin: AdminPlugin;
  group?: string;
  notes?: string;
}

export interface A2SInfo {
  name: string;
  map: string;
  folder: string;
  game: string;
  players: number;
  maxPlayers: number;
  bots: number;
  serverType: string;
  environment: string;
  visibility: "public" | "private";
  vac: boolean;
  version: string;
  keywords?: string;
  gamePort?: number;
  /** Steam app id from the Source A2S_INFO reply (absent in the GoldSrc format). */
  appId?: number;
}

export interface A2SPlayer {
  /** Set by the query protocols that report it (Quake, GameSpy). */
  ping?: number;
  name: string;
  score: number;
  duration: number;
}

export interface ServerStatus {
  serverId: number;
  online: boolean;
  ping: number | null;
  info: A2SInfo | null;
  error?: string;
  updatedAt: string;
}

export interface Player {
  userId: number | null;
  /** ISO country code from GeoIP, "LAN" for private addresses. */
  country?: string | null;
  steam?: SteamProfile | null;
  name: string;
  steamId: string | null;
  ip: string | null;
  ping: number | null;
  /** Connected time as shown by the server, e.g. "12:34". */
  time: string | null;
  score: number | null;
  bot: boolean;
  state: string | null;
}

export interface PlayersResult {
  /** "query" = the game's public status query (no RCON password). */
  source: "rcon" | "a2s" | "query";
  players: Player[];
  rconError?: string;
}

export type PlayerAction =
  | "kick"
  | "ban"
  | "banip"
  | "mute"
  | "unmute"
  | "gag"
  | "ungag"
  | "silence"
  | "unsilence"
  | "slay"
  | "slap"
  | "burn"
  | "beacon"
  | "rename"
  | "psay"
  | "votekick"
  | "voteban"
  | "voteslay"
  | "voteburn";

/** Every player action, in the order the UI lists them. */
export const PLAYER_ACTIONS: PlayerAction[] = [
  "kick", "ban", "banip", "mute", "unmute", "gag", "ungag", "silence", "unsilence",
  "slay", "slap", "burn", "beacon", "rename", "psay", "votekick", "voteban", "voteslay", "voteburn",
];

export interface PlayerActionInput {
  action: PlayerAction;
  userId?: number;
  name?: string;
  ip?: string;
  steamId?: string;
  reason?: string;
  /** Ban/mute duration in minutes. 0 = permanent. */
  minutes?: number;
  /** Slap damage (0-100). */
  damage?: number;
  /** Burn time in seconds. */
  seconds?: number;
  /** Private message text (psay). */
  message?: string;
  /** New player name (rename). */
  newName?: string;
}

export interface CommandResult {
  serverId: number;
  ok: boolean;
  command: string;
  output: string;
  error?: string;
  durationMs: number;
}

export interface AuditEntry {
  id: number;
  ts: string;
  username: string;
  serverId: number | null;
  serverName: string | null;
  action: string;
  detail: string;
}

/** Messages pushed from the server over the WebSocket. */
export type WsEvent =
  | { type: "status"; status: ServerStatus }
  | {
      type: "console";
      serverId: number;
      username: string;
      command: string;
      output: string;
      ok: boolean;
      ts: string;
    }
  | { type: "servers-changed" }
  | { type: "log"; line: LogLine }
  | { type: "live"; state: LiveState }
  | { type: "match"; match: MatchState | null; serverId: number }
  | { type: "tournament"; id: number }
  | { type: "lan"; id: number }
  /** The rights of some users changed: each page asks again who it is. */
  | { type: "roles-changed" }
  | { type: "appearance-changed" };

// ---------------------------------------------------------------- phase 2

export type Team = "CT" | "TERRORIST" | "SPECTATOR" | "UNASSIGNED";

/** A player reference as it appears in game logs: "Name<userid><steamid><team>". */
export interface LogPlayer {
  name: string;
  userId: number;
  steamId: string;
  team: Team | null;
}

export type LogEvent =
  | { kind: "chat"; player: LogPlayer; message: string; teamOnly: boolean }
  | { kind: "connect"; player: LogPlayer; address: string | null }
  | { kind: "enter"; player: LogPlayer }
  | { kind: "disconnect"; player: LogPlayer; reason: string }
  | { kind: "team"; player: LogPlayer; team: Team }
  | { kind: "kill"; killer: LogPlayer; victim: LogPlayer; weapon: string; headshot: boolean }
  | { kind: "assist"; assister: LogPlayer; victim: LogPlayer }
  | { kind: "player-trigger"; player: LogPlayer; action: string }
  | { kind: "round-start" }
  | { kind: "round-end"; winner: Team | null; reason: string | null; ct: number | null; t: number | null }
  | { kind: "team-score"; team: Team; score: number }
  | { kind: "match-start"; map: string | null }
  | { kind: "game-over"; map: string | null; ct: number | null; t: number | null }
  | { kind: "map"; map: string };

export interface LogLine {
  serverId: number;
  ts: string;
  raw: string;
  event: LogEvent | null;
}

export interface ChatMessage {
  id: number;
  serverId: number;
  serverName: string | null;
  ts: string;
  name: string;
  steamId: string | null;
  team: string | null;
  teamOnly: boolean;
  message: string;
}

export interface KillFeedEntry {
  ts: string;
  killer: string;
  killerTeam: Team | null;
  victim: string;
  victimTeam: Team | null;
  weapon: string;
  headshot: boolean;
}

export interface LiveState {
  serverId: number;
  logsEnabled: boolean;
  lastLogAt: string | null;
  map: string | null;
  scoreCT: number;
  scoreT: number;
  round: number;
  kills: KillFeedEntry[];
  /** steamId or name -> stats seen in logs since the panel started. */
  players: Record<string, { name: string; steamId: string | null; team: Team | null; kills: number; deaths: number; headshots: number }>;
}

export type MatchPhase = "warmup" | "knife" | "knife-choice" | "live" | "halftime" | "paused" | "ended";

export interface MatchSettings {
  presetId: string;
  map: string | null;
  team1: string;
  team2: string;
  /** Players who must type !ready. */
  readyNeeded: number;
  knife: boolean;
  /** Server join password for the match. Empty = unchanged. */
  password?: string;
  /** Sent before the map change (e.g. tv_enable 1, which needs a map load on CS2). Validated by the caller. */
  preCommands?: string[];
  /** Sent after the config (e.g. hostname, tv_record). Validated by the caller. */
  postCommands?: string[];
  /** Set when the match is one map of a tournament series. */
  tournament?: { id: number; matchId: string; mapIndex: number; /** Which series slot is team1 (starts CT). */ team1Slot: 0 | 1 };
}

export interface MatchState {
  id: number;
  serverId: number;
  settings: MatchSettings;
  phase: MatchPhase;
  pausedFrom: MatchPhase | null;
  /** Which side team1 is currently on. */
  team1Side: "CT" | "TERRORIST";
  score1: number;
  score2: number;
  /** Score carried from the first half on engines that reset scores at halftime (CSS / 1.6). */
  half: 1 | 2;
  ready: string[];
  knifeWinner: "CT" | "TERRORIST" | null;
  unpauseVotes: ("CT" | "TERRORIST")[];
  startedAt: string;
  endedAt: string | null;
  /** "game" = the server reported the end (game over / win limit), "admin" = ended from the panel. */
  endedBy?: "game" | "admin";
}

export interface PresetRecord {
  id: number;
  name: string;
  description: string;
  game: GameId;
  body: string;
  updatedAt: string;
}

export interface SavedMessage {
  id: number;
  text: string;
  /** Repeat every N minutes. null = manual only. */
  intervalMin: number | null;
  serverIds: number[];
  enabled: boolean;
  lastSentAt: string | null;
}

export interface Schedule {
  id: number;
  name: string;
  kind: "daily" | "interval";
  /** "HH:MM" in the panel's local time, for daily schedules. */
  time: string | null;
  intervalMin: number | null;
  serverIds: number[];
  commands: string;
  enabled: boolean;
  lastRunAt: string | null;
}

export interface BanEntry {
  kind: "id" | "ip";
  value: string;
  /** Minutes remaining, null = permanent. */
  minutes: number | null;
}

export interface SteamProfile {
  steamId64: string;
  name: string;
  avatar: string;
  profileUrl: string;
  vacBanned: boolean;
  vacBans: number;
  gameBans: number;
  daysSinceLastBan: number;
}

export interface Integrations {
  logReceiver: { udp: string; http: string; publicAddress: string };
  steam: boolean;
  geoip: boolean;
}

// ---------------------------------------------------------------- phase 3

export interface TournamentSettings {
  presetId: string;
  /** CS2 knife round on BO1 maps and on the decider map. */
  knife: boolean;
  /** Servers the tournament may use. */
  serverIds: number[];
  password: string;
  /** Record GOTV / SourceTV demos (CS2 and CSS). */
  record: boolean;
  /** Launch the next map of a series on the same server when a map ends. */
  autoAdvance: boolean;
  /** Players per team who must type !ready. */
  playersPerTeam: number;
}

export interface TournamentRecord {
  id: number;
  name: string;
  game: GameId;
  status: "draft" | "running" | "finished";
  format: TournamentFormat;
  teams: TournamentTeam[];
  options: TournamentOptions;
  settings: TournamentSettings;
  /** Bracket, once started. */
  data: Tournament | null;
  lanEventId: number | null;
  createdAt: string;
  updatedAt: string;
}

/** The RCON workflow the panel will run to start one game of a tournament series. */
export interface LaunchPlan {
  serverId: number;
  map: string;
  mapIndex: number;
  /** Ordered steps with the exact commands, for preview. */
  steps: { label: string; commands: string[] }[];
  warnings: string[];
}

export interface LanEvent {
  id: number;
  name: string;
  venue: string;
  startsAt: string | null;
  endsAt: string | null;
  notes: string;
  serverIds: number[];
  createdAt: string;
}

export interface LanPlayer {
  id: number;
  eventId: number;
  name: string;
  steamId: string | null;
  team: string;
  seat: string;
  checkedInAt: string | null;
}

export interface AgentRecord {
  id: string;
  name: string;
  url: string;
  createdAt: string;
}

export type WebhookEvent =
  | "match-start"
  | "match-end"
  | "series-end"
  | "tournament-end"
  | "ban"
  | "server-down"
  | "server-up"
  | "lan.schedule"
  | "lan.matchcall";

export interface Webhook {
  id: number;
  name: string;
  kind: "discord" | "json";
  /** Only the host is returned; the full URL holds a secret token. */
  urlHost: string;
  events: WebhookEvent[];
  enabled: boolean;
}

// ---------------------------------------------------------------- rank / statistics

export interface PlayerStats {
  steamId: string;
  /** 0 = all servers. */
  serverId: number;
  name: string;
  kills: number;
  deaths: number;
  headshots: number;
  assists: number;
  rounds: number;
  roundsWon: number;
  plants: number;
  defuses: number;
  /** Skill points (starts at 1000, ELO-like: beating stronger players earns more). */
  skill: number;
  playtimeSec: number;
  firstSeen: string;
  lastSeen: string;
  rank: number;
}

export interface WeaponStats {
  weapon: string;
  kills: number;
  headshots: number;
}

export interface RankSummary {
  players: number;
  kills: number;
  headshots: number;
  topWeapons: WeaponStats[];
}

// ---------------------------------------------------------------- server discovery (Scan page)

/** "local": this machine (wide port ranges). "subnet": a /24 of this machine's private networks. "custom": a private CIDR or a list of private IPv4 addresses. */
export type ScanMode = "local" | "subnet" | "custom";

export interface ScanRequest {
  mode: ScanMode;
  /** CIDR (subnet, custom) or a comma-separated list of IPv4 addresses (custom). */
  target?: string;
}

export interface ScanNetwork {
  /** Interface name, e.g. "en0". */
  name: string;
  address: string;
  cidr: string;
}

export interface ScanHit {
  game: GameId;
  host: string;
  /** Game port (what "Add server" needs). */
  port: number;
  /** Port that answered the query (differs from the game port for Unreal Tournament). */
  queryPort: number;
  name: string;
  map: string;
  players: number;
  maxPlayers: number;
  bots: number;
  ping: number;
  version: string;
  /** Id of the panel server with the same game, host and port, if it is already added. */
  existingServerId: number | null;
}

export interface ScanResponse {
  hosts: number;
  probes: number;
  durationMs: number;
  hits: ScanHit[];
}

