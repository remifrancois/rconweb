/**
 * Hell Let Loose RCON, version 2 (the only one current servers speak): JSON over TCP.
 *
 *   header   magic DE450508, request id, body length: three little-endian uint32
 *   request  {"authToken","version":2,"name","contentBody"}    contentBody is text, often JSON inside a string
 *   reply    {"statusCode","statusMessage","version","name","contentBody"} with the same request id
 *
 * 1. ServerConnect, in clear, returns a key in base64. Every later body, both ways, is XORed with it.
 * 2. Login with the password returns a token that goes with every later request.
 *
 * The key travels in clear just before the password, so this hides nothing from someone on the network.
 * The text protocol of older servers starts with 4 bytes from the server, before the client says anything;
 * those bytes are not the magic, so such a server is recognised and refused before a password is sent.
 *
 * There is no push: the log is polled with GetAdminLog, which returns the last N seconds each time.
 */
import net from "node:net";
import type { BanEntry, Player } from "@rcon/shared";
import { blankInfo, blankPlayer, CommandError, MAX_OUTPUT, type ProtocolDriver, type RconClient, type StreamEvent } from "../types.js";
import { num, parseLine, readJson, readMaps, rows, str, type HllBody, type HllRequest } from "./hll-console.js";

const MAGIC = 0xde450508;
const HEADER_BYTES = 12;
const MAX_PENDING = 64;

export interface HllClientOptions {
  host: string;
  port: number;
  password: string;
  timeoutMs?: number;
  /** Time between two reads of the admin log. */
  pollMs?: number;
}

interface Reply {
  status: number;
  message: string;
  content: string;
}

/** The server understood the request and refused it: the connection is still good. */
export class HllCommandError extends CommandError {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

interface Pending {
  resolve(r: Reply): void;
  reject(e: Error): void;
  timer: NodeJS.Timeout;
}

/** XORs with the repeated key. Its own inverse. */
export function xor(data: Buffer, key: Buffer | null): Buffer {
  if (!key?.length) return data;
  const out = Buffer.allocUnsafe(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i]! ^ key[i % key.length]!;
  return out;
}

export function encodeFrame(id: number, json: unknown, key: Buffer | null): Buffer {
  const body = xor(Buffer.from(JSON.stringify(json), "utf8"), key);
  const header = Buffer.alloc(HEADER_BYTES);
  header.writeUInt32LE(MAGIC, 0);
  header.writeUInt32LE(id, 4);
  header.writeUInt32LE(body.length, 8);
  return Buffer.concat([header, body]);
}

/** Reassembles frames. Joins the chunks once per frame, and refuses a length before anything is kept for it. */
export class HllFrameDecoder {
  private chunks: Buffer[] = [];
  private size = 0;
  private need = 4;

  push(chunk: Buffer): { id: number; body: Buffer }[] {
    this.chunks.push(chunk);
    this.size += chunk.length;
    const frames: { id: number; body: Buffer }[] = [];
    while (this.size >= this.need) {
      const buf = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks);
      this.chunks = [buf];
      if (buf.readUInt32LE(0) !== MAGIC) throw new Error("This port does not speak the current Hell Let Loose RCON (wrong port, or a server from before RCON v2)");
      if (buf.length < HEADER_BYTES) {
        this.need = HEADER_BYTES;
        break;
      }
      const length = buf.readUInt32LE(8);
      if (length > MAX_OUTPUT) throw new Error("The server sent too much output");
      if (buf.length < HEADER_BYTES + length) {
        this.need = HEADER_BYTES + length;
        break;
      }
      frames.push({ id: buf.readUInt32LE(4), body: buf.subarray(HEADER_BYTES, HEADER_BYTES + length) });
      const rest = buf.subarray(HEADER_BYTES + length);
      this.chunks = rest.length ? [rest] : [];
      this.size = rest.length;
      this.need = 4;
    }
    return frames;
  }
}

function readReply(body: Buffer): Reply {
  const o = readJson(body.toString("utf8"));
  const content = o.contentbody;
  return { status: num(o.statuscode), message: str(o.statusmessage, 200), content: typeof content === "string" ? content : content == null ? "" : JSON.stringify(content) };
}

