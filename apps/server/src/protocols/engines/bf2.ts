/**
 * Battlefield 2 remote console (TCP, default port 4711) and GameSpy 3 status query (UDP, default port 29900).
 *
 * The console is the Python script the server ships with (admin/default.py) or ModManager, which speaks the same:
 *   <- "### Battlefield 2 default RCON/admin ready.\n### Digest seed: ABCDEFGHIJKLMNOP\n\n"
 *   -> "login <md5 of seed + password, in hex>\n"
 *   <- "Authentication successful, rcon ready.\n"       or "Authentication failed.\n"
 *   -> "\x02exec admin.listPlayers\n"
 *   <- "Id:  0 - Name is remote ip: ...\x04"            (0x04 ends the answer because the command began with 0x02)
 *
 * `exec` runs a command of the game's console. ModManager adds commands such as "bf2cc pl" (player list) and
 * "bf2cc clientchatbuffer" (chat since the last call); they are used when the server knows them.
 */
import crypto from "node:crypto";
import dgram from "node:dgram";
import net from "node:net";
import { type A2SPlayer, type Player } from "@rcon/shared";
import { CommandError, MAX_OUTPUT, blankInfo, blankPlayer, type ProtocolDriver, type RconClient, type ServerInfoResult, type StreamEvent } from "../types.js";
import {
  cleanLine, decodeText, hasControlChars, isIpv4, isKeyHash, parseRefractorBans, parseRefractorPlayers, parseRotation, permanentBan, refractorUnban, rotationMaps, sameMap, splitSay,
} from "./bf1942-common.js";

const START = 0x02;
const END = 0x04;
/** The server reads 1024 bytes at a time and drops a client whose unfinished line is over 128 bytes. */
const MAX_COMMAND_BYTES = 1000;
const MAX_GREETING_BYTES = 4096;
/** The game's own limit is about 250; servers have crashed on more. */
const MAX_SAY_BYTES = 200;

const unknownCommand = (out: string) => /^\s*(rcon: )?unknown command/i.test(out);

/** Console commands ("admin.listPlayers", "pb_sv_plist") need `exec`; the script's own ("users", "bf2cc check") don't. */
export function withExec(command: string): string {
  const c = command.trim();
  return /^(?:[A-Za-z]\w*\.\w|pb_)/i.test(c) ? `exec ${c}` : c;
}

export interface Bf2Options {
  host: string;
  port: number;
  password: string;
  timeoutMs?: number;
  /** How often the chat is asked for. */
  pollMs?: number;
}

export class Bf2Client implements RconClient {
  private socket: net.Socket | null = null;
  private ready = false;
  private connecting: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private onData: ((chunk: Buffer) => void) | null = null;
  private onClose: ((e: Error) => void) | null = null;
  private listener: ((e: StreamEvent) => void) | null = null;
  private pollTimer: NodeJS.Timeout | undefined;
  private readonly timeoutMs: number;
  private readonly pollMs: number;

  constructor(private readonly opts: Bf2Options) {
    this.timeoutMs = opts.timeoutMs ?? 5000;
    this.pollMs = opts.pollMs ?? 2000;
    if (hasControlChars(opts.password)) throw new Error("The password cannot contain control characters");
  }

  get connected(): boolean {
    return this.ready && this.socket !== null && !this.socket.destroyed;
  }

