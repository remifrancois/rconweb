/**
 * Medal of Honor: Allied Assault (UDP, id Tech 3), with its expansions and OpenMoHAA.
 *
 * Same out-of-band messages as Quake III with one more byte after the header: 02 from a client, 01 from the server.
 *
 *   -> FF FF FF FF 02 "getstatus\n"
 *   <- FF FF FF FF 01 "statusResponse\n\key\value...\n" { <ping> "<name>" "\n" }      (no score)
 *   -> FF FF FF FF 02 "rcon <password> <command>"
 *   <- FF FF FF FF 01 "print\n<text>"      (one or more datagrams, no end marker)
 *
 * The GameSpy query answers on its own port (net_gamespy_port, 12300 by default: the game port + 97) and has the
 * scores. It is optional: getstatus is on the game port itself.
 */
import type { A2SPlayer, BanEntry, Player } from "@rcon/shared";
import { queryGameSpy } from "../gamespy.js";
import { parseStatusResponse, q3ToInfo, stripQ3Colors } from "../q3.js";
import { blankPlayer, type ProtocolDriver, type ServerInfoResult } from "../types.js";
import { UdpRconClient, ask, assertIpRange, assertOneWord, isIpv4, outputLines, type UdpRconOptions } from "./quakeworld-udp.js";

const TO_SERVER = Buffer.from([0xff, 0xff, 0xff, 0xff, 0x02]);
const GAMESPY_OFFSET = 97;
const packet = (text: string) => Buffer.concat([TO_SERVER, Buffer.from(text, "ascii")]);

/** Text after the header and the direction byte. Names are in a Windows code page, close to latin1. */
function readOob(msg: Buffer, name: string): { value: string; size: number } | null {
  if (msg.length < 5 || msg.readInt32LE(0) !== -1) return null;
  const text = msg.toString("latin1", msg[4] === 1 ? 5 : 4).replace(/\0[\s\S]*$/, "");
  return text.startsWith(`${name}\n`) ? { value: text, size: msg.length } : null;
}

const cleanName = (s: string): string => stripQ3Colors(s).replace(/[\x00-\x1f\x7f-\x9f]/g, "").trim();

export function parseMohPlayers(text: string): A2SPlayer[] {
  const players: A2SPlayer[] = [];
  for (const line of text.split("\n", 400).slice(2)) {
    const m = line.length > 512 ? null : /^(-?\d+) "(.*)"\s*$/.exec(line);
    if (m) players.push({ name: cleanName(m[2]!), score: 0, duration: 0, ping: Number(m[1]) });
  }
  return players;
}

export interface MohQueryTarget {
  host: string;
  port: number;
  gameName: string;
  timeoutMs?: number;
  gameSpyPort?: number;
  /** How long to wait for the GameSpy scores once the game port answered. */
  graceMs?: number;
}

export async function queryMoh(t: MohQueryTarget): Promise<ServerInfoResult> {
  const timeoutMs = t.timeoutMs ?? 2500;
  const gameSpyPort = t.gameSpyPort ?? t.port + GAMESPY_OFFSET;
  const gameSpy: Promise<ServerInfoResult | null> =
    gameSpyPort > 65535
      ? Promise.resolve(null)
      : queryGameSpy({ host: t.host, port: gameSpyPort, gameName: t.gameName, timeoutMs })
          // The port is fixed by default, so it may belong to another server of the same machine.
          .then((r) => (r.info.gamePort === undefined || r.info.gamePort === t.port ? r : null))
          .catch(() => null);
  let status: { text: string; ping: number };
  try {
    const r = await ask({ host: t.host, port: t.port, packet: packet("getstatus\n"), read: (m) => readOob(m, "statusResponse"), timeoutMs, quietMs: 0, timeoutText: "Medal of Honor status query timed out" });
    status = { text: r.parts[0]!, ping: r.ping };
  } catch (e) {
    const fallback = await gameSpy;
    if (fallback) return { ...fallback, players: fallback.players?.map((p) => ({ ...p, name: cleanName(p.name) })) };
    throw e;
  }
  const { vars } = parseStatusResponse(status.text);
  const players = parseMohPlayers(status.text);
  const info = q3ToInfo({ vars, players: [] }, { game: t.gameName });
  info.players = players.length;
  info.version = info.version.slice(0, 64);
  if (vars.g_gametypestring) info.game = `${t.gameName} (${vars.g_gametypestring})`;

  let grace: NodeJS.Timeout | undefined;
  const scores = await Promise.race([gameSpy, new Promise<null>((r) => (grace = setTimeout(() => r(null), t.graceMs ?? 300)))]);
  clearTimeout(grace);
  const byName = new Map((scores?.players ?? []).map((p) => [cleanName(p.name), p.score]));
  for (const p of players) p.score = byName.get(p.name) ?? 0;
  return { info, ping: status.ping, players };
}