export class HllRconClient implements RconClient {
  private socket: net.Socket | null = null;
  private key: Buffer | null = null;
  private token = "";
  private ready = false;
  private nextId = 1;
  private connecting: Promise<void> | null = null;
  private pending = new Map<number, Pending>();
  private readonly timeoutMs: number;
  private readonly pollMs: number;
  private follower: LogFollower | null = null;
  private pollTimer: NodeJS.Timeout | null = null;

  constructor(private readonly opts: HllClientOptions) {
    if (/[\u0000-\u001f\u007f]/.test(opts.password)) throw new Error("RCON password may not contain control characters");
    this.timeoutMs = opts.timeoutMs ?? 8000;
    this.pollMs = opts.pollMs ?? 4000;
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

  private async open(): Promise<void> {
    const socket = net.createConnection({ host: this.opts.host, port: this.opts.port });
    this.socket = socket;
    this.key = null;
    this.token = "";
    this.ready = false;
    socket.setNoDelay(true);
    const decoder = new HllFrameDecoder();
    let failure: Error | null = null;
    const drop = (e: Error) => {
      failure ??= e;
      // A late event of an old socket must not touch the connection that replaced it.
      if (this.socket === socket) this.teardown(e);
      else socket.destroy();
    };
    socket.on("data", (chunk) => {
      try {
        for (const f of decoder.push(chunk)) this.onReply(f.id, readReply(xor(f.body, this.key)));
      } catch (e) {
        drop(e as Error);
      }
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        drop(new Error("RCON connection timed out"));
      }, this.timeoutMs);
      socket.on("error", (e) => drop(e));
      socket.on("close", () => {
        clearTimeout(timer);
        drop(new Error("RCON connection closed"));
        reject(failure!);
      });
      socket.once("connect", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    try {
      const hello = await this.request("ServerConnect", "");
      const key = hello.status === 200 ? Buffer.from(hello.content.trim(), "base64") : null;
      if (!key?.length) throw new Error("The server refused the RCON connection");
      this.key = key;
      const login = await this.request("Login", this.opts.password);
      // 401 is a wrong password. Any other refusal is treated the same, so that nothing sends it again on its own.
      if (login.status !== 200 || !login.content) {
        if (login.status >= 500) throw new Error(`RCON login failed (${login.status})`);
        throw new Error("RCON authentication failed: bad password");
      }
      this.token = login.content;
      this.ready = true;
    } catch (e) {
      drop(e as Error);
      throw e;
    }
    if (this.follower) this.schedulePoll(0);
  }

  private onReply(id: number, reply: Reply): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    // The key is set by the caller of ServerConnect, one microtask later: always before the next frame can arrive,
    // because the server only answers again once it has the Login that this reply triggers.
    p.resolve(reply);
  }

  private request(name: string, content: HllBody): Promise<Reply> {
    return new Promise<Reply>((resolve, reject) => {
      const socket = this.socket;
      if (!socket || socket.destroyed) return reject(new Error("RCON not connected"));
      if (this.pending.size >= MAX_PENDING) return reject(new Error("Too many commands are waiting for this server"));
      const id = this.nextId;
      this.nextId = (this.nextId % 0x7fffffff) + 1;
      const timer = setTimeout(() => this.teardown(new Error("RCON timed out")), this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const contentBody = typeof content === "string" ? content : JSON.stringify(content);
      socket.write(encodeFrame(id, { authToken: this.token, version: 2, name, contentBody }, this.key));
    });
  }

  private async call(r: HllRequest): Promise<string> {
    const reply = await this.request(r.name, r.body);
    if (reply.status === 200) return reply.content;
    if (reply.status === 401) {
      const e = new Error("The server ended the RCON session. Try again");
      this.teardown(e);
      throw e;
    }
    throw new HllCommandError(reply.status, `${r.name} failed: ${reply.message || "refused by the server"} (${reply.status})`);
  }

  async exec(command: string): Promise<string> {
    const plan = parseLine(command);
    if (plan.text !== undefined) return plan.text;
    await this.connect();
    const answers: string[] = [];
    let refused: Error | null = null;
    for (const r of plan.requests) {
      try {
        answers.push(await this.call(r));
      } catch (e) {
        if (plan.success === "all" || !(e instanceof HllCommandError)) throw e;
        refused = e;
      }
    }
    if (!answers.length) throw refused ?? new Error("No answer");
    return plan.print ? plan.print(answers) : answers.map(pretty).join("\n");
  }

  private teardown(err: Error): void {
    const s = this.socket;
    this.socket = null;
    this.ready = false;
    this.key = null;
    this.token = "";
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
    if (s && !s.destroyed) s.destroy();
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const p of waiting) {
      clearTimeout(p.timer);
      p.reject(err);
    }
  }

  close(): void {
    this.follower = null;
    this.teardown(new Error("RCON connection closed by client"));
  }

  // ---------------------------------------------------------------- log

  async stream(on: (e: StreamEvent) => void): Promise<void> {
    await this.connect();
    if (this.follower) {
      this.follower.on = on;
      return;
    }
    const follower = new LogFollower(on);
    // Lines already in the log are only remembered: they are old, and may have been shown before a reconnection.
    follower.read(await this.call(follower.request()), true);
    this.follower = follower;
    this.schedulePoll(this.pollMs);
  }

  private schedulePoll(delay: number): void {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => void this.poll(), delay);
    this.pollTimer.unref?.();
  }

