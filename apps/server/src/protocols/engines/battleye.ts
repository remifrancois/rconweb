/**
 * BattlEye RCon, protocol version 2 (UDP). Arma 3 and DayZ.
 * Spec: https://www.battleye.com/downloads/BERConProtocol.txt
 *
 *   'B' 'E' | CRC32 of everything after it (little endian) | FF | payload
 *
 *   login    -> 00 password                  <- 00 01 (accepted) or 00 00 (refused)
 *   command  -> 01 seq text                  <- 01 seq text, or in parts: 01 seq 00 <count> <index> text
 *   message  <- 02 seq text                  -> 02 seq
 *
 * The password travels in clear text. The server forgets a client that sends no command for 45 s, or that leaves a
 * message unacknowledged for 10 s, and says nothing about it. So the keep-alive runs for as long as the client is
 * open, not only while the log is followed: otherwise the first command after a quiet minute would go nowhere. The hub
 * closes idle clients after a few minutes, which bounds it.
 */
import dgram from "node:dgram";
import { crc32 } from "node:zlib";
import { CommandError, MAX_OUTPUT, type ProtocolDriver, type RconClient, type StreamEvent } from "../types.js";
import { BeMessageParser, isBeGuid, isIpv4, parseBeBans, parseBePlayers, parseMissions } from "./battleye-parse.js";

const LOGIN = 0;
const COMMAND = 1;
const MESSAGE = 2;
/** Real servers keep their datagrams under 1400 bytes; a longer command might be cut. */
const MAX_COMMAND_BYTES = 1390;

/** Commands that only read: sent again when no answer comes. Repeating any other one could act twice (`removeBan 3`). */
const READ_ONLY = /^(?:players|bans|admins|missions|version|commands)?$/i;
/** The server may be gone before it answers these. */
const STOPS_SERVER = /^#(?:shutdown|restartserver)\b/i;

export function encodeBePacket(payload: Buffer): Buffer {
  const out = Buffer.alloc(7 + payload.length);
  out.write("BE", 0, "ascii");
  out[6] = 0xff;
  payload.copy(out, 7);
  out.writeUInt32LE(crc32(out.subarray(6)), 2);
  return out;
}

/** The payload, or null when the datagram is not a valid BattlEye packet. */
export function decodeBePacket(msg: Buffer): Buffer | null {
  if (msg.length < 9 || msg[0] !== 0x42 || msg[1] !== 0x45 || msg[6] !== 0xff) return null;
  if (crc32(msg.subarray(6)) !== msg.readUInt32LE(2)) return null;
  return msg.subarray(7);
}

export interface BattleyeOptions {
  host: string;
  port: number;
  password: string;
  /** How long to wait for the login, a reply, or the next part of a reply. */
  timeoutMs?: number;
  /** Must stay under the 45 s after which the server drops a silent client. */
  keepAliveMs?: number;
}

interface Pending {
  resolve(text: string): void;
  reject(e: Error): void;
  /** Starts the wait again: another part arrived. */
  progress(): void;
  parts: Map<number, Buffer>;
  count: number;
  size: number;
}

export class BattleyeClient implements RconClient {
  private sock: dgram.Socket | null = null;
  private opening: Promise<void> | null = null;
  private login: { resolve(): void; reject(e: Error): void } | null = null;
  private loggedIn = false;
  private closed = false;
  /** A refused password is never sent twice. */
  private refused: Error | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly pending = new Map<number, Pending>();
  private seq = 0;
  private keepAlive: NodeJS.Timeout | null = null;
  private missed = 0;
  private listener: ((e: StreamEvent) => void) | null = null;
  private readonly messages = new BeMessageParser();
  /** Messages seen lately, by number: the server repeats one until it gets the acknowledgement. */
  private readonly seen = new Map<number, { crc: number; at: number }>();
  private readonly timeoutMs: number;
  private readonly keepAliveMs: number;

  constructor(private readonly opts: BattleyeOptions) {
    if (!opts.password || /[\u0000-\u001f\u007f]/.test(opts.password)) throw new Error("The BattlEye RCon password may not be empty or contain control characters");
    this.timeoutMs = opts.timeoutMs ?? 5000;
    this.keepAliveMs = opts.keepAliveMs ?? 25_000;
  }

  get connected(): boolean {
    return this.loggedIn;
  }

