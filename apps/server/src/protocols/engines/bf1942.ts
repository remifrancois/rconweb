/**
 * Battlefield 1942 remote console (TCP, default port 4711) and GameSpy status query (UDP, default port 23000).
 *
 * Login, right after connecting:
 *   <- 10 bytes: a XOR key
 *   -> int32 length of the user name + 1, the name XORed with the key, a plain NUL; then the same for the password
 *   <- 1 byte: 1 = accepted, 0 = refused
 * The XOR hides nothing from someone who sees the traffic: treat it as clear text.
 *
 * Afterwards both sides send blocks: int32 count, then per string int32 length (with the NUL), bytes, NUL.
 *   -> ["ConsoleMessage 0", "game.listPlayers"]
 *   <- ["Id:0 - Name is remote ip: ..."]
 * After `admin.enableConsoleInfoServer` the server also pushes chat, on its own or behind a reply:
 *   <- ["Msg : Name : hello"]      or "Msg : text" for a message of the server
 *
 * All integers are little-endian. The server keeps 32 bytes for a name or a password, NUL included.
 */
import dgram from "node:dgram";
import net from "node:net";
import { GAMES, type A2SPlayer, type Player } from "@rcon/shared";
import { gameSpyToInfo, joinGameSpyPackets } from "../gamespy.js";
import { CommandError, MAX_OUTPUT, type ProtocolDriver, type RconClient, type ServerInfoResult, type StreamEvent } from "../types.js";
import {
  cleanLine, decodeText, hasControlChars, parseRefractorBans, parseRefractorPlayers, parseRotation, permanentBan, refractorUnban, rotationMaps, sameMap, splitSay,
} from "./bf1942-common.js";

const KEY_BYTES = 10;
const MAX_LOGIN_BYTES = 31;
const MAX_COMMAND_BYTES = 1000;
const MAX_STRINGS = 4096;
/** The game shows 63 characters of a chat line. */
const MAX_SAY_BYTES = 63;
const MAX_KEYS = 5;
const CHAT = "Msg : ";

const int32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n, 0);
  return b;
};

export function encodeBlock(strings: string[]): Buffer {
  const parts = [int32(strings.length)];
  for (const s of strings) {
    const body = Buffer.from(`${s}\0`, "utf8");
    parts.push(int32(body.length), body);
  }
  return Buffer.concat(parts);
}

/** Cuts the stream into blocks. A length is checked before anything is kept for it. */
export class BlockDecoder {
  private chunks: Buffer[] = [];
  private have = 0;
  private need = 4;
  private reading: "count" | "length" | "text" = "count";
  private left = 0;
  private size = 0;
  private strings: string[] = [];

  push(chunk: Buffer): string[][] {
    this.chunks.push(chunk);
    this.have += chunk.length;
    const blocks: string[][] = [];
    while (this.have >= this.need) {
      const all = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks);
      const part = all.subarray(0, this.need);
      const rest = all.subarray(this.need);
      this.chunks = rest.length ? [rest] : [];
      this.have = rest.length;
      if (this.reading === "count") {
        this.left = part.readUInt32LE(0);
        if (this.left > MAX_STRINGS) throw new Error("Invalid reply from the server");
        this.strings = [];
        this.size = 0;
      } else if (this.reading === "length") {
        this.need = part.readUInt32LE(0);
        this.size += this.need;
        if (this.size > MAX_OUTPUT) throw new Error("The server sent too much output");
        this.reading = "text";
        continue;
      } else {
        const nul = part.indexOf(0);
        this.strings.push(decodeText(nul < 0 ? part : part.subarray(0, nul)));
        this.left--;
      }
      this.reading = this.left > 0 ? "length" : "count";
      this.need = 4;
      if (this.left === 0) blocks.push(this.strings);
    }
    return blocks;
  }
}

function mask(text: string, key: Buffer): Buffer {
  const b = Buffer.from(text, "utf8");
  for (let i = 0; i < b.length; i++) b[i] = b[i]! ^ key[i % KEY_BYTES]!;
  return b;
}

/**
 * The login bytes for a key, or null when the key can't be used: the server reads the masked text up to its first
 * NUL, and a letter equal to its key byte becomes one. Such a login is refused although the password is right.
 */