  private async poll(): Promise<void> {
    const follower = this.follower;
    if (!follower || !this.connected) return;
    try {
      follower.read(await this.call(follower.request()), false);
    } catch {
      // A lost connection ended the timer already; a single refused read is tried again.
    }
    if (this.follower === follower && this.connected) this.schedulePoll(this.pollMs);
  }
}

/** Prints JSON answers with indentation, and commands without an answer as "OK". */
function pretty(content: string): string {
  if (!content.trim()) return "OK";
  try {
    return JSON.stringify(JSON.parse(content), null, 2);
  } catch {
    return content;
  }
}

/** Extra seconds asked on each read, so a slow answer never leaves a gap. */
const OVERLAP_S = 30;
/** How long a line is remembered. Longer than the longest read. */
const REMEMBER_MS = 20 * 60_000;
const MAX_BACKTRACK_S = 600;
const MAX_ENTRIES = 20_000;

/**
 * Reads the admin log without repeating lines. Each read covers the time since the last one plus an overlap, and
 * every line starts with its age, which changes on each read ("[355 ms (1743938197)] CONNECTED ..."), so lines are
 * compared by their time and text. Two equal lines in the same second are told apart by counting them.
 */
export class LogFollower {
  private seen = new Map<string, { count: number; at: number }>();
  private lastRead: number | null = null;
  private asked = 0;

  constructor(public on: (e: StreamEvent) => void, private readonly now: () => number = Date.now) {}

  request(): HllRequest {
    this.asked = this.now();
    // The first read looks further back than the next ones, so nothing older than it can show up later as new.
    const seconds = this.lastRead === null ? 2 * OVERLAP_S : Math.ceil((this.asked - this.lastRead) / 1000) + OVERLAP_S;
    return { name: "GetAdminLog", body: { LogBackTrackTime: Math.min(Math.max(seconds, OVERLAP_S), MAX_BACKTRACK_S), Filters: "" } };
  }

  read(answer: string, silent: boolean): void {
    const at = this.now();
    const counts = new Map<string, number>();
    const fresh: string[] = [];
    for (const entry of rows(readJson(answer).entries, MAX_ENTRIES)) {
      if (typeof entry.message !== "string") continue;
      const m = /^\[[^\]\n]{0,64}\((\d{1,12})\)\] ?([^]*)$/.exec(entry.message);
      const text = str(m ? m[2] : entry.message, 1000);
      if (!text) continue;
      const key = `${m ? m[1] : str(entry.timestamp, 64)} ${text}`;
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      if (count > (this.seen.get(key)?.count ?? 0)) fresh.push(text);
    }
    for (const [key, count] of counts) this.seen.set(key, { count: Math.max(count, this.seen.get(key)?.count ?? 0), at });
    for (const [key, s] of this.seen) if (at - s.at > REMEMBER_MS) this.seen.delete(key);
    this.lastRead = this.asked;
    if (!silent) for (const text of fresh) this.on(parseLogLine(text));
  }
}

