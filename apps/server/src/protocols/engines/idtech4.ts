/**
 * id Tech 4 out-of-band protocol (UDP): Doom 3 and Quake 4. Binary, little-endian, NUL-terminated strings.
 *
 *   -> FF FF "getInfo" 00 <int32 challenge>
 *   <- FF FF "infoResponse" 00 <int32 challenge> <int32 protocol> { key 00 value 00 } 00 00
 *      { <byte client> <int16 ping> <int32 rate> name 00 [clan 00, Quake 4 only] } <byte 32> <int32 OS mask>
 *
 *   -> FF FF "rcon" 00 password 00 command 00
 *   <- FF FF "print" 00 <int32 opcode> text 00     (opcode 2: output, in one or more datagrams; 0: refusal)
 *
 * The server sends ids of its language file instead of text: 04846 no password set, 04847 wrong password,
 * 04848 command done without output. Quake 4 puts "1" in front of the shared ids. It runs exactly one command
 * per request (no ";"), turns "%" into "." and has no console command to ban.
 */
import { randomInt } from "node:crypto";
import type { A2SPlayer, Player } from "@rcon/shared";
import { blankInfo, blankPlayer, type ProtocolDriver, type ServerInfoResult } from "../types.js";
import { UdpRconClient, ask, outputLines, type UdpRconOptions } from "./quakeworld-udp.js";

const MAX_CLIENTS = 32;
const RCON_OUTPUT = 2;
const HEADER = Buffer.from([0xff, 0xff]);

export const id4Packet = (...parts: (string | number)[]): Buffer =>
  Buffer.concat([
    HEADER,
    ...parts.map((p) => {
      if (typeof p === "string") return Buffer.from(`${p}\0`, "ascii");
      const b = Buffer.alloc(4);
      b.writeInt32LE(p);
      return b;
    }),
  ]);

/** Colour codes: "^" and any character but a space. */
const clean = (s: string): string => s.replace(/\^[^\s]/g, "").replace(/[\x00-\x1f\x7f-\x9f]/g, "").trim();

/** Reads a datagram; anything past its end throws. */
class Reader {
  constructor(private readonly buf: Buffer, public pos = 0) {}
  get left(): number {
    return this.buf.length - this.pos;
  }
  private take(n: number): number {
    if (this.left < n) throw new Error("Malformed id Tech 4 reply");
    this.pos += n;
    return this.pos - n;
  }
  byte = (): number => this.buf.readUInt8(this.take(1));
  short = (): number => this.buf.readInt16LE(this.take(2));
  int = (): number => this.buf.readInt32LE(this.take(4));
  string(): string {
    const end = this.buf.indexOf(0, this.pos);
    if (end < 0) throw new Error("Malformed id Tech 4 reply");
    const s = this.buf.toString("latin1", this.pos, end);
    this.pos = end + 1;
    return s;
  }
}

/** Reader placed after the message name, or null when the datagram is something else. */
function open(msg: Buffer, name: string): Reader | null {
  if (msg.length < 3 || msg.readUInt16LE(0) !== 0xffff) return null;
  const r = new Reader(msg, 2);
  return msg.indexOf(0, 2) > 0 && r.string() === name ? r : null;
}

export interface Id4Info {
  protocol: string;
  vars: Record<string, string>;
  players: (A2SPlayer & { client: number; clan: string })[];
}

function readPlayers(r: Reader, withClan: boolean): Id4Info["players"] {
  const players: Id4Info["players"] = [];
  let last = -1;
  for (;;) {
    const client = r.byte();
    if (client === MAX_CLIENTS) break;
    // Clients come in slot order. Anything else means the layout is not the expected one.
    if (client > MAX_CLIENTS || client <= last) throw new Error("Malformed id Tech 4 player list");
    last = client;
    const ping = r.short();
    r.int(); // rate
    const name = clean(r.string());
    const clan = withClan ? clean(r.string()) : "";
    players.push({ client, name, clan, ping, score: 0, duration: 0 });
  }
  r.int(); // OS mask: also proves that the list ended where it should
  return players;
}

