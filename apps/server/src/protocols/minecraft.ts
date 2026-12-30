/**
 * Minecraft Java Edition: RCON and Server List Ping.
 *
 * RCON uses the Source RCON packet layout (little-endian int32 size / id / type, NUL terminated body).
 * Login is type 3 and answers type 2 with the same id, or id -1 for a bad password. A command is type 2
 * and answers type 0 with the same id. Replies are cut at 4096 bytes, so a body of exactly 4096 bytes
 * means more fragments follow.
 *
 * Server List Ping (TCP, no password) is the public status: handshake (state 1), status request, JSON reply.
 */
import net from "node:net";
import type { A2SInfo, A2SPlayer } from "@rcon/shared";
import { PacketDecoder, encodePacket, type SourcePacket } from "./source-rcon.js";
import { MAX_OUTPUT, type RconClient } from "./types.js";

const LOGIN = 3;
const COMMAND = 2;
const FRAGMENT_BYTES = 4096;

export interface MinecraftRconOptions {
  host: string;
  port: number;
  password: string;
  timeoutMs?: number;
  /** After a full 4096-byte fragment, wait this long for the next one. */
  fragmentWaitMs?: number;
}

export class MinecraftRconClient implements RconClient {
  private socket: net.Socket | null = null;
  private decoder = new PacketDecoder();
  private authed = false;
  private nextId = 1;
  private connecting: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private waiter: ((p: SourcePacket) => void) | null = null;
  private onClose: ((e: Error) => void) | null = null;
  private readonly timeoutMs: number;
  private readonly fragmentWaitMs: number;

  constructor(private readonly opts: MinecraftRconOptions) {
    this.timeoutMs = opts.timeoutMs ?? 5000;
    this.fragmentWaitMs = opts.fragmentWaitMs ?? 150;
  }

  get connected(): boolean {
    return this.authed && this.socket !== null && !this.socket.destroyed;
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
      this.decoder = new PacketDecoder();
      this.authed = false;
      socket.setNoDelay(true);
      const fail = (e: Error) => {
        clearTimeout(timer);
        this.teardown(e);
        reject(e);
      };
      const timer = setTimeout(() => fail(new Error("RCON connection timed out")), this.timeoutMs);
      socket.on("error", (e) => fail(e));
      socket.on("close", () => this.teardown(new Error("RCON connection closed")));
      socket.on("data", (chunk) => {
        let packets: SourcePacket[];
        try {
          packets = this.decoder.push(chunk);
        } catch (e) {
          this.teardown(e as Error);
          return;
        }
        for (const p of packets) this.waiter?.(p);
      });
      socket.once("connect", () => {
        const id = this.nextId++;
        this.waiter = (p) => {
          if (p.type !== COMMAND) return;
          this.waiter = null;
          clearTimeout(timer);
          if (p.id === -1) {
            fail(new Error("RCON authentication failed: bad password"));
            return;
          }
          this.authed = true;
          resolve();
        };
        socket.write(encodePacket(id, LOGIN, this.opts.password));
      });
    });
  }

  private teardown(err: Error): void {
    const s = this.socket;
    this.socket = null;
    this.authed = false;
    this.waiter = null;
    if (s && !s.destroyed) s.destroy();
    this.onClose?.(err);
  }

  exec(command: string): Promise<string> {
    if (Buffer.byteLength(command, "utf8") > FRAGMENT_BYTES - 14) return Promise.reject(new Error("Command too long"));
    const run = async () => {
      await this.connect();
      return this.send(command);
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private send(command: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const socket = this.socket;
      if (!socket || !this.authed) {
        reject(new Error("RCON not connected"));
        return;
      }
      const id = this.nextId++;
      const parts: string[] = [];
      let size = 0;
      let wait: NodeJS.Timeout | undefined;
      const end = (err: Error | null) => {
        clearTimeout(timer);
        if (wait) clearTimeout(wait);
        this.waiter = null;
        this.onClose = null;
        if (err) reject(err);
        else resolve(parts.join(""));
      };
      const timer = setTimeout(() => end(parts.length ? null : new Error("RCON timed out")), this.timeoutMs);
      this.onClose = (e) => end(e);
      this.waiter = (p) => {
        if (p.id !== id || p.type !== 0) return;
        parts.push(p.body);
        size += p.body.length;
        if (size > MAX_OUTPUT) return this.teardown(new Error("The server sent too much output"));
        if (wait) clearTimeout(wait);
        if (Buffer.byteLength(p.body, "utf8") >= FRAGMENT_BYTES - 14) wait = setTimeout(() => end(null), this.fragmentWaitMs);
        else end(null);
      };
      socket.write(encodePacket(id, COMMAND, command));
    });
  }

  close(): void {
    this.teardown(new Error("RCON connection closed by client"));
  }
}

/** Removes § colour/format codes. */
export const stripMcFormatting = (s: string): string => s.replace(/§./g, "");

export interface McPlayers {
  online: number;
  max: number;
  names: string[];
}

/**
 * Parses the reply to `list`:
 *   "There are 2 of a max of 20 players online: Steve, Alex"   (1.13+)
 *   "There are 2/20 players online:\nSteve, Alex"               (older)
 *   "There are 0 of a max of 20 players online: "
 * Returns names only; Minecraft does not expose addresses here.
 */
export function parseMcList(output: string): McPlayers {
  const clean = stripMcFormatting(output).trim();
  const m = /There are (\d+)(?:\s+of a max of\s+|\/)(\d+) players online:?\s*([\s\S]*)$/i.exec(clean);
  if (!m) return { online: 0, max: 0, names: [] };
  const names = (m[3] ?? "")
    .split(/[,\n]/)
    .map((n) => n.trim().replace(/^\[[^\]]*\]\s*/, ""))
    .filter(Boolean);
  return { online: Number(m[1]), max: Number(m[2]), names };
}

