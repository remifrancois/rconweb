/**
 * QuakeWorld out-of-band protocol (UDP): qwsv, MVDSV, FTE.
 *
 *   -> FF FF FF FF "status\n"
 *   <- FF FF FF FF "n" "\key\value\key\value\n" { <userid> <frags> <minutes> <ping> "<name>" "<skin>" <top> <bottom> "\n" }
 *
 *   -> FF FF FF FF "rcon <password> <command>"
 *   <- FF FF FF FF "n" <text> 00       (one or more datagrams, no end marker)
 *
 * MVDSV and FTE can hash the password (sv_crypt_rcon, on by default in MVDSV). The password word is then
 *   HEX(SHA1("rcon " password time " " arg " " arg " ")) time
 * with `time` = the Unix time, low byte first, in hex. The plain and hashed forms are refused with the same message,
 * so the form is chosen from the software name in the public status and never tried in turn: a second try would be
 * a second login, and would put in clear a password the server wanted hashed.
 *
 * The server drops the quotes of an rcon line and never splits it on ";".
 */
import { createHash } from "node:crypto";
import type { A2SPlayer, BanEntry, Player } from "@rcon/shared";
import { blankInfo, blankPlayer, type ProtocolDriver, type ServerInfoResult } from "../types.js";
import { UdpRconClient, ask, assertIpRange, assertOneWord, isIpv4, outputLines, type UdpRconOptions } from "./quakeworld-udp.js";

const OOB = Buffer.from([0xff, 0xff, 0xff, 0xff]);
const oob = (text: string) => Buffer.concat([OOB, Buffer.from(text, "ascii")]);

/** Codes below 32: brackets, digits, dots and arrows drawn by the Quake font. */
const LOW: Record<number, string> = { 5: ".", 9: " ", 13: ">", 14: ".", 15: ".", 16: "[", 17: "]", 28: ".", 29: "<", 30: "=", 31: ">" };

/** Readable text for one byte of the Quake font. The high bit only changes the colour. */
function qwChar(code: number): string {
  if (code === 10) return "\n";
  if (code === 13) return "";
  if (code >= 128 && code <= 130) return "(=)"[code - 128]!;
  const c = code & 0x7f;
  if (c === 127) return "<";
  if (c >= 32) return String.fromCharCode(c);
  if (c >= 18 && c <= 27) return String.fromCharCode(c + 30);
  return LOW[c] ?? "#";
}

/** `raw` holds one character per byte (latin1). */
export const decodeQw = (raw: string): string => Array.from(raw, (c) => qwChar(c.charCodeAt(0))).join("");

/** Body of a QuakeWorld print datagram, one character per byte, or null for anything else. */
function readPrint(msg: Buffer): { value: string; size: number } | null {
  if (msg.length < 5 || msg.readInt32LE(0) !== -1 || msg[4] !== 0x6e) return null;
  const end = msg.indexOf(0, 5);
  return { value: msg.toString("latin1", 5, end < 0 ? msg.length : end), size: msg.length };
}

/** Sent to a banned address instead of any answer. */
const BANNED = /^\s*banned\.\s*$/i;

export interface QwStatus {
  vars: Record<string, string>;
  players: A2SPlayer[];
}

export function parseQwStatus(raw: string): QwStatus {
  const [info = "", ...lines] = raw.replace(/^\n+/, "").split("\n", 400);
  if (BANNED.test(raw)) throw new Error("The panel's address is banned from RCON and queries on this server");
  if (!info.startsWith("\\")) throw new Error("Unexpected reply to the QuakeWorld status query");
  const vars: Record<string, string> = Object.create(null) as Record<string, string>;
  const parts = info.split("\\");
  for (let i = 1; i + 1 < parts.length; i += 2) vars[decodeQw(parts[i]!).toLowerCase()] = decodeQw(parts[i + 1]!);
  const players: A2SPlayer[] = [];
  for (const line of lines) {
    // Spectators, when a server lists them, have "S" or -9999 as frags.
    const m = line.length > 512 ? null : /^\d+ (-?\d+) (-?\d+) (-?\d+) "(.*)" "[^"]*" -?\d+ -?\d+(?: |$)/.exec(line);
    if (!m || m[1] === "-9999") continue;
    players.push({ name: decodeQw(m[4]!).trim(), score: Number(m[1]), duration: Math.max(0, Number(m[2])) * 60, ping: Number(m[3]) });
  }
  return { vars, players };
}