export function parseInfoResponse(msg: Buffer, challenge: number): Id4Info | null {
  const r = open(msg, "infoResponse");
  if (!r || r.int() !== challenge) return null;
  const protocol = r.int();
  const major = (protocol >>> 16) & 0x7fff;
  const vars: Record<string, string> = Object.create(null) as Record<string, string>;
  for (let key = r.string(); key !== ""; key = r.string()) vars[key.toLowerCase()] = r.string();
  r.string(); // second list of the dictionary, always empty here
  // Protocol 1.x is Doom 3, 2.x is Quake 4. Mods may differ, so the other layout is tried too.
  const start = r.pos;
  let players: Id4Info["players"];
  try {
    players = readPlayers(r, major === 2);
  } catch {
    players = readPlayers(new Reader(msg, start), major !== 2);
  }
  return { protocol: `${major}.${protocol & 0xffff}`, vars, players };
}

export async function queryIdTech4(target: { host: string; port: number; gameName: string; timeoutMs?: number }): Promise<ServerInfoResult> {
  const challenge = randomInt(1, 0x7fffffff);
  const { parts, ping } = await ask({
    host: target.host,
    port: target.port,
    packet: id4Packet("getInfo", challenge),
    read: (msg) => {
      const value = parseInfoResponse(msg, challenge);
      return value && { value, size: msg.length };
    },
    timeoutMs: target.timeoutMs ?? 2500,
    quietMs: 0,
    timeoutText: `${target.gameName} status query timed out`,
  });
  const { vars: v, players, protocol } = parts[0]!;
  return {
    ping,
    players: players.map(({ name, ping: p, score, duration }) => ({ name, ping: p, score, duration })),
    info: blankInfo({
      name: clean(v.si_name ?? ""),
      map: clean(v.si_map ?? ""),
      folder: clean(v.fs_game ?? ""),
      game: v.si_gametype ? `${target.gameName} (${clean(v.si_gametype)})` : target.gameName,
      players: players.length,
      maxPlayers: Number(v.si_maxplayers) || 0,
      visibility: v.si_usepass === "1" ? "private" : "public",
      version: clean(v.si_version ?? protocol).slice(0, 64),
    }),
  };
}

export class IdTech4RconClient extends UdpRconClient {
  constructor(opts: UdpRconOptions) {
    super(opts, 0);
    if (opts.password.includes("%")) throw new Error("The RCON password of this game may not contain %: the server reads it as a dot");
  }

  protected async run(command: string): Promise<string> {
    const parts = await this.request(id4Packet("rcon", this.opts.password, command), (msg) => {
      const r = open(msg, "print");
      if (!r) return null;
      const opcode = r.int();
      const text = r.string();
      if (opcode === RCON_OUTPUT) return { value: text, size: msg.length };
      if (/^#str_\d*4846$/.test(text)) throw new Error("RCON is disabled on this server (net_serverRemoteConsolePassword is not set)");
      // The only other refusal is a wrong password. Unknown texts count as one, so nothing retries.
      throw new Error("RCON authentication failed: the server refused the password");
    });
    return parts.filter((t) => !/^#str_\d*4848$/.test(t)).join("");
  }
}

/** Lines of `serverInfo`: "client  3: Name, ping = 45, rate = 16000". The number is the one `kick` takes. */
export function parseId4Clients(output: string): Player[] {
  const lines = outputLines(output);
  // Settings are printed too, always in quotes, so they can't look like a client.
  const clients = lines.filter((l) => /^client\s+\d+:/.test(l));
  if (!clients.length && !lines.some((l) => /^server '/.test(l))) throw new Error("Unexpected reply to serverInfo");
  return clients.map((line) => {
    const m = /^client\s+(\d+): (.*), ping = (-?\d+), rate = -?\d+/.exec(line);
    if (!m) throw new Error("Unexpected client line in serverInfo");
    const p = blankPlayer(clean(m[2]!));
    p.userId = Number(m[1]);
    p.ping = Number(m[3]);
    return p;
  });
}

export const idtech4Driver: ProtocolDriver = {
  batch: false,
  client: (t) => new IdTech4RconClient(t),
  query: (t) => queryIdTech4(t),
  players: async (exec) => parseId4Clients(await exec("serverInfo")),
};