  connect(): Promise<void> {
    if (this.connected) return Promise.resolve();
    this.connecting ??= this.open().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private open(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const socket = net.createConnection({ host: this.opts.host, port: this.opts.port });
      this.socket = socket;
      this.ready = false;
      socket.setNoDelay(true);
      socket.setKeepAlive(true, 30_000);
      const timer = setTimeout(() => this.teardown(new Error("RCON connection timed out"), socket), this.timeoutMs);
      this.onClose = (e) => {
        clearTimeout(timer);
        reject(e);
      };
      let text = "";
      let asked = false;
      this.onData = (chunk) => {
        text += chunk.toString("latin1");
        if (text.length > MAX_GREETING_BYTES) return this.teardown(new Error("This is not a Battlefield 2 remote console"), socket);
        if (!asked) {
          const seed = /^### Digest seed: (\S{1,256})\r?\n\r?\n/m.exec(text)?.[1];
          if (!seed) return;
          asked = true;
          text = "";
          const digest = crypto.createHash("md5").update(seed, "latin1").update(this.opts.password, "utf8").digest("hex");
          socket.write(`login ${digest}\n`);
          return;
        }
        if (/^Authentication failed/m.test(text)) return this.teardown(new Error("RCON authentication failed: bad password"), socket);
        if (!/^Authentication successful[^\n]*\n/m.test(text)) return;
        clearTimeout(timer);
        this.onClose = null;
        this.onData = null;
        this.ready = true;
        resolve();
      };
      socket.on("error", (e) => this.teardown(e, socket));
      socket.on("close", () => this.teardown(new Error("RCON connection closed"), socket));
      // Bytes nobody asked for are dropped, so they can't pass for the next answer.
      socket.on("data", (chunk) => {
        if (this.socket === socket) this.onData?.(chunk);
      });
    });
  }

  private teardown(err: Error, of: net.Socket | null = this.socket): void {
    if (of !== this.socket) return;
    this.socket = null;
    this.ready = false;
    this.onData = null;
    this.listener = null;
    clearTimeout(this.pollTimer);
    of?.destroy();
    const closed = this.onClose;
    this.onClose = null;
    closed?.(err);
  }

  async exec(command: string): Promise<string> {
    if (hasControlChars(command)) throw new CommandError("Commands cannot contain newlines or control characters");
    if (Buffer.byteLength(command, "utf8") > MAX_COMMAND_BYTES - "exec ".length) throw new CommandError("Command too long");
    return this.enqueue(async () => {
      await this.connect();
      const line = permanentBan(withExec(command));
      const change = /^exec\s+admin\.runLevel\s+"?([A-Za-z0-9_.\-]+)"?\s*$/i.exec(line);
      if (change) return this.changeMap(change[1]!);
      const out: string[] = [];
      for (const c of splitSay(line, MAX_SAY_BYTES)) out.push(await this.send(c));
      return out.filter(Boolean).join("\n");
    });
  }

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /**
   * `admin.runLevel <map>` is not in the stock game (ModManager adds it), so a map change is made the stock way:
   * make its rotation entry the next one, then end the round. A map outside the rotation is refused rather than
   * added: the server would accept a name it doesn't have and leave everyone on the loading screen.
   */
  private async changeMap(map: string): Promise<string> {
    const entry = parseRotation(await this.send("exec mapList.list")).find((e) => sameMap(e.map, map));
    if (!entry) throw new CommandError(`${map} is not in the server's map list. Add it first, for example: exec mapList.append ${map} gpm_cq 64`);
    await this.send(`exec admin.nextLevel ${entry.index}`);
    const next = /^\D{0,40}(\d{1,6})\b/.exec(await this.send("exec admin.nextLevel"))?.[1];
    if (Number(next ?? -1) !== entry.index) throw new CommandError(`The server did not accept ${map} as the next map`);
    return (await this.send("exec admin.runNextLevel")).trim();
  }

  private send(command: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const socket = this.socket;
      if (!socket || !this.ready) return reject(new Error("RCON not connected"));
      const chunks: Buffer[] = [];
      let size = 0;
      // A late answer would be taken for the next one, so the connection goes too.
      const timer = setTimeout(() => this.teardown(new Error("RCON timed out"), socket), this.timeoutMs);
      this.onClose = (e) => {
        clearTimeout(timer);
        reject(e);
      };
      this.onData = (chunk) => {
        const end = chunk.indexOf(END);
        const part = end < 0 ? chunk : chunk.subarray(0, end);
        size += part.length;
        if (size > MAX_OUTPUT) return this.teardown(new Error("The server sent too much output"), socket);
        chunks.push(part);
        if (end < 0) return;
        clearTimeout(timer);
        this.onData = null;
        this.onClose = null;
        resolve(decodeText(Buffer.concat(chunks)));
      };
      socket.write(Buffer.concat([Buffer.from([START]), Buffer.from(`${command}\n`, "utf8")]));
    });
  }

  async stream(on: (e: StreamEvent) => void): Promise<void> {
    await this.enqueue(async () => {
      await this.connect();
      if (!this.listener) {
        // "6.1\t<r|s>\t6.1" from ModManager, "unknown command" from the stock script.
        if (!/^\S+\t[a-z]\t\S/i.test(await this.send("bf2cc check"))) {
          throw new Error("Live chat needs ModManager on the server: the stock Battlefield 2 console does not give the chat");
        }
        this.schedulePoll();
      }
      this.listener = on;
    });
  }

  private schedulePoll(): void {
    clearTimeout(this.pollTimer);
    const socket = this.socket;
    this.pollTimer = setTimeout(() => {
      void this.enqueue(async () => {
        // Never reconnects: the stream ends with its connection.
        if (this.socket !== socket || !this.connected) return;
        for (const e of parseChatBuffer(await this.send("bf2cc clientchatbuffer"))) {
          try {
            this.listener?.(e);
          } catch {
            // A listener's problem must not end the connection.
          }
        }
        this.schedulePoll();
      }).catch(() => undefined);
    }, this.pollMs);
    this.pollTimer.unref();
  }

  close(): void {
    this.teardown(new Error("RCON connection closed by client"));
  }
}

