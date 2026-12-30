import type { A2SInfo, A2SPlayer, BanEntry, Player } from "@rcon/shared";

/** What a server pushes over its admin connection (or what the client polls), for the live tab. */
export type StreamEvent =
  | { kind: "log"; text: string }
  | { kind: "chat"; name: string; message: string; steamId?: string | null; teamOnly?: boolean };

/** The server answered that a command failed. The connection itself is fine and stays open. */
export class CommandError extends Error {}

/**
 * One admin connection. A wrong password must reject with a message containing "authentication failed":
 * the hub then stops automatic retries, so the game server doesn't ban the panel.
 */
export interface RconClient {
  readonly connected: boolean;
  connect(): Promise<void>;
  exec(command: string): Promise<string>;
  close(): void;
  /** Starts passing the server's log and chat lines to `on`, until the connection closes. Safe to call again. */
  stream?(on: (e: StreamEvent) => void): Promise<void>;
}

export interface RconTarget {
  host: string;
  port: number;
  password: string;
  /** Only for protocols with a user name (GameModule.rconUser). */
  user?: string;
}

/** Runs one command and returns its output; throws when it fails. */
export type Exec = (command: string) => Promise<string>;

export interface ServerInfoResult {
  info: A2SInfo;
  ping: number;
  players?: A2SPlayer[];
}

/** Everything the panel needs to know about one remote administration protocol. */
export interface ProtocolDriver {
  client(target: RconTarget): RconClient;
  /** Joins several commands into one request with ";". False: one request per command. */
  batch: boolean;
  /** Public status, without the password. `port` is the game's query port, `rconPort` the admin port. */
  query?(target: { host: string; port: number; rconPort: number; gameName: string }): Promise<ServerInfoResult>;
  /** Status read over the admin connection, for games with no public query. Polled, so keep it light. */
  status?(exec: Exec, gameName: string): Promise<ServerInfoResult>;
  /** Players with their ids, over the admin connection. */
  players?(exec: Exec): Promise<Player[]>;
  /** Maps installed on the server, over the admin connection. */
  maps?(exec: Exec): Promise<string[]>;
  bans?(exec: Exec): Promise<BanEntry[]>;
  /** Commands that remove a ban. Must validate `value`: it comes from the browser. */
  unban?(kind: BanEntry["kind"], value: string): string[];
}

/** A player with every optional field empty. */
export const blankPlayer = (name: string): Player => ({ userId: null, name, steamId: null, ip: null, ping: null, time: null, score: null, bot: false, state: null });

/** Status with every field a protocol may not know set to a neutral value. */
export const blankInfo = (over: Partial<A2SInfo>): A2SInfo => ({
  name: "", map: "", folder: "", game: "", players: 0, maxPlayers: 0, bots: 0, serverType: "d", environment: "", visibility: "public", vac: false, version: "", ...over,
});

/** Longest command output kept, in characters. A server that keeps sending is cut off here. */
export const MAX_OUTPUT = 4 * 1024 * 1024;
