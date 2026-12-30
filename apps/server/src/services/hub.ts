import { EventEmitter } from "node:events";
import { GAMES, type CommandResult, type GameProtocol, type Player, type PlayersResult, type ServerConfig, type ServerStatus, type WsEvent } from "@rcon/shared";
import { GoldSrcRconClient } from "../protocols/goldsrc-rcon.js";
import { SourceRconClient } from "../protocols/source-rcon.js";
import { MinecraftRconClient, parseMcList } from "../protocols/minecraft.js";
import { Q3RconClient } from "../protocols/q3.js";
import { queryPlayerList, queryServer } from "../protocols/query.js";
import type { RconClient } from "../protocols/types.js";
import { parseMaps, parseQ3Status, parseStatus } from "../games/status.js";
import { redactSecrets } from "../lib/redact.js";
import type { ServerRepo } from "./repos.js";

const IDLE_CLOSE_MS = 5 * 60_000;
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
      const { info, ping } = await queryServer({ game: server.game, host: server.host, port: server.port });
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
    const port = server.rconPort ?? module.defaultRconPort ?? server.port;
    const key = `${server.game}|${server.host}|${port}|${password}`;
    const existing = this.pool.get(server.id);
    if (existing && existing.key === key) {
      existing.lastUsed = Date.now();
      return existing.client;
    }
    existing?.client.close();
    const opts = { host: server.host, port, password };
    const client = newRconClient(module.protocol, opts);
    this.pool.set(server.id, { client, key, lastUsed: Date.now() });
    return client;
  }

  /** Drops the pooled connection (e.g. after the server config changed or was deleted). */
  forget(serverId: number): void {
    this.pool.get(serverId)?.client.close();
    this.pool.delete(serverId);
    this.statuses.delete(serverId);
    this.authFailed.delete(serverId);
  }

  /** True when the last RCON attempt was rejected for a bad password. */
  hasAuthFailure(serverId: number): boolean {
    return this.authFailed.has(serverId);
  }

  private closeIdle(): void {
    const now = Date.now();
    for (const [id, p] of this.pool) {
      if (now - p.lastUsed > IDLE_CLOSE_MS) {
        p.client.close();
        this.pool.delete(id);
      }
    }
  }

  async exec(server: ServerConfig, command: string): Promise<CommandResult> {
    const started = performance.now();
    this.stats.commands++;
    try {
      const client = this.clientFor(server);
      const output = await client.exec(command);
      this.authFailed.delete(server.id);
      return { serverId: server.id, ok: true, command: redactSecrets(command), output: redactSecrets(output), durationMs: Math.round(performance.now() - started) };
    } catch (e) {
      const err = e as Error;
      this.stats.commandErrors++;
      if (/authentication failed|banned from RCON/i.test(err.message)) this.authFailed.add(server.id);
      // A broken link is rebuilt on the next call.
      this.pool.get(server.id)?.client.close();
      this.pool.delete(server.id);
      return {
        serverId: server.id,
        ok: false,
        command: redactSecrets(command),
        output: "",
        error: err.message,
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
    return this.execMany(server, batchCommands(lines));
  }

  async players(server: ServerConfig): Promise<PlayersResult> {
    const module = GAMES[server.game];
    const target = { game: server.game, host: server.host, port: server.port };
    const queryPromise = module.caps.liveQuery ? queryPlayerList(target).catch(() => null) : Promise.resolve(null);
    let rconError: string | undefined;
    let fromRcon: Player[] | null = null;
    if (module.caps.rcon && server.hasPassword && this.authFailed.has(server.id)) {
      // Opening a page must not repeat a rejected password until the game server bans the panel.
      rconError = "The server rejected the RCON password. Update it, or run a console command once it is fixed";
    } else if (module.caps.rcon && server.hasPassword) {
      const res = await this.exec(server, module.protocol === "minecraft-tcp" ? "list" : "status");
      if (res.ok) fromRcon = parseRconPlayers(module.protocol, res.output);
      else rconError = res.error;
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
    // Only Source and GoldSrc servers can list their maps over RCON ("maps *"); the others use the module's stock list.
    if (module.protocol !== "source-tcp" && module.protocol !== "goldsrc-udp") return module.maps;
    const res = await this.exec(server, "maps *");
    if (!res.ok) throw Object.assign(new Error(res.error ?? "RCON failed"), { statusCode: 502 });
    return parseMaps(res.output);
  }
}

function newRconClient(protocol: GameProtocol, opts: { host: string; port: number; password: string }): RconClient {
  switch (protocol) {
    case "goldsrc-udp":
      return new GoldSrcRconClient(opts);
    case "source-tcp":
      return new SourceRconClient(opts);
    case "q3-udp":
      return new Q3RconClient(opts);
    case "minecraft-tcp":
      return new MinecraftRconClient(opts);
    case "gamespy-query":
    case "none":
      throw Object.assign(new Error("This game has no RCON the panel can use"), { statusCode: 400 });
  }
}

/** Turns the output of the game's player listing command into players. */
function parseRconPlayers(protocol: GameProtocol, output: string): Player[] {
  if (protocol === "minecraft-tcp") {
    return parseMcList(output).names.map((name) => ({
      userId: null, name, steamId: null, ip: null, ping: null, time: null, score: null, bot: false, state: null,
    }));
  }
  if (protocol === "q3-udp") return parseQ3Status(output).players;
  return parseStatus(output).players;
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
