/**
 * Rust WebRCON: JSON text messages over a WebSocket at ws://host:port/<password>.
 *
 *   -> {"Identifier": 5, "Message": "playerlist", "Name": "WebRcon"}
 *   <- {"Identifier": 5, "Message": "...", "Type": "Generic", "Stacktrace": ""}
 *
 * A command answers with one message for each line it logs, then one with its result; an unknown command answers
 * nothing. There is no end mark, but commands run in order, so each one is followed by a harmless one (`rcon.web`,
 * which reads a setting that is always on): its answer ends the reply.
 *
 * Messages with an Identifier of 0 or -1 are the server's own: its log, and chat (Type "Chat", itself JSON).
 *
 * A wrong password gets no answer: the server closes the connection during the handshake. It does the same past 5
 * connections in 5 seconds and, for 5 minutes, to an address that sent 5 wrong passwords.
 *
 * The password is part of the URL. Nothing here puts the URL, or an error that could quote it, in a message.
 */
import type { BanEntry, Player } from "@rcon/shared";
import { queryInfo } from "../a2s.js";
import { blankPlayer, CommandError, MAX_OUTPUT, type ProtocolDriver, type RconClient, type ServerInfoResult, type StreamEvent } from "../types.js";
import { type GameSocket, openWebSocket } from "./rust-socket.js";

const MARKER = "rcon.web";
const MAX_COMMAND_BYTES = 8192;
/** Counted for each message of a reply, so that millions of empty ones reach the limit too. */
const MESSAGE_COST = 64;
const MAX_IDENTIFIER = 0x7ffffff0;

export interface RustClientOptions {
  host: string;
  port: number;
  password: string;
  timeoutMs?: number;
  /** Largest message and largest reply accepted, in characters. */
  maxOutput?: number;
}

interface Waiting {
  id: number;
  parts: string[];
  size: number;
  resolve(output: string): void;
  reject(e: Error): void;
  timer: NodeJS.Timeout;
}

/** The address with its password. Throws without quoting it. */
export function webRconUrl(host: string, port: number, password: string): string {
  if (!password) throw new Error("RCON password is empty");
  if (/[\u0000-\u001f\u007f]/.test(password)) throw new Error("RCON password may not contain control characters");
  // A URL drops these two path parts, even when they are percent-encoded.
  if (password === "." || password === "..") throw new Error("This RCON password can't be used in a web address");
  let secret: string;
  try {
    secret = encodeURIComponent(password);
  } catch {
    throw new Error("RCON password contains an invalid character");
  }
  return `ws://${host.includes(":") && !host.startsWith("[") ? `[${host}]` : host}:${port}/${secret}`;
}

export class RustRconClient implements RconClient {
  private readonly url: string;
  private readonly timeoutMs: number;
  private readonly maxOutput: number;
  private socket: GameSocket | null = null;
  private ready = false;
  private nextId = 1;
  private connecting: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private waiting: Waiting | null = null;
  private on: ((e: StreamEvent) => void) | null = null;
  /** Counts the calls of close(): a command queued, or a connection started, before one must not go on after it. */
  private closes = 0;

  constructor(private readonly opts: RustClientOptions) {
    this.url = webRconUrl(opts.host, opts.port, opts.password);
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.maxOutput = opts.maxOutput ?? MAX_OUTPUT;
  }

  get connected(): boolean {
    return this.ready && this.socket?.open === true;
  }

