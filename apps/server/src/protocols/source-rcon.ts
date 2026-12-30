/**
 * Source RCON protocol client (TCP). Works with Counter-Strike: Source, CS:GO and Counter-Strike 2.
 * Spec: https://developer.valvesoftware.com/wiki/Source_RCON_Protocol
 *
 * Packet layout (little endian):
 *   int32 size   (bytes that follow this field)
 *   int32 id
 *   int32 type
 *   body         (ASCII, NUL terminated)
 *   NUL          (empty string terminator)
 */
import net from "node:net";
import { MAX_OUTPUT, type RconClient } from "./types.js";

export const SERVERDATA_AUTH = 3;
export const SERVERDATA_AUTH_RESPONSE = 2;
export const SERVERDATA_EXECCOMMAND = 2;
export const SERVERDATA_RESPONSE_VALUE = 0;

/** Max body the server accepts in one packet is 4096 bytes including the header. */
const MAX_COMMAND_BYTES = 4096 - 14;

export interface SourcePacket {
  id: number;
  type: number;
  body: string;
}

export function encodePacket(id: number, type: number, body: string): Buffer {
  const bodyBuf = Buffer.from(body, "utf8");
  const size = 4 + 4 + bodyBuf.length + 2;
  const buf = Buffer.alloc(4 + size);
  buf.writeInt32LE(size, 0);
  buf.writeInt32LE(id, 4);
  buf.writeInt32LE(type, 8);
  bodyBuf.copy(buf, 12);
  // two trailing NUL bytes are already zero from alloc
  return buf;
}

/**
 * Incremental decoder: feed raw socket chunks, get whole packets back.
 * TCP may split or merge packets, so we buffer until `size` bytes are available.
 */
export class PacketDecoder {
  private buf: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): SourcePacket[] {
    this.buf = this.buf.length === 0 ? chunk : Buffer.concat([this.buf, chunk]);
    const out: SourcePacket[] = [];
    while (this.buf.length >= 4) {
      const size = this.buf.readInt32LE(0);
      if (size < 10 || size > 1024 * 1024) {
        throw new Error(`Invalid RCON packet size ${size}`);
      }
      if (this.buf.length < 4 + size) break;
      const id = this.buf.readInt32LE(4);
      const type = this.buf.readInt32LE(8);
      // body ends at the first NUL after offset 12, bounded by packet end
      const end = 4 + size;
      let bodyEnd = this.buf.indexOf(0, 12);
      if (bodyEnd === -1 || bodyEnd > end) bodyEnd = end - 2;
      const body = this.buf.toString("utf8", 12, bodyEnd);
      out.push({ id, type, body });
      this.buf = this.buf.subarray(end);
    }
    return out;
  }
}

export interface SourceRconOptions {
  host: string;
  port: number;
  password: string;
  timeoutMs?: number;
  /** After a response packet, wait at most this long (capped at 400 ms) for more, for servers that don't echo the terminator. */
  quietMs?: number;
}

interface Pending {
  id: number;
  markerId: number;
  chunks: string[];
  size: number;
  resolve: (s: string) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
  quietTimer?: NodeJS.Timeout;
}

export class SourceRconClient implements RconClient {
  private socket: net.Socket | null = null;
  private decoder = new PacketDecoder();
  private nextId = 1;
  private authed = false;
  /** This server echoes the terminator, so a pause between packets doesn't mean the output is over. */
  private mirrors = false;
  private connecting: Promise<void> | null = null;
  private pending: Pending | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private authWaiter: { id: number; resolve: () => void; reject: (e: Error) => void } | null = null;
  private readonly timeoutMs: number;
  private readonly quietMs: number;

  constructor(private readonly opts: SourceRconOptions) {
    this.timeoutMs = opts.timeoutMs ?? 5000;
    this.quietMs = opts.quietMs ?? 1200;
  }

  get connected(): boolean {
    return this.authed && this.socket !== null && !this.socket.destroyed;
  }

  private takeId(): number {
    const id = this.nextId;
    this.nextId = this.nextId >= 0x7ffffff0 ? 1 : this.nextId + 1;
    return id;
  }