export class MohRconClient extends UdpRconClient {
  constructor(opts: UdpRconOptions) {
    // Servers of this family ignore requests that come within half a second, or more than 10 in a row.
    super(opts, 550);
    assertOneWord(opts.password);
  }

  protected async run(command: string): Promise<string> {
    const ban = /^banaddr (\S+) minutes=(\d+)( ".*")?$/i.exec(command);
    if (!ban) return this.send(command);
    if (Number(ban[2]) !== 0) throw new Error("This server only has permanent bans: use 0 minutes");
    const out = await this.send(`banaddr ${ban[1]}${ban[3] ?? ""}`);
    if (/^Error: /m.test(out)) throw new Error(`The server refused the ban: ${out.trim().slice(0, 200)}`);
    if (!/^Added ban/m.test(out)) throw new Error("This server has no ban command (only OpenMoHAA does)");
    return out;
  }

  private async send(command: string): Promise<string> {
    const parts = await this.request(packet(`rcon ${this.opts.password} ${command}\n`), (m) => readOob(m, "print"));
    const out = parts.map((t) => t.slice("print\n".length)).join("");
    // The whole answer, not a part of it: a player may be called "Bad rconpassword".
    if (/^\s*bad rcon_?password\.?\s*$/i.test(out)) throw new Error("RCON authentication failed: bad password");
    if (/^\s*no rconpassword set[^\n]*\s*$/i.test(out)) throw new Error("RCON is disabled on this server (rconpassword is not set)");
    return out;
  }
}

/** OpenMoHAA `listbans`: "Ban #1: 192.0.2.7/32 - Reason: text". Exceptions are listed too and left out. */
export function parseMohBans(output: string): BanEntry[] {
  const bans: BanEntry[] = [];
  for (const line of outputLines(output)) {
    const m = /^Ban #\d+: (\d+\.\d+\.\d+\.\d+)(?::\d+)?\/(\d+)(?: |$)/.exec(line);
    if (m) bans.push({ kind: "ip", value: m[2] === "32" ? m[1]! : `${m[1]}/${m[2]}`, minutes: null });
  }
  return bans;
}

/**
 * `status`, the table of Quake III: "  0     5   32 Name                  0 192.0.2.5:12203         1234 25000".
 * Names may hold spaces and numbers, so the four columns after the name are read from the right.
 */
export function parseMohStatus(output: string): Player[] {
  const players: Player[] = [];
  for (const line of outputLines(output)) {
    const m = /^\s*(\d+)\s+(-?\d+)\s+(\d+|CNCT|ZMBI)\s(.*)$/.exec(line);
    const tail = m?.[4]!.trimEnd().split(/\s+/).slice(-4);
    if (!m || tail?.length !== 4 || !/^-?\d+$/.test(tail[0]!) || !/^-?\d+$/.test(tail[2]!) || !/^\d+$/.test(tail[3]!)) continue;
    let name = m[4]!.trimEnd();
    for (const word of [...tail].reverse()) name = name.slice(0, name.length - word.length).trimEnd();
    const p = blankPlayer(cleanName(name));
    const address = tail[1]!;
    const ip = address.replace(/:\d+$/, "");
    p.userId = Number(m[1]);
    p.score = Number(m[2]);
    p.bot = address === "bot";
    if (/^\d/.test(m[3]!)) p.ping = p.bot ? null : Number(m[3]);
    else p.state = m[3] === "CNCT" ? "connecting" : "zombie";
    p.ip = isIpv4(ip) ? ip : null;
    players.push(p);
  }
  return players;
}

export const mohDriver: ProtocolDriver = {
  batch: false,
  client: (t) => new MohRconClient(t),
  query: (t) => queryMoh(t),
  players: async (exec) => parseMohStatus(await exec("status")),
  bans: async (exec) => parseMohBans(await exec("listbans")),
  unban: (_kind, value) => [`bandel ${assertIpRange(value)}`],
};