  connect(): Promise<void> {
    if (this.connected) return Promise.resolve();
    this.connecting ??= this.open().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async open(): Promise<void> {
    this.teardown(new Error("RCON connection closed"));
    this.ready = false;
    let failure: "refused" | "unreachable" | null = null;
    let socket: GameSocket | null = null;
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("RCON connection timed out")), this.timeoutMs);
        const mine = () => socket !== null && this.socket === socket;
        try {
          // A character of a message takes up to 3 bytes.
          socket = openWebSocket(this.url, this.maxOutput * 8, {
            open: () => {
              clearTimeout(timer);
              // Some server versions accept the handshake first and close right after: only an answer proves the password.
              this.send(null).then(() => resolve(), reject);
            },
            message: (text) => {
              if (mine()) this.onMessage(text);
            },
            tooLarge: () => {
              if (mine()) this.teardown(new Error("The server sent too much output"));
            },
            close: (unreachable) => {
              clearTimeout(timer);
              // Not when this side ended it: a timeout, or close().
              if (mine()) {
                if (!this.ready) failure = unreachable ? "unreachable" : "refused";
                this.teardown(new Error("RCON connection closed"));
              }
              reject(new Error("RCON connection closed"));
            },
          });
        } catch {
          clearTimeout(timer);
          return reject(new Error("Invalid RCON address"));
        }
        this.socket = socket;
      });
    } catch (e) {
      if (socket && this.socket === socket) this.teardown(e as Error);
      switch (failure as "refused" | "unreachable" | null) {
        case "refused":
          throw new Error("RCON authentication failed: the server closed the connection. The password is wrong, or this address is blocked for 5 minutes after 5 wrong passwords");
        case "unreachable":
          throw new Error("RCON connection refused: nothing answers at this address and port. Check rcon.port and rcon.web 1");
        default:
          throw e;
      }
    }
    this.ready = true;
  }

  private onMessage(data: string | null): void {
    if (data === null) return this.teardown(new Error("Unexpected data from the server"));
    if (data.length > this.maxOutput * 2) return this.teardown(new Error("The server sent too much output"));
    let m: { Identifier?: unknown; Message?: unknown; Type?: unknown };
    try {
      m = JSON.parse(data) as typeof m;
      if (!m || typeof m !== "object") throw new Error();
    } catch {
      return this.teardown(new Error("Unexpected data from the server"));
    }
    const text = typeof m.Message === "string" ? m.Message : "";
    // Our own `say` comes back as chat while its command runs: chat is never part of a reply.
    if (m.Type === "Chat" || m.Type === 3) return this.emit(parseChat(text));
    const w = this.waiting;
    if (w && m.Identifier === w.id + 1) {
      this.waiting = null;
      clearTimeout(w.timer);
      w.resolve(w.parts.join("\n"));
    } else if (w && m.Identifier === w.id) {
      w.size += text.length + MESSAGE_COST;
      if (w.size > this.maxOutput) return this.teardown(new Error("The server sent too much output"));
      if (text) w.parts.push(text);
    } else if (typeof m.Identifier === "number" && m.Identifier <= 0) this.emit(parseLog(text, m.Type));
  }

  private emit(events: StreamEvent[]): void {
    for (const e of events) this.on?.(e);
  }

  async exec(command: string): Promise<string> {
    checkCommand(command);
    const ban = parsePanelBan(command);
    const { closes } = this;
    const run = async () => {
      if (closes !== this.closes) throw new Error("RCON connection closed by client");
      await this.connect();
      if (!ban) return this.send(command);
      const output = await this.send(banCommand(ban, Date.now()));
      // "Banned User for 30 minutes: ..." or, permanent, "Banned User: ...".
      if (ban.minutes > 0 && /^Banned User:/m.test(output)) throw new CommandError(`This server ignored the ban time: the ban is permanent. "unban ${ban.id}" lifts it`);
      return output;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** Sends a command and the marker that ends its reply; null sends the marker alone. */
  private send(command: string | null): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const { socket } = this;
      if (!socket?.open) return reject(new Error("RCON not connected"));
      if (this.nextId > MAX_IDENTIFIER) this.nextId = 1;
      const id = this.nextId;
      this.nextId += 2;
      const timer = setTimeout(() => this.teardown(new Error("RCON timed out")), this.timeoutMs);
      this.waiting = { id, parts: [], size: 0, resolve, reject, timer };
      const message = (Identifier: number, Message: string) => socket.send(JSON.stringify({ Identifier, Message, Name: "WebRcon" }));
      if (command !== null) message(id, command);
      message(id + 1, MARKER);
    });
  }

  /** The WebSocket sends no request for the log: every connection receives it. */
  async stream(on: (e: StreamEvent) => void): Promise<void> {
    this.on = on;
    await this.connect();
  }

  private teardown(err: Error): void {
    const { socket } = this;
    this.socket = null;
    this.ready = false;
    socket?.close();
    const w = this.waiting;
    this.waiting = null;
    if (w) {
      clearTimeout(w.timer);
      w.reject(err);
    }
  }

  close(): void {
    this.closes++;
    this.on = null;
    this.teardown(new Error("RCON connection closed by client"));
  }
}