async function askStatus(o: { host: string; port: number; timeoutMs: number; signal?: AbortSignal }): Promise<QwStatus & { ping: number }> {
  const r = await ask({ ...o, packet: oob("status\n"), read: readPrint, quietMs: 0, timeoutText: "QuakeWorld status query timed out" });
  return { ...parseQwStatus(r.parts[0]!), ping: r.ping };
}

export async function queryQuakeWorld(target: { host: string; port: number; gameName: string; timeoutMs?: number }): Promise<ServerInfoResult> {
  const { vars: v, players, ping } = await askStatus({ host: target.host, port: target.port, timeoutMs: target.timeoutMs ?? 2500 });
  const mod = v["*gamedir"] ?? "";
  return {
    ping,
    players,
    info: blankInfo({
      name: (v.hostname ?? "").trim(),
      map: v.map ?? "",
      folder: mod || "qw",
      game: mod && mod !== "qw" ? `${target.gameName} (${mod})` : target.gameName,
      players: players.length,
      maxPlayers: Number(v.maxclients) || 0,
      // Bit 1: password to play. Bit 2: password to watch.
      visibility: Number(v.needpass) & 1 ? "private" : "public",
      version: (v["*version"] ?? "").slice(0, 64),
    }),
  };
}

/** Splits a line the way the server does: quotes group words, and a word starting with // ends the line. */
export function qwWords(line: string): string[] {
  const words: string[] = [];
  const re = /\s*(?:"([^"]*)"?|([^\s]+))/y;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m[2]?.startsWith("//")) break;
    words.push(m[1] ?? m[2]!);
  }
  return words;
}

/** The word sent instead of the password when the server wants it hashed. */
export function hashedPassword(password: string, command: string, unixTime: number): string {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(Math.floor(unixTime)));
  const time = bytes.toString("hex").toUpperCase();
  const args = qwWords(command).map((w) => `${w} `).join("");
  return createHash("sha1").update(`rcon ${password}${time} ${args}`, "ascii").digest("hex").toUpperCase() + time;
}

/** Software that knows sv_crypt_rcon and timed address bans. */
const isModern = (version: string): boolean => /^(MVDSV|EZQUAKE|FTE)/i.test(version);

export class QuakeWorldRconClient extends UdpRconClient {
  private version: string | null = null;

  constructor(opts: UdpRconOptions & { now?: () => number }) {
    // MVDSV refuses, as a bad password, more than 10 requests a second, and counts each command twice.
    super(opts, 250);
    this.now = opts.now ?? Date.now;
  }
  private readonly now: () => number;

  protected async run(command: string): Promise<string> {
    if (this.version === null) {
      const [raw] = await this.request(oob("status\n"), readPrint, 0);
      this.version = parseQwStatus(raw!).vars["*version"] ?? "";
    }
    const modern = isModern(this.version);
    if (!modern) assertOneWord(this.opts.password);
    const line = this.banLine(command, modern);
    const words = qwWords(line).length;
    if (!words) throw new Error("Empty command");
    if (words > 70) throw new Error("Command has too many words");
    const secret = modern ? hashedPassword(this.opts.password, line, this.now() / 1000) : this.opts.password;
    const out = decodeQw((await this.request(oob(`rcon ${secret} ${line}\n`), readPrint)).join(""));
    // The whole answer, not a part of it: a player may be called "Bad rcon_password".
    if (/^\s*bad rcon_?password\.?\s*$/i.test(out)) {
      throw new Error(`RCON authentication failed: bad password${modern ? " (this server must have sv_crypt_rcon 1 and a clock within a minute of the panel's)" : ""}`);
    }
    if (BANNED.test(out)) throw new Error("The panel's address is banned from RCON on this server");
    return out;
  }

  /** "+0" would end at once, and the original server ignores the duration: neither is what the admin asked for. */
  private banLine(command: string, modern: boolean): string {
    const m = /^addip (\S+) ban \+(\d+)$/i.exec(command);
    if (!m) return command;
    if (Number(m[2]) === 0) return `addip ${m[1]}`;
    if (!modern) throw new Error("This QuakeWorld server only has permanent bans: use 0 minutes");
    return command;
  }
}