/** Parses `banlist players` / `banlist ips` (and the old `banlist` format). */
export function parseMcBanList(output: string): string[] {
  const out: string[] = [];
  for (const line of stripMcFormatting(output).split(/\r?\n/)) {
    const m = /^\s*(\S+)\s+was banned by\b/i.exec(line);
    if (m?.[1]) out.push(m[1]);
  }
  return out;
}

// ------------------------------------------------------------------ Server List Ping

function writeVarInt(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    bytes.push(b);
  } while (v !== 0);
  return Buffer.from(bytes);
}

/** Reads a VarInt at `offset`; null when the buffer ends first. */
function readVarInt(buf: Buffer, offset: number): { value: number; next: number } | null {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (offset + i >= buf.length) return null;
    const b = buf[offset + i]!;
    value |= (b & 0x7f) << (7 * i);
    if ((b & 0x80) === 0) return { value, next: offset + i + 1 };
  }
  throw new Error("Invalid VarInt in Minecraft reply");
}

const mcString = (s: string) => {
  const b = Buffer.from(s, "utf8");
  return Buffer.concat([writeVarInt(b.length), b]);
};
const framed = (payload: Buffer) => Buffer.concat([writeVarInt(payload.length), payload]);

/** Builds the two packets sent to start a status exchange (handshake with next state 1, then status request). */
export function buildSlpRequest(host: string, port: number): Buffer {
  const port16 = Buffer.alloc(2);
  port16.writeUInt16BE(port, 0);
  const handshake = Buffer.concat([writeVarInt(0), writeVarInt(-1), mcString(host), port16, writeVarInt(1)]);
  return Buffer.concat([framed(handshake), framed(writeVarInt(0))]);
}

/** Extracts the JSON text from a status response packet, or null while the packet is incomplete. */
export function readSlpResponse(buf: Buffer): string | null {
  const len = readVarInt(buf, 0);
  if (!len || buf.length < len.next + len.value) return null;
  const id = readVarInt(buf, len.next);
  if (!id || id.value !== 0) throw new Error("Unexpected packet in Minecraft status reply");
  const strLen = readVarInt(buf, id.next);
  if (!strLen || buf.length < strLen.next + strLen.value) return null;
  return buf.toString("utf8", strLen.next, strLen.next + strLen.value);
}

interface SlpJson {
  version?: { name?: string; protocol?: number };
  players?: { max?: number; online?: number; sample?: { name?: string }[] };
  description?: unknown;
}

function motdText(d: unknown, depth = 0): string {
  if (depth > 16) return "";
  if (typeof d === "string") return d;
  if (d && typeof d === "object") {
    const o = d as { text?: unknown; extra?: unknown };
    const own = typeof o.text === "string" ? o.text : "";
    const extra = Array.isArray(o.extra) ? o.extra.map((x) => motdText(x, depth + 1)).join("") : "";
    return own + extra;
  }
  return "";
}

export function slpToResult(json: string, ping: number): { info: A2SInfo; ping: number; players: A2SPlayer[] } {
  const parsed: unknown = JSON.parse(json);
  if (!parsed || typeof parsed !== "object") throw new Error("Unexpected Minecraft status reply");
  const j = parsed as SlpJson;
  const list: unknown[] = Array.isArray(j.players?.sample) ? j.players.sample : [];
  const sample = list
    .slice(0, 1000)
    .map((p) => stripMcFormatting(String((p as { name?: unknown } | null)?.name ?? "")).slice(0, 64))
    .filter(Boolean);
  const info: A2SInfo = {
    name: stripMcFormatting(motdText(j.description)).replace(/\s+/g, " ").trim().slice(0, 256),
    map: "",
    folder: "",
    game: "Minecraft",
    // The reply comes from an unknown server: never trust the types.
    players: Number(j.players?.online) || 0,
    maxPlayers: Number(j.players?.max) || 0,
    bots: 0,
    serverType: "d",
    environment: "",
    visibility: "public",
    vac: false,
    version: stripMcFormatting(String(j.version?.name ?? "")).slice(0, 64),
  };
  return { info, ping, players: sample.map((name) => ({ name, score: 0, duration: 0 })) };
}

export async function queryMinecraft(target: { host: string; port: number; timeoutMs?: number }): Promise<{ info: A2SInfo; ping: number; players: A2SPlayer[] }> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: target.host, port: target.port });
    let buf: Buffer = Buffer.alloc(0);
    let sentAt = 0;
    const timer = setTimeout(() => fail(new Error("Minecraft status query timed out")), target.timeoutMs ?? 2500);
    const fail = (e: Error) => {
      clearTimeout(timer);
      socket.destroy();
      reject(e);
    };
    socket.on("error", fail);
    socket.on("close", () => fail(new Error("Minecraft status connection closed")));
    socket.once("connect", () => {
      sentAt = performance.now();
      socket.write(buildSlpRequest(target.host, target.port));
    });
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length > 1024 * 1024) return fail(new Error("Minecraft status reply too large"));
      try {
        const json = readSlpResponse(buf);
        if (json === null) return;
        const ping = Math.round(performance.now() - sentAt);
        clearTimeout(timer);
        socket.removeAllListeners("close");
        socket.destroy();
        resolve(slpToResult(json, ping));
      } catch (e) {
        fail(e as Error);
      }
    });
  });
}