// ------------------------------------------------------------------ ModManager

/** Marks the game puts before the text for its own chat window. */
const CHAT_MARKS = /^(?:HUD_TEXT_CHAT_TEAM|HUD_TEXT_CHAT_SQUAD|HUD_CHAT_DEADPREFIX|\*\u00a71DEAD\u00a70\*)/;
const PUBLIC_CHANNELS = new Set(["global", "servermessage", "admin"]);

/** Chat entries end with "\r": player id, name, team, channel, [time], text, separated by tabs. The admin's own has id -1. */
export function parseChatBuffer(output: string): StreamEvent[] {
  const out: StreamEvent[] = [];
  for (const entry of output.split(/[\r\n]+/, 1000)) {
    const f = entry.split("\t");
    if (f.length < 5 || !/^-?\d{1,6}$/.test(f[0]!.trim())) continue;
    let text = f.length > 5 ? f.slice(5).join(" ") : f[4]!.replace(/^\[[^\]]{0,20}\]\s?/, "");
    for (let i = 0; i < 3 && CHAT_MARKS.test(text); i++) text = text.replace(CHAT_MARKS, "");
    const message = cleanLine(text, 512);
    if (message) out.push({ kind: "chat", name: cleanLine(f[1]!, 64), message, teamOnly: !PUBLIC_CHANNELS.has(f[3]!.trim().toLowerCase()) });
  }
  return out;
}

/** `bf2cc pl`: players end with "\r", fields with a tab. Null when this isn't such a list. */
export function parseBf2ccPlayers(output: string): Player[] | null {
  if (unknownCommand(output)) return null;
  const rows = output.split(/[\r\n]+/, 1000).filter((r) => r.trim() !== "");
  const out: Player[] = [];
  for (const row of rows) {
    const f = row.split("\t");
    // A tab in a name would move every field: such a row can't be trusted.
    if (f.length < 43 || f.length > 48 || !/^\d{1,6}$/.test(f[0]!.trim()) || !/^-?\d{1,6}$/.test(f[3]!.trim())) continue;
    const p = blankPlayer(cleanLine(f[1]!, 64));
    p.userId = Number(f[0]);
    p.ping = Number(f[3]);
    p.bot = /^(?:1|true)$/i.test(f[7]!.trim());
    const ip = f[18]!.trim().replace(/:\d+$/, "");
    if (isIpv4(ip)) p.ip = ip;
    if (/^-?\d{1,9}$/.test(f[37]!.trim())) p.score = Number(f[37]);
    if (isKeyHash(f[42]!.trim())) p.steamId = f[42]!.trim();
    out.push(p);
  }
  return out.length || !rows.length ? out : null;
}

// ------------------------------------------------------------------ GameSpy 3 status

const MAX_PACKETS = 16;
const HEADER = "splitnum\0";

/**
 * One datagram: 0x00, the 4 bytes of the request, "splitnum\0", its number (0x80 marks the last), then sections.
 * Section 0 holds "key\0value\0" pairs and ends with an empty key; the others hold lists:
 * "player_\0", the index of the first value, "name\0name\0", and an empty value at the end.
 */