function checkCommand(command: string): void {
  if (/[\u0000-\u001f\u007f]/.test(command)) throw new CommandError("Command may not contain newlines or control characters");
  if (Buffer.byteLength(command, "utf8") > MAX_COMMAND_BYTES) throw new CommandError("Command too long");
  // Rust trims more characters than JavaScript does. Plain names only, so the panel's own check of who may run a
  // command sees the name the server will see.
  if (!/^[\x21-\x7e]+$/.test(command.trim().split(" ", 1)[0]!)) throw new CommandError("Unknown command");
}

// ------------------------------------------------------------------ bans

interface PanelBan {
  id: string;
  minutes: number;
  name: string;
  reason: string;
}

/**
 * `panelban <steamid> <minutes> "<name>" "<reason>"`, 0 minutes = permanent. The panel's own command: Rust's `banid`
 * wants no time at all for a permanent ban, and reads a time it doesn't understand as permanent.
 */
export function parsePanelBan(line: string): PanelBan | null {
  if (!/^\s*panelban(\s|$)/i.test(line)) return null;
  const m = /^\s*panelban +(\d{17}) +(\d{1,7}) +"([^"]*)" +"([^"]*)"\s*$/i.exec(line);
  if (!m) throw new CommandError('Usage: panelban <steamid> <minutes, 0 = permanent> "<name>" "<reason>"');
  return { id: m[1]!, minutes: Number(m[2]), name: m[3]!, reason: m[4]! };
}

/** A backslash before the closing quote would keep it open and swallow the next argument, here the ban's end. */
const quoted = (s: string, empty: string) => `"${s.replace(/\\/g, "/").replace(/"/g, "'").trim() || empty}"`;

/** The end of the ban goes as a Unix time, the form the server itself writes in bans.cfg. */
export function banCommand(b: PanelBan, now: number): string {
  const command = `banid ${b.id} ${quoted(b.name, "unnamed")} ${quoted(b.reason, "no reason")}`;
  return b.minutes > 0 ? `${command} ${Math.floor(now / 1000) + b.minutes * 60}` : command;
}

// ------------------------------------------------------------------ reading answers

type Row = Record<string, unknown>;

/**
 * Parses a JSON list. Ban ids are bare 64-bit numbers, which JavaScript would round to another player's id, so whole
 * numbers too large for it are kept as text.
 */
export function parseList(text: string, max: number): Row[] {
  let v: unknown;
  const keepBig = (_key: string, value: unknown, context?: { source?: string }) =>
    typeof value === "number" && !Number.isSafeInteger(value) && /^\d+$/.test(context?.source ?? "") ? context!.source : value;
  try {
    v = JSON.parse(text, keepBig as (key: string, value: unknown) => unknown);
  } catch {
    throw new Error("Unexpected answer from the server");
  }
  if (!Array.isArray(v)) throw new Error("Unexpected answer from the server");
  return v.slice(0, max).filter((r): r is Row => !!r && typeof r === "object" && !Array.isArray(r));
}

const line = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max * 4).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");
const steamId = (v: unknown): string | null => (typeof v === "string" && /^\d{17}$/.test(v) ? v : null);

function clock(seconds: unknown): string | null {
  if (typeof seconds !== "number" || !(seconds >= 0) || seconds > 1e9) return null;
  const s = Math.floor(seconds);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}