export function encodeLogin(user: string, password: string, key: Buffer): Buffer | null {
  const parts = [user, password].map((s) => mask(s, key));
  if (parts.some((p) => p.includes(0))) return null;
  return Buffer.concat(parts.flatMap((p) => [int32(p.length + 1), p, Buffer.from([0])]));
}

/** A player's line ("Name : text") or a message of the server. A name can hold " : " too; the first one counts. */
export function parseChat(line: string): StreamEvent | null {
  const text = line.startsWith(CHAT) ? line.slice(CHAT.length) : line;
  const at = text.indexOf(" : ");
  if (line.startsWith(CHAT) && at > 0 && at <= 64) {
    return { kind: "chat", name: cleanLine(text.slice(0, at), 64), message: cleanLine(text.slice(at + 3), 512) };
  }
  const log = cleanLine(text, 1024);
  return log ? { kind: "log", text: log } : null;
}

export interface Bf1942Options {
  host: string;
  port: number;
  user?: string;
  password: string;
  timeoutMs?: number;
  /** Wait before asking for another key. The server makes a new one each second. */
  keyWaitMs?: number;
}

export class Bf1942Client implements RconClient {
  private socket: net.Socket | null = null;
  private ready = false;
  private connecting: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private onReply: ((text: string) => void) | null = null;
  private onClose: ((e: Error) => void) | null = null;
  /** Ends the wait for a new key when the client is closed. */
  private stopWaiting: ((e: Error) => void) | null = null;
  private listener: ((e: StreamEvent) => void) | null = null;
  private readonly user: string;
  private readonly timeoutMs: number;
  private readonly keyWaitMs: number;

  constructor(private readonly opts: Bf1942Options) {
    this.user = opts.user ?? "";
    this.timeoutMs = opts.timeoutMs ?? 5000;
    this.keyWaitMs = opts.keyWaitMs ?? 1100;
    if (!this.user) throw new Error("This game needs the remote console's user name");
    for (const [what, value] of [["user name", this.user], ["password", opts.password]] as const) {
      if (hasControlChars(value)) throw new Error(`The ${what} cannot contain control characters`);
      if (Buffer.byteLength(value, "utf8") > MAX_LOGIN_BYTES) throw new Error(`The ${what} is too long: the game accepts ${MAX_LOGIN_BYTES} characters`);
    }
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
    for (let i = 0; i < MAX_KEYS; i++) {
      if (i > 0) await this.waitForKey();
      // False: nothing was sent, this key would spoil the password.
      if (await this.login()) return;
    }
    throw new Error("The server gave no usable login key, try again");
  }

