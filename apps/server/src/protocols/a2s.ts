/**
 * A2S server queries over UDP (no password needed).
 * Spec: https://developer.valvesoftware.com/wiki/Server_queries
 *
 * Since 2020 Source servers answer A2S_INFO with a challenge (0x41) first; we resend with it appended.
 * GoldSrc servers may answer with the obsolete 'm' format or the Source 'I' format.
 */
import dgram from "node:dgram";
import type { A2SInfo, A2SPlayer } from "@rcon/shared";
import { GoldSrcSplitAssembler, SourceSplitAssembler } from "./split.js";

const A2S_INFO = 0x54;
const A2S_PLAYER = 0x55;
const S2C_CHALLENGE = 0x41;
const S2A_INFO_SRC = 0x49;
const S2A_INFO_GOLDSRC = 0x6d;
const S2A_PLAYER = 0x44;

export interface QueryTarget {
  host: string;
  port: number;
  goldsrc: boolean;
  timeoutMs?: number;
}

export class BufferReader {
  offset = 0;
  constructor(private readonly buf: Buffer) {}

  get remaining(): number {
    return this.buf.length - this.offset;
  }
  byte(): number {
    this.need(1);
    return this.buf.readUInt8(this.offset++);
  }
  short(): number {
    this.need(2);
    const v = this.buf.readUInt16LE(this.offset);
    this.offset += 2;
    return v;
  }
  long(): number {
    this.need(4);
    const v = this.buf.readInt32LE(this.offset);
    this.offset += 4;
    return v;
  }
  float(): number {
    this.need(4);
    const v = this.buf.readFloatLE(this.offset);
    this.offset += 4;
    return v;
  }
  longlong(): bigint {
    this.need(8);
    const v = this.buf.readBigUInt64LE(this.offset);
    this.offset += 8;
    return v;
  }
  string(): string {
    const end = this.buf.indexOf(0, this.offset);
    if (end === -1) throw new Error("Unterminated string in A2S response");
    const s = this.buf.toString("utf8", this.offset, end);
    this.offset = end + 1;
    return s;
  }
  private need(n: number): void {
    if (this.offset + n > this.buf.length) throw new Error("Truncated A2S response");
  }
}

function packet(type: number, body: Buffer, challenge?: Buffer): Buffer {
  return Buffer.concat([Buffer.from([0xff, 0xff, 0xff, 0xff, type]), body, challenge ?? Buffer.alloc(0)]);
}

/** One request/response exchange; transparently answers the challenge once. */
async function exchange(
  target: QueryTarget,
  build: (challenge?: Buffer) => Buffer,
  accept: number[],
): Promise<{ payload: Buffer; rtt: number }> {
  const sock = dgram.createSocket(target.host.includes(":") ? "udp6" : "udp4");
  const assembler = target.goldsrc ? new GoldSrcSplitAssembler() : new SourceSplitAssembler();
  const timeoutMs = target.timeoutMs ?? 2500;
  try {
    return await new Promise((resolve, reject) => {
      let sentAt = 0;
      let attempts = 0;
      const timer = setTimeout(() => reject(new Error("A2S query timed out")), timeoutMs);
      const send = (buf: Buffer) => {
        sentAt = performance.now();
        sock.send(buf, target.port, target.host, (err) => {
          if (err) {
            clearTimeout(timer);
            reject(err);
          }
        });
      };
      sock.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      sock.on("message", (msg) => {
        let whole: Buffer | null;
        try {
          whole = assembler.push(msg);
        } catch (e) {
          clearTimeout(timer);
          reject(e as Error);
          return;
        }
        if (!whole || whole.length < 5 || whole.readInt32LE(0) !== -1) return;
        const type = whole[4]!;
        if (type === S2C_CHALLENGE && whole.length >= 9 && attempts < 3) {
          attempts++;
          send(build(whole.subarray(5, 9)));
          return;
        }
        if (accept.includes(type)) {
          clearTimeout(timer);
          resolve({ payload: whole.subarray(4), rtt: Math.round(performance.now() - sentAt) });
        }
      });
      send(build());
    });
  } finally {
    sock.close();
  }
}

export function parseInfo(payload: Buffer): A2SInfo {
  const r = new BufferReader(payload);
  const type = r.byte();
  if (type === S2A_INFO_GOLDSRC) {
    r.string(); // address
    const name = r.string();
    const map = r.string();
    const folder = r.string();
    const game = r.string();
    const players = r.byte();
    const maxPlayers = r.byte();
    r.byte(); // protocol
    const serverType = String.fromCharCode(r.byte());
    const environment = String.fromCharCode(r.byte());
    const visibility = r.byte() ? "private" : "public";
    const mod = r.byte();
    if (mod === 1) {
      r.string();
      r.string();
      r.byte();
      r.long();
      r.long();
      r.byte();
      r.byte();
    }
    const vac = r.byte() === 1;
    const bots = r.remaining > 0 ? r.byte() : 0;
    return { name, map, folder, game, players, maxPlayers, bots, serverType, environment, visibility, vac, version: "" };
  }
  if (type !== S2A_INFO_SRC) throw new Error(`Unexpected A2S_INFO reply type 0x${type.toString(16)}`);
  r.byte(); // protocol
  const name = r.string();
  const map = r.string();
  const folder = r.string();
  const game = r.string();
  const appId = r.short();
  const players = r.byte();
  const maxPlayers = r.byte();
  const bots = r.byte();
  const serverType = String.fromCharCode(r.byte());
  const environment = String.fromCharCode(r.byte());
  const visibility = r.byte() ? "private" : "public";
  const vac = r.byte() === 1;
  const version = r.string();
  const info: A2SInfo = { name, map, folder, game, players, maxPlayers, bots, serverType, environment, visibility, vac, version, appId };
  if (r.remaining > 0) {
    const edf = r.byte();
    if (edf & 0x80) info.gamePort = r.short();
    if (edf & 0x10) r.longlong();
    if (edf & 0x40) {
      r.short();
      r.string();
    }
    if (edf & 0x20) info.keywords = r.string();
  }
  return info;
}

export function parsePlayers(payload: Buffer): A2SPlayer[] {
  const r = new BufferReader(payload);
  const type = r.byte();
  if (type !== S2A_PLAYER) throw new Error(`Unexpected A2S_PLAYER reply type 0x${type.toString(16)}`);
  const count = r.byte();
  const players: A2SPlayer[] = [];
  for (let i = 0; i < count && r.remaining > 0; i++) {
    r.byte(); // index
    const name = r.string();
    const score = r.long();
    const duration = r.float();
    players.push({ name, score, duration: Math.round(duration) });
  }
  return players;
}

export async function queryInfo(target: QueryTarget): Promise<{ info: A2SInfo; ping: number }> {
  const body = Buffer.from("Source Engine Query\0", "latin1");
  const { payload, rtt } = await exchange(target, (c) => packet(A2S_INFO, body, c), [S2A_INFO_SRC, S2A_INFO_GOLDSRC]);
  return { info: parseInfo(payload), ping: rtt };
}

export async function queryPlayers(target: QueryTarget): Promise<A2SPlayer[]> {
  const initial = Buffer.from([0xff, 0xff, 0xff, 0xff]);
  const { payload } = await exchange(
    target,
    (c) => packet(A2S_PLAYER, Buffer.alloc(0), c ?? initial),
    [S2A_PLAYER],
  );
  return parsePlayers(payload);
}
