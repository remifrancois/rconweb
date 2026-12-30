/**
 * PunkBuster UCON (UDP): PunkBuster's own remote console, on the port of the game server it runs in.
 * Even Balance never published the format. It was read from two independent open source clients (OpenPBUCON, and
 * reHLSW, which was tested on a PunkBuster 1.458 server) and written again here; the packets that project recorded
 * from the real server come out identical.
 *
 *   -> FF FF FF FF "PB_U" | client id (4) | challenge (4) | proof (16) | "ip:port;" | "user;" | text
 *   <- client id (4) | challenge (4) | text
 *
 * - Text is hidden with a key made from the password (punkbuster-crypt.ts) and ends with NUL. Without text we send one
 *   plain 00 byte: that asks for the challenge first, and keeps the session open later.
 * - Challenge and proof are zero until the server has sent its challenge.
 * - The server sends its answers to the "ip:port" written in the packet, not to where the packet came from.
 * - A wrong password shows at once: the server's first answer doesn't decode. An unknown user gets no answer.
 * - Every line is a datagram of its own. PunkBuster repeats the command first, then prints the reply, mixed with
 *   whatever it logs meanwhile. Nothing marks the end, except in lists.
 */
import crypto from "node:crypto";
import dgram from "node:dgram";
import { CommandError, blankInfo, MAX_OUTPUT, type ProtocolDriver, type RconClient, type StreamEvent } from "../types.js";
import { pbDigest, pbKeyStream, pbXor } from "./punkbuster-crypt.js";
import { hidePbSecrets, isListEnd, isListLine, parsePbBans, parsePbPlayers, pbPlayerCount, stripPbPrefix } from "./punkbuster-parse.js";

const MAGIC = Buffer.from([0xff, 0xff, 0xff, 0xff, 0x50, 0x42, 0x5f, 0x55]);
const NUL = Buffer.from([0]);
/** The key covers 624 bytes, NUL included. */
const MAX_COMMAND_BYTES = 600;
const CHALLENGE_TRIES = 3;

const LIST_COMMAND = /^pb_sv_(?:plist|banlist)\b/i;
/**
 * Ours, for the ban button: PunkBuster has no ban with a duration. `pb_sv_ban` is always permanent; `pb_sv_kick`
 * keeps a player out for some minutes. One template can't choose between them, so the client does.
 */
const PANEL_BAN = /^panel_ban (\d{1,3}) (\d{1,6}) "([^"]*)"$/;

export interface UconPacket {
  clientId: Buffer;
  challenge: Buffer;
  proof: Buffer;
  /** Where the server must send its answers. */
  address: string;
  user: string;
  /** Already hidden, or one NUL byte. */
  text: Buffer;
}

export const encodeUconPacket = (p: UconPacket): Buffer =>
  Buffer.concat([MAGIC, p.clientId, p.challenge, p.proof, Buffer.from(`${p.address};${p.user};`, "utf8"), p.text]);