  private waitForKey(): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.stopWaiting = null;
        resolve();
      }, this.keyWaitMs);
      this.stopWaiting = (e) => {
        clearTimeout(timer);
        this.stopWaiting = null;
        reject(e);
      };
    });
  }

  private login(): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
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
      let key = Buffer.alloc(0);
      let asked = false;
      const decoder = new BlockDecoder();
      const handshake = (chunk: Buffer): void => {
        if (!asked) {
          key = Buffer.concat([key, chunk]);
          if (key.length < KEY_BYTES) return;
          if (key.length > KEY_BYTES) return this.teardown(new Error("This is not a Battlefield 1942 remote console"), socket);
          const login = encodeLogin(this.user, this.opts.password, key);
          if (!login) {
            clearTimeout(timer);
            this.onClose = null;
            this.teardown(new Error("Unusable key"), socket);
            return resolve(false);
          }
          asked = true;
          // One write: the server reads each field with a single recv().
          socket.write(login);
          return;
        }
        if (chunk[0] === 0) return this.teardown(new Error("RCON authentication failed: wrong user name or password"), socket);
        if (chunk[0] !== 1) return this.teardown(new Error("Invalid reply from the server"), socket);
        clearTimeout(timer);
        this.onClose = null;
        this.ready = true;
        resolve(true);
        if (chunk.length > 1) this.receive(decoder, chunk.subarray(1), socket);
      };
      socket.on("error", (e) => this.teardown(e, socket));
      socket.on("close", () => this.teardown(new Error("RCON connection closed"), socket));
      socket.on("data", (chunk) => {
        if (this.socket !== socket) return;
        if (this.ready) this.receive(decoder, chunk, socket);
        else handshake(chunk);
      });
    });
  }

  private receive(decoder: BlockDecoder, chunk: Buffer, socket: net.Socket): void {
    let blocks: string[][];
    try {
      blocks = decoder.push(chunk);
    } catch (e) {
      this.teardown(e as Error, socket);
      return;
    }
    for (const block of blocks) {
      let reply: string | null = null;
      for (const s of block) {
        // A reply is the first string that isn't chat; the rest was waiting on the server.
        if (reply === null && this.onReply && !s.startsWith(CHAT)) reply = s;
        else this.emit(s);
      }
      if (reply !== null) this.onReply?.(reply);
    }
  }

  private emit(line: string): void {
    if (!this.listener) return;
    try {
      const e = parseChat(line);
      if (e) this.listener(e);
    } catch {
      // A listener's problem must not end the connection.
    }
  }

  private teardown(err: Error, of: net.Socket | null = this.socket): void {
    if (of !== this.socket) return;
    this.socket = null;
    this.ready = false;
    this.listener = null;
    this.onReply = null;
    of?.destroy();
    const closed = this.onClose;
    this.onClose = null;
    closed?.(err);
  }

  async exec(command: string): Promise<string> {
    if (hasControlChars(command)) throw new CommandError("Commands cannot contain newlines or control characters");
    if (Buffer.byteLength(command, "utf8") > MAX_COMMAND_BYTES) throw new CommandError("Command too long");
    return this.enqueue(async () => {
      await this.connect();
      const change = /^\s*admin\.changeMap\s+"?([A-Za-z0-9_.\-]+)"?\s*$/i.exec(command);
      if (change && !/^\d+$/.test(change[1]!)) return this.changeMap(change[1]!);
      const out: string[] = [];
      for (const c of splitSay(permanentBan(command), MAX_SAY_BYTES)) out.push(await this.send(c));
      return out.filter(Boolean).join("\n");
    });
  }

  private enqueue<T>(run: () => Promise<T>): Promise<T> {
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** `admin.changeMap` wants a map, a game mode and a mod. With only a map, the rotation tells the other two. */
  private async changeMap(map: string): Promise<string> {
    const rotation = parseRotation(await this.send("game.listMaps"));
    const entry = rotation.find((e) => sameMap(e.map, map));
    const mode = entry?.mode ?? "GPM_CQ";
    const mod = entry?.mod || rotation[0]?.mod || "bf1942";
    const out = await this.send(`admin.changeMap ${entry?.map ?? map} ${mode} ${mod}`);
    // The server says nothing when it doesn't have the map.
    return out || (entry ? "" : `${map} is not in the map rotation. Asked for it as ${mode} (${mod}): the server keeps its map if it doesn't have this one.`);
  }

  private send(command: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const socket = this.socket;
      if (!socket || !this.ready) return reject(new Error("RCON not connected"));
      // A late answer would be taken for the next one, so the connection goes too.
      const timer = setTimeout(() => this.teardown(new Error("RCON timed out"), socket), this.timeoutMs);
      this.onClose = (e) => {
        clearTimeout(timer);
        reject(e);
      };
      this.onReply = (text) => {
        clearTimeout(timer);
        this.onReply = null;
        this.onClose = null;
        resolve(text);
      };
      socket.write(encodeBlock(["ConsoleMessage 0", command]));
    });
  }

  async stream(on: (e: StreamEvent) => void): Promise<void> {
    await this.enqueue(async () => {
      await this.connect();
      const first = this.listener === null;
      this.listener = on;
      if (!first) return;
      const out = await this.send("admin.enableConsoleInfoServer");
      if (/unknown object|unauthori[sz]ed|not active/i.test(out)) {
        this.listener = null;
        throw new Error(`This server cannot send its chat: ${cleanLine(out, 200)}`);
      }
    });
  }

  close(): void {
    const err = new Error("RCON connection closed by client");
    this.stopWaiting?.(err);
    this.teardown(err);
  }
}