/** Runs of spaces become one, so the patterns below have nothing to try twice on hostile padding. */
const columns = (output: string): string[] => outputLines(output).map((l) => l.replace(/[ \t]+/g, " "));

/**
 * Players of the remote `status`, two or three lines each. MVDSV:
 *   "name               ping frags   id" then "<name> <ping> <frags> <id>  (s)" and "<address>"
 * qwsv and FTE:
 *   "name               userid frags" then "<name> <id> <frags> (s)" and "  <address> <rate> <ping> <drop>"
 */
export function parseQwPlayers(output: string): Player[] {
  const lines = columns(output);
  const start = lines.findIndex((l) => /^-{4,}|^\s+-{4,}/.test(l));
  if (start < 0) return [];
  const mvdsv = lines.slice(0, start).some((l) => /^name\s+ping\s+frags\s+id/.test(l));
  const players: Player[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const m = (mvdsv ? /^(.*\S)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s*(\(s\))?\s*$/ : /^(.*\S)\s+(\d+)\s+(-?\d+)\s*(\(s\))?\s*$/).exec(lines[i]!);
    if (!m) continue;
    const p = blankPlayer(m[1]!.trim());
    const spectator = m[mvdsv ? 5 : 4] !== undefined;
    p.userId = Number(m[mvdsv ? 4 : 2]);
    p.score = spectator ? null : Number(m[3]);
    if (mvdsv) p.ping = Number(m[2]);
    // The line after a name is always the address.
    const [address = "", ...rest] = (lines[++i] ?? "").trim().split(/\s+/);
    const ip = /^[\d.]+/.exec(address)?.[0] ?? "";
    p.ip = isIpv4(ip) ? ip : null;
    p.bot = address === "bot";
    if (!mvdsv && rest.length >= 3) p.ping = Number(rest[1]) || 0;
    // Alone on its line in MVDSV, after the address and the optional real address; at the end of it elsewhere.
    const after = [lines[i + 1], isIpv4(lines[i + 1]?.trim() ?? "") ? lines[i + 2] : ""].map((l) => l?.trim());
    const waiting = mvdsv ? after.find((l) => l === "CONNECTING" || l === "ZOMBIE") : /(CONNECTING|ZOMBIE)$/.exec(lines[i]?.trim() ?? "")?.[1];
    p.state = waiting?.toLowerCase() ?? (spectator ? "spectator" : null);
    players.push(p);
  }
  return players;
}

/** `listip`: "192.  0.  2.  7 |  ban | 540 s" (MVDSV), "192.  0.  2.  7" (qwsv), "192.0.2.7 ban +9:00" (FTE). */
export function parseQwBans(output: string): BanEntry[] {
  const bans: BanEntry[] = [];
  for (const line of columns(output)) {
    const m = /^\s*(\d+)\.\s*(\d+)\.\s*(\d+)\.\s*(\d+)(\/\d+)?(?:\s*\|?\s*([\w,]+))?(?:\s*\|\s*(-?\d+) s|\s+\+(\d+):(\d+))?\s*$/.exec(line);
    if (!m) continue;
    const value = m.slice(1, 5).join(".") + (m[5] ?? "");
    if (m[6] && !m[6].split(",").includes("ban")) continue;
    const seconds = m[7] !== undefined ? Number(m[7]) : m[8] !== undefined ? Number(m[8]) * 60 + Number(m[9]) : null;
    if (seconds !== null && seconds <= 0) continue;
    bans.push({ kind: "ip", value, minutes: seconds === null ? null : Math.ceil(seconds / 60) });
  }
  return bans;
}

export const quakeworldDriver: ProtocolDriver = {
  batch: false,
  client: (t) => new QuakeWorldRconClient(t),
  query: (t) => queryQuakeWorld(t),
  players: async (exec) => parseQwPlayers(await exec("status")),
  bans: async (exec) => parseQwBans(await exec("listip")),
  unban: (_kind, value) => [`removeip ${assertIpRange(value)}`, "writeip"],
};