/** "admin", or "admin@203.0.113.7:40000" when the server can't reach the address this computer sees as its own. */
export function parseUconUser(user: string): { name: string; ip?: string; port?: number } {
  const m = /^(.+)@(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(user);
  const name = m ? m[1]! : user;
  // The packet is text split on ";", so these are the characters that would break out of a field.
  if (!/^[\x21-\x7e]{1,64}$/.test(name) || /[;"]/.test(name)) throw new Error('The PunkBuster user name takes letters, digits and signs, without spaces, ";" or quotes');
  if (!m) return { name };
  const port = m[3] === undefined ? undefined : Number(m[3]);
  if (m[2]!.split(".").some((n) => Number(n) > 255) || (port !== undefined && (port < 1 || port > 65535))) throw new Error("The address after @ in the PunkBuster user name is not valid");
  return { name, ip: m[2]!, port };
}

function decodeText(b: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    // Old games write names in the Windows character set.
    text = new TextDecoder("windows-1252").decode(b);
  }
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
}

export interface PunkbusterOptions {
  host: string;
  port: number;
  password: string;
  user?: string;
  /** Wait for the challenge, per try. */
  connectMs?: number;
  /** Wait for the first line of a reply. */
  timeoutMs?: number;
  /** A reply is over after this long without a line. */
  quietMs?: number;
  /** Longest time one reply may take: a busy server never goes quiet. */
  maxMs?: number;
  heartbeatMs?: number;
}

interface Reply {
  command: string;
  list: boolean;
  /** PunkBuster has repeated our command: what follows is the reply. */
  echoed: boolean;
  lines: string[];
  size: number;
  quiet: NodeJS.Timeout | null;
  finish(err?: Error): void;
}

export class PunkbusterClient implements RconClient {
  private readonly user: { name: string; ip?: string; port?: number };
  private readonly password: Buffer;
  private readonly key: Buffer;
  private readonly t: Required<Pick<PunkbusterOptions, "connectMs" | "timeoutMs" | "quietMs" | "maxMs" | "heartbeatMs">>;
  private sock: dgram.Socket | null = null;
  private opening: Promise<void> | null = null;
  private login: { resolve(): void; reject(e: Error): void } | null = null;
  private loggedIn = false;
  private closed = false;
  private refused: Error | null = null;
  private clientId: Buffer = Buffer.alloc(4);
  private challenge: Buffer = Buffer.alloc(4);
  private proof: Buffer = Buffer.alloc(16);
  private address = "";
  private queue: Promise<unknown> = Promise.resolve();
  private reply: Reply | null = null;
  private listener: ((e: StreamEvent) => void) | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private lastHeard = 0;
  private lastHello = 0;
  private probing = false;

  constructor(private readonly opts: PunkbusterOptions) {
    if (!/^[\x20-\x7e]{1,64}$/.test(opts.password)) throw new Error("The PunkBuster password takes 1 to 64 plain characters (no accents or control characters)");
    this.user = parseUconUser(opts.user?.trim() || "admin");
    this.password = Buffer.from(opts.password, "utf8");
    this.key = pbKeyStream(this.password);
    this.t = {
      connectMs: opts.connectMs ?? 1500,
      timeoutMs: opts.timeoutMs ?? 3000,
      quietMs: opts.quietMs ?? 500,
      maxMs: opts.maxMs ?? 15_000,
      heartbeatMs: opts.heartbeatMs ?? 30_000,
    };
  }

  get connected(): boolean {
    return this.loggedIn;
  }

  connect(): Promise<void> {
    if (this.closed) return Promise.reject(new Error("The PunkBuster connection is closed"));
    if (this.refused) return Promise.reject(this.refused);
    if (this.loggedIn) return Promise.resolve();
    this.opening ??= this.open().finally(() => (this.opening = null));
    return this.opening;
  }

  private async open(): Promise<void> {
    const sock = dgram.createSocket("udp4");
    this.sock = sock;
    this.clientId = crypto.randomBytes(4);
    this.challenge = Buffer.alloc(4);
    this.proof = Buffer.alloc(16);
    let timer: NodeJS.Timeout | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        this.login = { resolve, reject };
        sock.on("error", (e) => this.lost(sock, e));
        sock.on("message", (msg) => this.receive(sock, msg));
        // Asks for the challenge. It proves nothing yet, so repeating it is not another login attempt.
        const ask = (left: number) => {
          if (this.sock !== sock) return;
          if (left === 0) {
            return reject(new Error("No answer from PunkBuster UCON: check that pbucon.use exists, pb_sv_usessionlimit is above 0, the user name and address mask, and that the server can reach this panel"));
          }
          this.hello();
          timer = setTimeout(() => ask(left - 1), this.t.connectMs);
        };
        sock.bind(this.user.port ?? 0, () => {
          if (this.sock !== sock) return;
          // Connected: the system drops datagrams from anywhere else, and tells which of our addresses it uses.
          sock.connect(this.opts.port, this.opts.host, ((err?: Error) => {
            if (err) return this.lost(sock, err);
            if (this.sock !== sock) return;
            const own = sock.address();
            this.address = `${this.user.ip ?? own.address}:${own.port}`;
            ask(CHALLENGE_TRIES);
          }) as () => void);
        });
      });
    } catch (e) {
      this.lost(sock, e as Error);
      throw e;
    } finally {
      clearTimeout(timer);
      this.login = null;
    }
    this.loggedIn = true;
    // Shows the proof, so the log starts even when no command follows.
    this.hello();
    this.heartbeat = setInterval(() => this.beat(sock), this.t.heartbeatMs);
    this.heartbeat.unref();
  }

  private lost(sock: dgram.Socket, err: Error): void {
    if (this.sock !== sock) return;
    this.sock = null;
    this.loggedIn = false;
    this.listener = null;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    try {
      sock.close();
    } catch {
      /* already closed */
    }
    this.login?.reject(err);
    this.reply?.finish(err);
  }

  private send(text: Buffer): void {
    const sock = this.sock;
    if (!sock) return;
    const packet = encodeUconPacket({ clientId: this.clientId, challenge: this.challenge, proof: this.proof, address: this.address, user: this.user.name, text });
    try {
      sock.send(packet, (err) => {
        if (err) this.lost(sock, err);
      });
    } catch (e) {
      this.lost(sock, e as Error);
    }
  }

  private hello(): void {
    this.lastHello = Date.now();
    this.send(NUL);
  }

  private beat(sock: dgram.Socket): void {
    this.hello();
    if (this.probing || Date.now() - this.lastHeard < this.t.heartbeatMs * 3) return;
    // Silence is normal on an empty server. Only an unanswered command proves that the session is gone.
    this.probing = true;
    this.exec("pb_sv_ver")
      .catch((e: Error) => this.lost(sock, e))
      .finally(() => (this.probing = false));
  }

  private receive(sock: dgram.Socket, msg: Buffer): void {
    if (this.sock !== sock || msg.length < 9 || msg.length > 8 + this.key.length || !msg.subarray(0, 4).equals(this.clientId)) return;
    const text = pbXor(msg.subarray(8), this.key);
    if (text[text.length - 1] !== 0) {
      if (this.login) {
        this.refused = new Error("PunkBuster UCON authentication failed: wrong password");
        this.login.reject(this.refused);
      }
      return;
    }
    this.lastHeard = Date.now();
    const challenge = msg.subarray(4, 8);
    if (!challenge.equals(this.challenge)) {
      this.challenge = Buffer.from(challenge);
      this.proof = pbXor(pbDigest(this.password, challenge.readUInt32BE(0)), this.key);
      // A new challenge during a session: show that we still know the password. At most once a second.
      if (this.loggedIn && Date.now() - this.lastHello > 1000) this.hello();
    }
    this.login?.resolve();
    const line = decodeText(text.subarray(0, text.indexOf(0)));
    if (line.trim() !== "") this.line(line);
  }

  private line(raw: string): void {
    const plain = stripPbPrefix(raw);
    const line = hidePbSecrets(plain);
    const r = this.reply;
    if (!r) return this.log(line);
    const own = `PB UCON "${this.user.name}"@`;
    if (!r.echoed && plain.startsWith(own) && (plain.startsWith(`${own}${this.address} [`) || plain.endsWith(`[${r.command}]`))) {
      // What came before was the log, not the reply.
      r.lines.splice(0).forEach((l) => this.log(l));
      r.size = 0;
      r.echoed = true;
    } else if (r.list && !isListLine(line)) this.log(line);
    else {
      r.lines.push(line);
      r.size += line.length + 1;
      if (r.size > MAX_OUTPUT || (r.list && isListEnd(line))) return r.finish();
    }
    if (!r.echoed) return;
    if (r.quiet) clearTimeout(r.quiet);
    r.quiet = setTimeout(() => r.finish(), this.t.quietMs);
  }

  private log(text: string): void {
    try {
      this.listener?.({ kind: "log", text });
    } catch {
      /* the listener's problem, not the connection's */
    }
  }

  exec(command: string): Promise<string> {
    if (/[\n\r\u0000]/.test(command)) return Promise.reject(new Error("Command may not contain newlines"));
    if (!command.trim()) return Promise.resolve("");
    if (Buffer.byteLength(command) > MAX_COMMAND_BYTES) return Promise.reject(new CommandError("Command is too long for PunkBuster UCON"));
    const run = () => this.run(command.trim());
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private async run(command: string): Promise<string> {
    await this.connect();
    const ban = PANEL_BAN.exec(command);
    if (!ban) return this.ask(command);
    const [, slot, minutes, reason] = ban as unknown as [string, string, string, string];
    const real = Number(minutes) === 0 ? `pb_sv_ban ${slot} "${reason}"` : `pb_sv_kick ${slot} ${Number(minutes)} "${reason}"`;
    return `> ${real}\n${await this.ask(real)}`;
  }

  private ask(command: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const finish = (err?: Error) => {
        clearTimeout(first);
        clearTimeout(last);
        if (r.quiet) clearTimeout(r.quiet);
        if (this.reply === r) this.reply = null;
        if (err) reject(err);
        else resolve(r.lines.join("\n"));
      };
      const r: Reply = { command, list: LIST_COMMAND.test(command), echoed: false, lines: [], size: 0, quiet: null, finish };
      const first = setTimeout(() => {
        if (r.echoed) return;
        r.lines.forEach((l) => this.log(l));
        finish(new Error("No answer from PunkBuster: the UCON profile must allow commands (type 1 or 3 in pb_sv_uconadd)"));
      }, this.t.timeoutMs);
      const last = setTimeout(() => finish(), this.t.maxMs);
      this.reply = r;
      this.send(pbXor(Buffer.concat([Buffer.from(command, "utf8"), NUL]), this.key));
    });
  }

  async stream(on: (e: StreamEvent) => void): Promise<void> {
    await this.connect();
    this.listener = on;
  }

  close(): void {
    this.closed = true;
    if (this.sock) this.lost(this.sock, new Error("The PunkBuster connection was closed"));
  }
}

export const punkbusterDriver: ProtocolDriver = {
  batch: false,
  client: (t) => new PunkbusterClient(t),
  // PunkBuster knows its players, not the game's name or map.
  status: async (exec, gameName) => {
    const started = performance.now();
    const out = await exec("pb_sv_plist");
    const ping = Math.round(performance.now() - started);
    const count = pbPlayerCount(out);
    if (count === null) throw new Error("PunkBuster did not send its player list");
    const players = parsePbPlayers(out).map((p) => ({ name: p.name, score: 0, duration: 0 }));
    return { info: blankInfo({ game: gameName, players: count }), ping, players };
  },
  players: async (exec) => parsePbPlayers(await exec("pb_sv_plist")),
  bans: async (exec) => parsePbBans(await exec("pb_sv_banlist")),
  unban: (kind, value) => {
    if (kind !== "id" || !/^[0-9a-f]{32}$/i.test(value)) throw Object.assign(new Error("Not a PunkBuster GUID"), { statusCode: 400 });
    // The first command only changes the list in memory.
    return [`pb_sv_unbanguid ${value}`, "pb_sv_updbanfile"];
  },
};