export function parsePlayerList(output: string): Player[] {
  return parseList(output, 2000).flatMap((p) => {
    const name = line(p.DisplayName, 64);
    const id = steamId(p.SteamID);
    if (!name && !id) return [];
    return [{
      ...blankPlayer(name || id!),
      steamId: id,
      ip: /^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/.exec(line(p.Address, 64))?.[1] ?? null,
      ping: typeof p.Ping === "number" ? Math.round(p.Ping) : null,
      time: clock(p.ConnectedSeconds),
    }];
  });
}

/** `bans`: [{"steamid":..., "group":"Banned", "username":"", "notes":"", "expiry":-1}]. */
export function parseBans(output: string, now = Date.now()): BanEntry[] {
  return parseList(output, 50_000).flatMap((b) => {
    const value = steamId(b.steamid);
    if (!value) return [];
    const expiry = Number(b.expiry);
    return [{ kind: "id" as const, value, minutes: expiry > 0 ? Math.max(0, Math.ceil(expiry / 60 - now / 60_000)) : null }];
  });
}

/** Channels only some players read: team, cards table, clan. */
const PRIVATE_CHANNELS = new Set([1, 3, 5]);

export function parseChat(text: string): StreamEvent[] {
  try {
    const c = JSON.parse(text) as Row | null;
    const message = line(c?.Message, 500);
    if (!message) return [];
    return [{ kind: "chat", name: line(c!.Username, 64) || "SERVER", message, steamId: steamId(c!.UserId), teamOnly: PRIVATE_CHANNELS.has(c!.Channel as number) }];
  } catch {
    return [];
  }
}

/** Chat is logged as well: `[CHAT] name[steamid] : message`. */
const CHAT_LINE = /^\[(?:[A-Z]{1,8} )?CHAT\] .{1,128}\[(?:\d{1,20}\/)?\d{17}\] : /;
const MAX_LINES = 200;

export function parseLog(text: string, type: unknown): StreamEvent[] {
  // Player reports are JSON spread over several lines.
  if (type === "Report" || type === 4) return [{ kind: "log", text: `Report: ${line(text.replace(/\s+/g, " "), 900)}` }];
  return text.split("\n", MAX_LINES).map((l) => line(l, 1000)).filter((l) => l && !CHAT_LINE.test(l)).map((l) => ({ kind: "log", text: l }));
}

// ------------------------------------------------------------------ driver

/**
 * Status over A2S. Unless server.queryport is set, the server uses the higher of its game and RCON ports, plus one.
 * The port typed in the panel is tried next, for servers with another query port.
 */
async function query(t: { host: string; port: number; rconPort: number; gameName: string }): Promise<ServerInfoResult> {
  const usual = Math.max(t.port, t.rconPort) + 1;
  const ask = (port: number) => queryInfo({ host: t.host, port, goldsrc: false });
  const { info, ping } = usual > 65_535 ? await ask(t.port) : await ask(usual).catch(() => ask(t.port));
  return { info: withTagCounts(info), ping };
}

/** The A2S player counts are single bytes; servers with more than 255 slots give the real ones in the tags. */
export function withTagCounts<T extends { players: number; maxPlayers: number; keywords?: string }>(info: T): T {
  const tag = (name: string) => {
    const m = new RegExp(`(?:^|,)${name}(\\d{1,5})(?:,|$)`).exec(info.keywords ?? "");
    return m ? Number(m[1]) : null;
  };
  return { ...info, players: tag("cp") ?? info.players, maxPlayers: tag("mp") ?? info.maxPlayers };
}

export const rustDriver: ProtocolDriver = {
  batch: false,
  client: (t) => new RustRconClient({ host: t.host, port: t.port, password: t.password }),
  query,
  players: async (exec) => parsePlayerList(await exec("playerlist")),
  bans: async (exec) => parseBans(await exec("bans")),
  unban(kind, value) {
    if (kind !== "id" || !/^\d{17}$/.test(value)) throw Object.assign(new Error("Invalid SteamID"), { statusCode: 400 });
    // `unban` alone only changes the running server: the ban would be back after a restart.
    return [`unban ${value}`, "server.writecfg"];
  },
};