export function parseBf2Status(payloads: Buffer[], gameName: string): { info: ServerInfoResult["info"]; players: A2SPlayer[] } {
  const kv = new Map<string, string>();
  const lists = new Map<string, string[]>();
  for (const [n, buf] of payloads.entries()) {
    let at = 0;
    const text = (): string => {
      const nul = buf.indexOf(0, at);
      const end = nul < 0 ? buf.length : nul;
      const s = decodeText(buf.subarray(at, end));
      at = end + 1;
      return s;
    };
    if (n === 0 && buf[at] === 0) {
      at++;
      while (at < buf.length) {
        const key = text().toLowerCase();
        if (!key) break;
        const value = text();
        if (!kv.has(key)) kv.set(key, value);
      }
    }
    while (at < buf.length) {
      if (buf[at]! <= 2) {
        at++;
        continue;
      }
      const field = text().toLowerCase();
      let index = buf[at] ?? 0;
      at++;
      const list = lists.get(field) ?? [];
      lists.set(field, list);
      while (at < buf.length && buf[at] !== 0) list[index++] = text();
      at++;
    }
  }
  const num = (v: string | undefined) => Number(v) || 0;
  const [scores, pings, ai] = ["score_", "ping_", "aibot_"].map((k) => lists.get(k) ?? []);
  const players: A2SPlayer[] = [];
  let bots = 0;
  for (const [i, name] of (lists.get("player_") ?? []).entries()) {
    if (!name) continue;
    if (ai![i] === "1") bots++;
    players.push({ name: cleanLine(name, 64), score: num(scores![i]), duration: 0, ping: num(pings![i]) });
  }
  const mode = kv.get("gametype");
  const port = num(kv.get("hostport"));
  return {
    info: blankInfo({
      name: cleanLine(kv.get("hostname") ?? "", 256),
      map: kv.get("mapname") ?? "",
      folder: kv.get("gamevariant") ?? kv.get("gamename") ?? "",
      game: mode ? `${gameName} (${mode})` : gameName,
      players: num(kv.get("numplayers") ?? String(players.length)),
      maxPlayers: num(kv.get("maxplayers")),
      bots,
      visibility: kv.get("password") === "1" ? "private" : "public",
      version: kv.get("gamever") ?? "",
      gamePort: port > 0 && port < 65_536 ? port : undefined,
    }),
    players,
  };
}

export async function queryBf2(target: { host: string; port: number; gameName: string; timeoutMs?: number }): Promise<ServerInfoResult> {
  const sock = dgram.createSocket(target.host.includes(":") ? "udp6" : "udp4");
  // The reply repeats these bytes, which tells it from a packet someone else sent.
  const id = crypto.randomBytes(4);
  const head = Buffer.concat([Buffer.from([0]), id, Buffer.from(HEADER, "latin1")]);
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<ServerInfoResult>((resolve, reject) => {
      const packets = new Map<number, Buffer>();
      let total = 0;
      let ping = 0;
      const sentAt = performance.now();
      timer = setTimeout(() => reject(new Error("GameSpy query timed out")), target.timeoutMs ?? 2500);
      sock.on("error", reject);
      sock.on("message", (msg) => {
        if (msg.length <= head.length || !msg.subarray(0, head.length).equals(head)) return;
        const n = msg[head.length]!;
        const index = n & 0x7f;
        if (index >= MAX_PACKETS) return reject(new Error("GameSpy reply too large"));
        ping ||= Math.max(1, Math.round(performance.now() - sentAt));
        packets.set(index, msg.subarray(head.length + 1));
        if (n & 0x80) total = index + 1;
        if (!total || packets.size < total) return;
        const ordered = [...packets].sort(([a], [b]) => a - b).map(([, p]) => p);
        resolve({ ...parseBf2Status(ordered, target.gameName), ping });
      });
      sock.send(Buffer.concat([Buffer.from([0xfe, 0xfd, 0x00]), id, Buffer.from([0xff, 0xff, 0xff, 0x01])]), target.port, target.host, (err) => {
        if (err) reject(err);
      });
    });
  } finally {
    clearTimeout(timer);
    sock.close();
  }
}

export const bf2Driver: ProtocolDriver = {
  batch: false,
  client: (target) => new Bf2Client(target),
  query: ({ host, port, gameName }) => queryBf2({ host, port, gameName }),
  players: async (exec) => parseBf2ccPlayers(await exec("bf2cc pl")) ?? parseRefractorPlayers(await exec("exec admin.listPlayers")),
  // Only the rotation: the stock game can't switch to a map outside it.
  maps: async (exec) => rotationMaps(parseRotation(await exec("exec mapList.list"))),
  bans: async (exec) => [
    ...parseRefractorBans(await exec("exec admin.listBannedAddresses")),
    ...parseRefractorBans(await exec("exec admin.listBannedKeys")),
  ],
  unban: (kind, value) => refractorUnban("exec ", kind, value),
};