// ------------------------------------------------------------------ GameSpy status

const MAX_PACKETS = 64;
const LAN_PORT_BELOW = 1000;

/** "\key\value..." with the first value of each key kept: the server's own keys come before the names players choose. */
function parsePairs(text: string): Record<string, string> {
  const parts = text.split("\\", 16_384);
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  for (let i = 1; i < parts.length; i += 2) {
    const key = parts[i]!.toLowerCase();
    if (key && !(key in out)) out[key] = parts[i + 1] ?? "";
  }
  return out;
}

/** This game numbers its players as playername_0, score_0, ping_0... */
export function parseBf1942Status(packets: string[], gameName: string): { info: ServerInfoResult["info"]; players: A2SPlayer[] } {
  const kv = parsePairs(joinGameSpyPackets(packets));
  let players = Object.keys(kv)
    .map((k) => /^playername_(\d{1,3})$/.exec(k)?.[1])
    .filter((i) => i !== undefined)
    .map((i) => ({ name: cleanLine(kv[`playername_${i}`] ?? "", 64), score: Number(kv[`score_${i}`]) || 0, duration: 0, ping: Number(kv[`ping_${i}`]) || 0 }))
    .filter((p) => p.name !== "");
  // The server keeps the lines of players who left behind the others.
  const count = Number(kv.numplayers);
  if (Number.isInteger(count) && count >= 0) players = players.slice(0, count);
  const info = gameSpyToInfo(kv, gameName, players);
  const port = Number(kv.hostport);
  return { info: { ...info, bots: 0, gamePort: Number.isInteger(port) && port > 0 && port < 65_536 ? port : undefined }, players };
}

/** Asks the query port and, for a server that isn't listed on the internet, its LAN port. The first full answer counts. */
export async function queryBf1942(target: { host: string; port: number; gameName: string; timeoutMs?: number }): Promise<ServerInfoResult> {
  const ports = [target.port, target.port - LAN_PORT_BELOW].filter((p) => p > 0);
  const sock = dgram.createSocket(target.host.includes(":") ? "udp6" : "udp4");
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<ServerInfoResult>((resolve, reject) => {
      const answers = new Map<number, { packets: string[]; total: number; ping: number }>();
      const sentAt = performance.now();
      timer = setTimeout(() => reject(new Error("GameSpy query timed out")), target.timeoutMs ?? 2500);
      sock.on("error", reject);
      sock.on("message", (msg, from) => {
        if (!ports.includes(from.port)) return;
        const a = answers.get(from.port) ?? { packets: [], total: 0, ping: Math.round(performance.now() - sentAt) };
        answers.set(from.port, a);
        const text = decodeText(msg);
        a.packets.push(text);
        if (a.packets.length > MAX_PACKETS) return reject(new Error("GameSpy reply too large"));
        if (text.includes("\\final\\")) a.total = Number(/\\queryid\\\d{1,10}\.(\d{1,4})/.exec(text)?.[1] ?? 1);
        if (a.total === 0 || a.packets.length < a.total) return;
        resolve({ ...parseBf1942Status(a.packets, target.gameName), ping: a.ping });
      });
      let failed = 0;
      for (const port of ports) {
        sock.send(Buffer.from("\\status\\", "latin1"), port, target.host, (err) => {
          if (err && ++failed === ports.length) reject(err);
        });
      }
    });
  } finally {
    clearTimeout(timer);
    sock.close();
  }
}

export const bf1942Driver: ProtocolDriver = {
  batch: false,
  client: (target) => new Bf1942Client(target),
  query: ({ host, port, gameName }) => queryBf1942({ host, port, gameName }),
  players: async (exec): Promise<Player[]> => parseRefractorPlayers(await exec("game.listPlayers")),
  maps: async (exec) => rotationMaps(parseRotation(await exec("game.listMaps")), GAMES.bf1942.maps),
  bans: async (exec) => [
    ...parseRefractorBans(await exec("admin.listBannedAddresses")),
    ...parseRefractorBans(await exec("admin.listBannedKeys")),
  ],
  unban: (kind, value) => refractorUnban("", kind, value),
};