  connect(): Promise<void> {
    if (this.closed) return Promise.reject(new Error("The BattlEye RCon connection is closed"));
    if (this.refused) return Promise.reject(this.refused);
    if (this.loggedIn) return Promise.resolve();
    this.opening ??= this.open().finally(() => (this.opening = null));
    return this.opening;
  }

  private async open(): Promise<void> {
    const { host, port, password } = this.opts;
    const sock = dgram.createSocket(host.includes(":") ? "udp6" : "udp4");
    this.sock = sock;
    let timer: NodeJS.Timeout | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        this.login = { resolve, reject };
        timer = setTimeout(
          () => reject(new Error("No answer from BattlEye RCon: check the RCON port (RConPort), and that RConPassword is set in BEServer_x64.cfg")),
          this.timeoutMs,
        );
        sock.on("error", (e) => this.lost(sock, e));
        sock.on("message", (msg) => this.receive(sock, msg));
        // Connected: the system drops datagrams that come from anywhere else. Node passes a failed name lookup to the callback.
        sock.connect(port, host, ((err?: Error) => {
          if (err) this.lost(sock, err);
          else if (this.sock === sock) this.send(Buffer.concat([Buffer.from([LOGIN]), Buffer.from(password, "utf8")]));
        }) as () => void);
      });
    } catch (e) {
      this.lost(sock, e as Error);
      throw e;
    } finally {
      clearTimeout(timer);
      this.login = null;
    }
    this.loggedIn = true;
    this.missed = 0;
    this.seen.clear();
    this.scheduleKeepAlive();
  }

  /** Ends the current connection. The next command logs in again, unless `close()` was called. */
  private lost(sock: dgram.Socket, err: Error): void {
    if (this.sock !== sock) return;
    this.sock = null;
    this.loggedIn = false;
    this.listener = null;
    if (this.keepAlive) clearTimeout(this.keepAlive);
    this.keepAlive = null;
    try {
      sock.close();
    } catch {
      /* already closed */
    }
    this.login?.reject(err);
    for (const p of [...this.pending.values()]) p.reject(err);
  }

  private send(payload: Buffer): void {
    const sock = this.sock;
    if (!sock) return;
    try {
      sock.send(encodeBePacket(payload), (err) => {
        if (err) this.lost(sock, err);
      });
    } catch (e) {
      this.lost(sock, e as Error);
    }
  }

  private receive(sock: dgram.Socket, msg: Buffer): void {
    if (this.sock !== sock) return;
    const p = decodeBePacket(msg);
    if (!p) return;
    if (p[0] === LOGIN) {
      if (p[1] === 1) this.login?.resolve();
      else if (this.login) {
        this.refused = new Error("BattlEye RCon authentication failed: wrong password");
        this.login.reject(this.refused);
      }
    } else if (p[0] === COMMAND) this.reply(p[1]!, p.subarray(2));
    else if (p[0] === MESSAGE) this.message(p[1]!, p.subarray(2));
  }

  private reply(seq: number, body: Buffer): void {
    const p = this.pending.get(seq);
    if (!p) return;
    // Text never starts with NUL, so this is the header of a reply in parts.
    if (body[0] !== 0 || body.length < 3) return p.resolve(body.toString("utf8"));
    const count = body[1]!;
    const index = body[2]!;
    if (count === 0 || index >= count || (p.count && p.count !== count)) return p.reject(new Error("Malformed reply from BattlEye RCon"));
    if (p.parts.has(index)) return;
    const part = body.subarray(3);
    p.count = count;
    p.size += part.length;
    if (p.size > MAX_OUTPUT) return p.reject(new Error("The reply from BattlEye RCon is too long"));
    p.parts.set(index, Buffer.from(part));
    if (p.parts.size < count) return p.progress();
    // Joined as bytes: a part may end in the middle of a character.
    p.resolve(Buffer.concat(Array.from({ length: count }, (_, i) => p.parts.get(i)!)).toString("utf8"));
  }

  private message(seq: number, body: Buffer): void {
    this.send(Buffer.from([MESSAGE, seq]));
    const crc = crc32(body);
    const now = Date.now();
    const before = this.seen.get(seq);
    this.seen.set(seq, { crc, at: now });
    if (before && before.crc === crc && now - before.at < 15_000) return;
    // Parsed even when nobody follows: it teaches the parser the players' names.
    for (const e of this.messages.parse(body.toString("utf8"))) {
      try {
        this.listener?.(e);
      } catch {
        /* the listener's problem, not the connection's */
      }
    }
  }

  private scheduleKeepAlive(): void {
    if (this.keepAlive) clearTimeout(this.keepAlive);
    this.keepAlive = setTimeout(() => {
      const sock = this.sock;
      if (!sock) return;
      this.request("", false).then(
        () => (this.missed = 0),
        () => {
          // UDP: one lost packet is normal, two in a row means the server restarted or dropped us.
          if (++this.missed >= 2) this.lost(sock, new Error("BattlEye RCon stopped answering"));
        },
      );
      if (this.sock === sock) this.scheduleKeepAlive();
    }, this.keepAliveMs);
    this.keepAlive.unref();
  }

  /** Sends one command packet and waits for the reply with the same number. */
  private request(command: string, again: boolean): Promise<string> {
    let seq = this.seq;
    while (this.pending.has(seq)) seq = (seq + 1) & 0xff;
    this.seq = (seq + 1) & 0xff;
    const packet = Buffer.concat([Buffer.from([COMMAND, seq]), Buffer.from(command, "utf8")]);
    return new Promise<string>((resolve, reject) => {
      let timer: NodeJS.Timeout;
      const end = () => {
        clearTimeout(timer);
        this.pending.delete(seq);
      };
      const wait = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (again) {
            again = false;
            this.send(packet);
            // `send` may have ended the connection, and this request with it.
            if (this.pending.get(seq) === entry) wait();
            return;
          }
          end();
          reject(new Error("BattlEye RCon timed out (no reply from the server)"));
        }, this.timeoutMs);
      };
      const entry: Pending = {
        resolve: (text) => (end(), resolve(text)),
        reject: (e) => (end(), reject(e)),
        progress: wait,
        parts: new Map(),
        count: 0,
        size: 0,
      };
      this.pending.set(seq, entry);
      wait();
      this.send(packet);
    });
  }

  exec(command: string): Promise<string> {
    if (/[\n\r\u0000]/.test(command)) return Promise.reject(new Error("Command may not contain newlines"));
    if (Buffer.byteLength(command) > MAX_COMMAND_BYTES) return Promise.reject(new CommandError("Command is too long for BattlEye RCon"));
    const run = () => this.run(command.trim());
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private async run(command: string): Promise<string> {
    await this.connect();
    const target = /^removeBan\s+(\S+)$/i.exec(command)?.[1];
    if (target && (isBeGuid(target) || isIpv4(target))) return this.removeBan(target.toLowerCase());
    return this.ask(command);
  }

  private async ask(command: string): Promise<string> {
    this.scheduleKeepAlive();
    try {
      const out = await this.request(command, READ_ONLY.test(command));
      this.missed = 0;
      if (/^players$/i.test(command)) this.messages.learn(parseBePlayers(out));
      return out;
    } catch (e) {
      if (STOPS_SERVER.test(command) && !this.closed) return "Sent. The server did not answer, which is normal when it stops.";
      throw e;
    }
  }

  /**
   * BattlEye only removes bans by number, and the numbers move with every removal. `removeBan <GUID or IP>` is ours:
   * it looks the numbers up right before using them, the highest first.
   */
  private async removeBan(value: string): Promise<string> {
    const found = parseBeBans(await this.ask("bans")).filter((b) => b.value === value).sort((a, b) => b.number - a.number);
    if (!found.length) return `No ban found for ${value}`;
    const out: string[] = [];
    for (const b of found) out.push(`removeBan ${b.number} (${value})`, await this.ask(`removeBan ${b.number}`));
    return out.filter(Boolean).join("\n");
  }

  async stream(on: (e: StreamEvent) => void): Promise<void> {
    await this.connect();
    this.listener = on;
  }

  close(): void {
    this.closed = true;
    if (this.sock) this.lost(this.sock, new Error("The BattlEye RCon connection was closed"));
  }
}

export const battleyeDriver: ProtocolDriver = {
  batch: false,
  client: (t) => new BattleyeClient(t),
  // The public status is A2S (GameModule.query).
  players: async (exec) => parseBePlayers(await exec("players")),
  maps: async (exec) => parseMissions(await exec("missions")),
  bans: async (exec) => parseBeBans(await exec("bans")).map(({ kind, value, minutes }) => ({ kind, value, minutes })),
  unban: (kind, value) => {
    if (kind === "id" ? !isBeGuid(value) : !isIpv4(value)) throw Object.assign(new Error("Not a BattlEye GUID or an IPv4 address"), { statusCode: 400 });
    return [`removeBan ${value}`, "writeBans"];
  },
};