  connect(): Promise<void> {
    if (this.connected) return Promise.resolve();
    if (this.connecting) return this.connecting;
    this.connecting = this.doConnect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private doConnect(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const socket = net.createConnection({ host: this.opts.host, port: this.opts.port });
      this.socket = socket;
      this.decoder = new PacketDecoder();
      this.authed = false;
      this.mirrors = false;
      socket.setNoDelay(true);
      socket.setKeepAlive(true, 30_000);

      const fail = (err: Error) => {
        clearTimeout(timer);
        this.teardown(err);
        reject(err);
      };
      const timer = setTimeout(() => fail(new Error("RCON connection timed out")), this.timeoutMs);

      socket.once("error", fail);
      socket.on("data", (chunk) => this.onData(chunk));
      socket.on("close", () => this.teardown(new Error("RCON connection closed")));
      socket.once("connect", () => {
        const authId = this.takeId();
        this.authWaiter = {
          id: authId,
          resolve: () => {
            clearTimeout(timer);
            socket.off("error", fail);
            socket.on("error", (e) => this.teardown(e));
            this.authed = true;
            resolve();
          },
          reject: fail,
        };
        socket.write(encodePacket(authId, SERVERDATA_AUTH, this.opts.password));
      });
    });
  }

  private onData(chunk: Buffer): void {
    let packets: SourcePacket[];
    try {
      packets = this.decoder.push(chunk);
    } catch (e) {
      this.teardown(e as Error);
      return;
    }
    for (const p of packets) this.onPacket(p);
  }

  private onPacket(p: SourcePacket): void {
    if (this.authWaiter && p.type === SERVERDATA_AUTH_RESPONSE) {
      const w = this.authWaiter;
      this.authWaiter = null;
      if (p.id === -1) w.reject(new Error("RCON authentication failed: bad password"));
      else if (p.id === w.id) w.resolve();
      else w.reject(new Error("RCON authentication failed: unexpected response"));
      return;
    }
    const pend = this.pending;
    if (!pend) return;
    if (p.id === pend.markerId) {
      // The server mirrored our empty terminator: everything before it belongs to the command.
      this.mirrors = true;
      this.finish(pend.chunks.join(""));
      return;
    }
    if (p.id === pend.id && p.type === SERVERDATA_RESPONSE_VALUE) {
      pend.chunks.push(p.body);
      pend.size += p.body.length;
      if (pend.size > MAX_OUTPUT) {
        this.teardown(new Error("The server sent too much output"));
        return;
      }
      if (pend.quietTimer) clearTimeout(pend.quietTimer);
      if (!this.mirrors) pend.quietTimer = setTimeout(() => this.finish(pend.chunks.join("")), Math.min(this.quietMs, 400));
    }
  }

  private finish(output: string): void {
    const pend = this.pending;
    if (!pend) return;
    this.pending = null;
    clearTimeout(pend.timer);
    if (pend.quietTimer) clearTimeout(pend.quietTimer);
    pend.resolve(output);
  }

  private teardown(err: Error): void {
    const s = this.socket;
    this.socket = null;
    this.authed = false;
    if (s && !s.destroyed) s.destroy();
    if (this.authWaiter) {
      const w = this.authWaiter;
      this.authWaiter = null;
      w.reject(err);
    }
    if (this.pending) {
      const pend = this.pending;
      this.pending = null;
      clearTimeout(pend.timer);
      if (pend.quietTimer) clearTimeout(pend.quietTimer);
      pend.reject(err);
    }
  }

  /** Runs one command. Commands are serialised per connection. */
  exec(command: string): Promise<string> {
    if (Buffer.byteLength(command, "utf8") > MAX_COMMAND_BYTES) {
      return Promise.reject(new Error("Command too long"));
    }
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
      const id = this.takeId();
      const markerId = this.takeId();
      const pend: Pending = {
        id,
        markerId,
        chunks: [],
        size: 0,
        resolve,
        reject,
        timer: setTimeout(() => {
          if (this.pending !== pend) return;
          // Commands like "say" print nothing, but a working server still sends a packet back.
          // Total silence means it is frozen or gone: that is a failure, not an empty answer.
          if (!pend.chunks.length) this.teardown(new Error("No response from server (timeout)"));
          else this.finish(pend.chunks.join(""));
        }, this.timeoutMs),
      };
      this.pending = pend;
      socket.write(encodePacket(id, SERVERDATA_EXECCOMMAND, command));
      // Empty RESPONSE_VALUE: srcds echoes it after the full response, marking the end of multi-packet output.
      socket.write(encodePacket(markerId, SERVERDATA_RESPONSE_VALUE, ""));
    });
  }

  close(): void {
    this.teardown(new Error("RCON connection closed by client"));
  }
}
