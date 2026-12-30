import { EventEmitter } from "node:events";
import { GAMES, queryPort, type BanEntry, type CommandResult, type Player, type PlayersResult, type ServerConfig, type ServerStatus, type WsEvent } from "@rcon/shared";
import { DRIVERS } from "../protocols/drivers.js";
import { queryPlayerList, queryServer } from "../protocols/query.js";
import { CommandError, type Exec, type ProtocolDriver, type RconClient, type StreamEvent } from "../protocols/types.js";
import { redactSecrets } from "../lib/redact.js";
import type { ServerRepo } from "./repos.js";

const driverOf = (server: ServerConfig): ProtocolDriver | undefined => DRIVERS[GAMES[server.game].protocol];
const rconPortOf = (server: ServerConfig): number => server.rconPort ?? GAMES[server.game].defaultRconPort ?? server.port;

const IDLE_CLOSE_MS = 5 * 60_000;
const REJECTED = "The server rejected the RCON password. Update it, or run a console command once it is fixed";
/** Max bytes of ";"-joined commands sent in one RCON request (GoldSrc packets are limited to ~1 KB). */
const BATCH_BYTES = 900;

/** Joins cfg lines with ";" into as few RCON requests as possible. */
export function batchCommands(lines: string[], maxBytes = BATCH_BYTES): string[] {
  const out: string[] = [];
  let cur = "";
  for (const line of lines) {
    if (!line) continue;
    const next = cur ? `${cur}; ${line}` : line;
    if (Buffer.byteLength(next) > maxBytes && cur) {
      out.push(cur);
      cur = line;
    } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}

interface Pooled {
  client: RconClient;
  key: string;
  lastUsed: number;
}

/**
 * Owns every RCON connection and the A2S status poller, and fans events out to WebSocket clients.
 * The poller only uses A2S (no password), so a wrong RCON password never triggers automatic retries
 * that could get the panel's IP banned by sv_rcon_maxfailures.
 */
export class ServerHub {
  readonly events = new EventEmitter();
  private pool = new Map<number, Pooled>();
  private statuses = new Map<number, ServerStatus>();
  private pollTimer: NodeJS.Timeout | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private polling = false;
  /** Servers whose last RCON attempt failed authentication. Automatic jobs skip them. */
  private authFailed = new Set<number>();
  /** Servers whose admin connection is kept open to follow their log and chat. */
  private streaming = new Map<number, RconClient>();
  /** Receives the lines of the followed servers. */
  onStream: (serverId: number, e: StreamEvent) => void = () => undefined;
  /** Counters for /metrics. */
  readonly stats = { commands: 0, commandErrors: 0 };

  constructor(
    private readonly servers: ServerRepo,
    private readonly pollIntervalSec: number,
  ) {}

  start(): void {
    void this.pollAll();
    this.pollTimer = setInterval(() => void this.pollAll(), this.pollIntervalSec * 1000);
    this.idleTimer = setInterval(() => this.closeIdle(), 60_000);
  }

  stop(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.idleTimer) clearInterval(this.idleTimer);
    for (const p of this.pool.values()) p.client.close();
    this.pool.clear();
  }

  emit(event: WsEvent): void {
    this.events.emit("event", event);
  }

  // ---------------------------------------------------------------- status

  getStatus(id: number): ServerStatus | undefined {
    return this.statuses.get(id);
  }

  allStatuses(): ServerStatus[] {
    return [...this.statuses.values()];
  }

  async refresh(server: ServerConfig): Promise<ServerStatus> {
    let status: ServerStatus;
    try {
      if (!GAMES[server.game].caps.liveQuery) throw new Error("This game has no status query");
      const { info, ping } = await this.queryStatus(server);
      status = { serverId: server.id, online: true, ping, info, updatedAt: new Date().toISOString() };
    } catch (e) {
      status = {
        serverId: server.id,
        online: false,
        ping: null,
        info: null,
        error: (e as Error).message,
        updatedAt: new Date().toISOString(),
      };
    }
    this.statuses.set(server.id, status);
    this.emit({ type: "status", status });
    return status;
  }

  private async queryStatus(server: ServerConfig) {
    const module = GAMES[server.game];
    const driver = driverOf(server);
    if (driver?.query) return driver.query({ host: server.host, port: queryPort(server.game, server.port), rconPort: rconPortOf(server), gameName: module.name });
    if (driver?.status) {
      // No public query: use the admin connection, unless its password was already refused.
      if (!server.hasPassword) throw new Error(`${module.name} needs its admin password to read the status`);
      if (this.authFailed.has(server.id)) throw new Error(REJECTED);
      return driver.status(this.execOrThrow(server), module.name);
    }
    return queryServer({ game: server.game, host: server.host, port: server.port });
  }

  private async pollAll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      await Promise.allSettled(this.servers.list().map((s) => this.refresh(s)));
    } finally {
      this.polling = false;
    }
  }

  // ---------------------------------------------------------------- rcon

  private clientFor(server: ServerConfig): RconClient {
    const module = GAMES[server.game];
    if (!module.caps.rcon) throw Object.assign(new Error(`${module.name} has no RCON the panel can use`), { statusCode: 400 });
    const password = this.servers.password(server.id);
    if (!password) throw Object.assign(new Error("No RCON password set for this server"), { statusCode: 400 });
    const driver = driverOf(server);
    if (!driver) throw Object.assign(new Error("This game has no RCON the panel can use"), { statusCode: 400 });
    const port = rconPortOf(server);
    const user = server.rconUser || module.rconUser || undefined;
    const key = JSON.stringify([server.game, server.host, port, user, password]);
    const existing = this.pool.get(server.id);
    if (existing && existing.key === key) {
      existing.lastUsed = Date.now();
      return existing.client;
    }
    existing?.client.close();
    const client = driver.client({ host: server.host, port, password, user });
    this.pool.set(server.id, { client, key, lastUsed: Date.now() });
    return client;
  }

  /** Drops the pooled connection (e.g. after the server config changed or was deleted). */
  forget(serverId: number): void {
    this.pool.get(serverId)?.client.close();
    this.pool.delete(serverId);
    this.statuses.delete(serverId);
    this.authFailed.delete(serverId);
    this.streaming.delete(serverId);
  }

  /** Protocols that carry the log and chat themselves (no log receiver needed). */
  canStream(server: ServerConfig): boolean {
    try {
      return server.hasPassword && !!this.clientFor(server).stream;
    } catch {
      return false;
    }
  }

  /** Follows a server's log and chat over its admin connection. Throws when the server refuses. */
  async follow(server: ServerConfig): Promise<void> {
    try {
      const client = this.clientFor(server);
      if (!client.stream) throw new Error(`${GAMES[server.game].name} cannot send its log over RCON`);
      await client.connect();
      // Set first: some servers send lines before they confirm.
      this.streaming.set(server.id, client);
      await client.stream((e) => {
        if (this.streaming.get(server.id) === client) this.onStream(server.id, e);
      });
    } catch (e) {
      this.streaming.delete(server.id);
      this.dropClient(server.id, e as Error);
      throw e;
    }
  }

  unfollow(serverId: number): void {
    this.streaming.delete(serverId);
    this.pool.get(serverId)?.client.close();
    this.pool.delete(serverId);
  }

  /** False when the connection was lost and `follow` has to run again. */
  isFollowing(serverId: number): boolean {
    const client = this.pool.get(serverId)?.client;
    return !!client?.connected && this.streaming.get(serverId) === client;
  }

  /** A broken link is rebuilt on the next call. */
  private dropClient(serverId: number, err: Error): void {
    if (/authentication failed|banned from RCON/i.test(err.message)) this.authFailed.add(serverId);
    this.pool.get(serverId)?.client.close();
    this.pool.delete(serverId);
  }

  private execOrThrow(server: ServerConfig): Exec {
    return async (command) => {
      // Unredacted: blanking a player called `rcon_password "x"` would break the list being parsed.
      const r = await this.run(server, command, false);
      if (!r.ok) throw new Error(r.error ?? "RCON failed");
      return r.output;
    };
  }

  /** True when the last RCON attempt was rejected for a bad password. */
  hasAuthFailure(serverId: number): boolean {
    return this.authFailed.has(serverId);
  }

  private closeIdle(): void {
    const now = Date.now();
    for (const [id, p] of this.pool) {
      if (now - p.lastUsed > IDLE_CLOSE_MS && this.streaming.get(id) !== p.client) {
        p.client.close();
        this.pool.delete(id);
      }
    }
  }

  async exec(server: ServerConfig, command: string): Promise<CommandResult> {
    const r = await this.run(server, command, true);
    return { ...r, command: redactSecrets(r.command), output: redactSecrets(r.output) };
  }

  /** The result as the server gave it, secrets included. `count`: false for the panel's own reads, which nobody sent. */
  private async run(server: ServerConfig, command: string, count: boolean): Promise<CommandResult> {
    const started = performance.now();
    if (count) this.stats.commands++;
    try {
      const client = this.clientFor(server);
      const output = await client.exec(command);
      this.authFailed.delete(server.id);
      return { serverId: server.id, ok: true, command, output, durationMs: Math.round(performance.now() - started) };
    } catch (e) {
      const err = e as Error;
      if (count) this.stats.commandErrors++;
      if (!(err instanceof CommandError)) this.dropClient(server.id, err);
      return {
        serverId: server.id,
        ok: false,
        command,
        output: "",
        error: redactSecrets(err.message),
        durationMs: Math.round(performance.now() - started),
      };
    }
  }

  /** Runs several commands in order and stops at the first failure. */
  async execMany(server: ServerConfig, commands: string[]): Promise<CommandResult[]> {
    const results: CommandResult[] = [];
    for (const c of commands) {
      const r = await this.exec(server, c);
      results.push(r);
      if (!r.ok) break;
    }
    return results;
  }

  /** Runs cfg lines, batched with ";" to keep long presets fast (GoldSrc waits for silence after each request). */
  execScript(server: ServerConfig, lines: string[]): Promise<CommandResult[]> {
    return this.execMany(server, driverOf(server)?.batch === false ? lines.filter(Boolean) : batchCommands(lines));
  }

  private async queriedPlayers(server: ServerConfig) {
    const driver = driverOf(server);
    if (driver?.query) return (await this.queryStatus(server)).players ?? [];
    // Read over the admin connection: `players` below already does that.
    if (driver?.status) return null;
    return queryPlayerList({ game: server.game, host: server.host, port: server.port });
  }

  async players(server: ServerConfig): Promise<PlayersResult> {
    const module = GAMES[server.game];
    const queryPromise = module.caps.liveQuery ? this.queriedPlayers(server).catch(() => null) : Promise.resolve(null);
    let rconError: string | undefined;
    let fromRcon: Player[] | null = null;
    if (module.caps.rcon && server.hasPassword && this.authFailed.has(server.id)) {
      // Opening a page must not repeat a rejected password until the game server bans the panel.
      rconError = REJECTED;
    } else if (module.caps.rcon && server.hasPassword) {
      try {
        fromRcon = (await driverOf(server)?.players?.(this.execOrThrow(server))) ?? null;
      } catch (e) {
        rconError = (e as Error).message;
      }
    }
    const queried = await queryPromise;
    if (fromRcon) {
      // The query carries the score; RCON status carries ids, IPs and SteamIDs. Merge by name.
      const scores = new Map((queried ?? []).map((p) => [p.name, p.score]));
      for (const p of fromRcon) p.score ??= scores.get(p.name) ?? null;
      return { source: "rcon", players: fromRcon };
    }
    const players: Player[] = (queried ?? [])
      .filter((p) => p.name !== "")
      .map((p) => ({
        userId: null,
        name: p.name,
        steamId: null,
        ip: null,
        ping: p.ping ?? null,
        time: p.duration > 0 ? formatDuration(p.duration) : null,
        score: module.protocol === "minecraft-tcp" ? null : p.score,
        bot: false,
        state: null,
      }));
    return { source: module.query === "a2s" || module.query === "a2s-goldsrc" ? "a2s" : "query", players, rconError };
  }

  async maps(server: ServerConfig): Promise<string[]> {
    const module = GAMES[server.game];
    // Some servers can list their maps; the others use the module's stock list.
    const list = driverOf(server)?.maps;
    if (!list) return module.maps;
    return this.asked(list(this.execOrThrow(server)));
  }

  /** Ban list of a protocol that has its own, or null for the Source/GoldSrc one (routes/bans.ts). */
  async bans(server: ServerConfig): Promise<BanEntry[] | null> {
    const list = driverOf(server)?.bans;
    return list ? this.asked(list(this.execOrThrow(server))) : null;
  }

  unbanCommands(server: ServerConfig, kind: BanEntry["kind"], value: string): string[] | null {
    return driverOf(server)?.unban?.(kind, value) ?? null;
  }

  private async asked<T>(answer: Promise<T>): Promise<T> {
    try {
      return await answer;
    } catch (e) {
      throw Object.assign(e as Error, { statusCode: 502, expose: true });
    }
  }
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