const CHAT_AUTHOR = /\((?:Allies|Axis|None)\/([0-9A-Za-z]{1,64})\)\]: /g;

/**
 * `CHAT[Team][Name(Allies/<player id>)]: message`. The name and the message are the player's own text: when the
 * part between them appears twice, who spoke can't be known, and the line stays a log line.
 */
export function parseLogLine(text: string): StreamEvent {
  const start = /^CHAT\[(?:Team|Unit)\]\[/.exec(text);
  if (start) {
    const found = [...text.matchAll(CHAT_AUTHOR)];
    const [a] = found;
    // The game has no chat that both teams see.
    if (a && found.length === 1) return { kind: "chat", name: text.slice(start[0].length, a.index).trim(), message: text.slice(a.index + a[0].length), steamId: a[1]!, teamOnly: true };
  }
  return { kind: "log", text };
}

// ------------------------------------------------------------------ driver

const AXIS = new Set([0, 4]);
const UNASSIGNED = 7;

export function parsePlayers(answer: string): Player[] {
  return rows(readJson(answer).players, 500).flatMap((p) => {
    const name = str(p.name, 64);
    const id = str(p.id, 64);
    if (!name && !id) return [];
    const score = readScore(p.scoredata);
    const team = typeof p.team !== "number" || p.team === UNASSIGNED ? null : AXIS.has(p.team) ? "Axis" : "Allies";
    return [{ ...blankPlayer(name || id), steamId: /^[A-Za-z0-9_.-]+$/.test(id) ? id : null, score, state: [team, str(p.platoon, 32)].filter(Boolean).join(" ") || null }];
  });
}

/** Sum of the four scores the game shows. */
const readScore = (v: unknown): number | null => {
  const [s] = rows([v]);
  return s ? num(s.combat) + num(s.offense) + num(s.defense) + num(s.support) : null;
};

/** Minutes left of a temporary ban. Without a readable date, its full length. */
function minutesLeft(start: unknown, hours: number, now: number): number {
  const began = Date.parse(str(start, 64));
  const left = Number.isNaN(began) ? hours * 60 : Math.ceil((began + hours * 3_600_000 - now) / 60_000);
  return Math.max(0, left);
}

export function parseBans(temporary: string, permanent: string, now = Date.now()): BanEntry[] {
  const read = (answer: string, minutes: (b: Record<string, unknown>) => number | null): BanEntry[] =>
    rows(readJson(answer).banlist, 50_000).flatMap((b) => {
      const value = str(b.userid, 64);
      return value ? [{ kind: "id" as const, value, minutes: minutes(b) }] : [];
    });
  return [...read(temporary, (b) => minutesLeft(b.timeofbanning, num(b.durationhours), now)), ...read(permanent, () => null)];
}

export const hllDriver: ProtocolDriver = {
  batch: false,
  client: (t) => new HllRconClient({ host: t.host, port: t.port, password: t.password }),
  async status(exec, gameName) {
    // First, because it may have to connect: the ping is measured on the second request.
    const config = readJson(await exec("GetServerInformation Name=serverconfig"));
    const started = performance.now();
    const s = readJson(await exec("GetServerInformation Name=session"));
    const ping = Math.round(performance.now() - started);
    const mode = str(s.gamemode, 64);
    return {
      ping,
      info: blankInfo({
        name: str(s.servername),
        map: str(s.mapid, 96).split("/").pop() || str(s.mapname, 96),
        game: mode ? `${gameName} (${mode})` : gameName,
        players: num(s.playercount),
        maxPlayers: num(s.maxplayercount),
        visibility: config.passwordprotected === true ? "private" : "public",
        version: str(config.buildrevision, 64),
      }),
    };
  },
  players: async (exec) => parsePlayers(await exec("GetServerInformation Name=players")),
  maps: async (exec) => readMaps(await exec("GetClientReferenceData Command=AddMapToRotation")),
  bans: async (exec) => parseBans(await exec("GetTemporaryBans"), await exec("GetPermanentBans")),
  unban(kind, value) {
    if (kind !== "id" || !/^[A-Za-z0-9_.-]{1,64}$/.test(value)) throw Object.assign(new Error("Invalid player id"), { statusCode: 400 });
    return [`unban ${value}`];
  },
};
