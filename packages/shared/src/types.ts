export type GameId = "cs16" | "css" | "cs2";

/** Admin plugin installed on the server. Decides which kick/ban/mute commands are used. */
export type AdminPlugin = "none" | "amxmodx" | "sourcemod" | "cssharp";

export type Role = "admin" | "operator" | "viewer";

export interface User {
  id: number;
  username: string;
  role: Role;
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
}

export interface A2SPlayer {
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
  source: "rcon" | "a2s";
  players: Player[];
  rconError?: string;
}

export type PlayerAction = "kick" | "ban" | "banip" | "mute" | "unmute" | "gag" | "ungag";

export interface PlayerActionInput {
  action: PlayerAction;
  userId?: number;
  name?: string;
  ip?: string;
  steamId?: string;
  reason?: string;
  /** Ban/mute duration in minutes. 0 = permanent. */
  minutes?: number;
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
  | { type: "servers-changed" };
