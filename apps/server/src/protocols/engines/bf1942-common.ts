/** What the two Refractor games (Battlefield 1942 and Battlefield 2) have in common: player and ban lists, bans, chat, text. */
import type { BanEntry, Player } from "@rcon/shared";
import { blankPlayer } from "../types.js";

/** Lines longer than this are not something these games print. */
const MAX_LINE = 1024;
const MAX_ROWS = 4096;

const utf8 = new TextDecoder("utf-8", { fatal: true });

/** These games send names and chat in the byte set of their time; mods and tools send UTF-8. */
export function decodeText(buf: Buffer): string {
  try {
    return utf8.decode(buf);
  } catch {
    return buf.toString("latin1");
  }
}

export const hasControlChars = (s: string): boolean => /[\u0000-\u001f\u007f]/.test(s);
export const cleanLine = (s: string, max: number): string => s.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);

export const linesOf = (text: string): string[] => text.split(/\r?\n|\r/, MAX_ROWS).filter((l) => l.length <= MAX_LINE);

export const isKeyHash = (v: string): boolean => /^[0-9a-f]{32}$/i.test(v);
export const isIpv4 = (v: string): boolean => /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(v);

const REMOTE = " is remote";
const LOCAL = " is local";
const BOT = /(?: is an AI bot\.?| ?\[is ai\])\s*$/i;

/**
 * `game.listPlayers` (Battlefield 1942) and `admin.listPlayers` (Battlefield 2):
 *   "Id:0 - Name is remote ip: 192.0.2.5:14567 hash:0123..."
 *   "Id:1 - Name is local. is an AI bot."
 *   "Id:  2 - Name is remote ip: 192.0.2.6:1234" and the hash on the next line, "CD-key hash: 0123..."
 * Players choose their names, so the line is read from its end: only the last " is remote" is the server's.
 */
export function parseRefractorPlayers(output: string): Player[] {
  const out: Player[] = [];
  let last: Player | null = null;
  for (const line of linesOf(output)) {
    const head = /^\s*Id:\s*(\d{1,6})\s(?:\s*-\s)?/i.exec(line);
    if (!head) {
      const hash = /^\s*(?:CD-?key )?hash:\s*(\w{32})\s*$/i.exec(line)?.[1];
      if (hash && last && isKeyHash(hash)) last.steamId = hash;
      last = null;
      continue;
    }
    last = null;
    let rest = line.slice(head[0].length);
    const bot = BOT.test(rest);
    if (bot) rest = rest.replace(BOT, "");
    const at = Math.max(rest.lastIndexOf(REMOTE), rest.lastIndexOf(LOCAL));
    if (at < 0 && !bot) continue;
    const name = (at < 0 ? rest : rest.slice(0, at)).trim();
    const tail = at < 0 ? "" : rest.slice(at);
    const p = blankPlayer(cleanLine(name, 64));
    p.userId = Number(head[1]);
    p.bot = bot;
    const ip = /\bip:\s*([\d.]{7,15})(?::\d+)?(?:\s|$)/i.exec(tail)?.[1];
    if (ip && isIpv4(ip)) p.ip = ip;
    const hash = /\bhash:\s*(\w{32})\s*$/i.exec(tail)?.[1];
    if (hash && isKeyHash(hash)) p.steamId = hash;
    out.push(p);
    last = p;
  }
  return out;
}

/**
 * `admin.listBannedAddresses` and `admin.listBannedKeys`: "IP: 192.0.2.7 Time Left: 3600", "Key: <hash> Perm",
 * "IP: 192.0.2.7 :1104537600" (an end date), "... Round" (until the map ends, shown as 0 minutes).
 */
export function parseRefractorBans(output: string, now = Date.now()): BanEntry[] {
  const out: BanEntry[] = [];
  for (const line of linesOf(output)) {
    const m = /^\s*(IP|Key):\s*(\S{1,64})(?:\s+(\S.*))?$/i.exec(line);
    if (!m) continue;
    const kind = m[1]!.toLowerCase() === "ip" ? "ip" : "id";
    const value = m[2]!;
    if (kind === "ip" ? !isIpv4(value) : !isKeyHash(value)) continue;
    const period = (m[3] ?? "perm").trim();
    let minutes: number | null = null;
    const n = /^(?:Time Left:\s*)?(:?)(\d{1,12})\b/i.exec(period);
    if (/^round\b/i.test(period)) minutes = 0;
    else if (n) {
      const time = Number(n[2]);
      const seconds = n[1] || time > 1_000_000_000 ? time - now / 1000 : time;
      minutes = Math.max(0, Math.ceil(seconds / 60));
    }
    out.push({ kind, value, minutes });
  }
  return out;
}

const BAN = /^((?:exec\s+)?admin\.(?:banPlayer|banPlayerKey|addAddressToBanList|addKeyToBanList)\s+\S+)\s+0+\s*$/i;

/**
 * A ban for "0" seconds is over at once: these servers call a ban without end "perm".
 * The panel writes 0 for a permanent ban, so that one value is translated here.
 */
export const permanentBan = (command: string): string => command.replace(BAN, "$1 perm");

export function refractorUnban(prefix: string, kind: BanEntry["kind"], value: string): string[] {
  if (kind === "ip" ? !isIpv4(value) : !isKeyHash(value)) {
    throw Object.assign(new Error(kind === "ip" ? "Invalid IP address" : "Invalid CD key hash"), { statusCode: 400 });
  }
  return [`${prefix}admin.${kind === "ip" ? "removeAddressFromBanList" : "removeKeyFromBanList"} ${value}`];
}

/**
 * The game cuts (or, worse, mishandles) a long chat line, so `game.sayAll "<long text>"` becomes several
 * of at most `max` bytes. Other commands come back unchanged.
 */
export function splitSay(command: string, max: number): string[] {
  const m = /^((?:exec\s+)?game\.sayAll\s+)"([^"]*)"\s*$/i.exec(command);
  if (!m || Buffer.byteLength(m[2]!, "utf8") <= max) return [command];
  const parts: string[] = [];
  let part = "";
  for (const word of m[2]!.split(" ")) {
    const joined = part ? `${part} ${word}` : word;
    if (Buffer.byteLength(joined, "utf8") <= max) {
      part = joined;
      continue;
    }
    if (part) parts.push(part);
    part = "";
    for (const ch of word) {
      if (Buffer.byteLength(part + ch, "utf8") > max) {
        parts.push(part);
        part = "";
      }
      part += ch;
    }
  }
  if (part) parts.push(part);
  return parts.map((p) => `${m[1]}"${p}"`);
}

export interface RotationEntry {
  index: number;
  map: string;
  mode: string;
  /** Battlefield 1942 only. */
  mod: string;
}

/** `game.listMaps` ("Map:0 'berlin' Mod:bf1942 GPM:GPM_CQ") and `mapList.list` ('0: "strike_at_karkand" gpm_cq 16'). */
export function parseRotation(output: string): RotationEntry[] {
  const out: RotationEntry[] = [];
  for (const line of linesOf(output)) {
    const old = /^\s*Map:\s*(\d{1,6})\s+'?([A-Za-z0-9_.\-]{1,96})'?\s+Mod:\s*([A-Za-z0-9_.\-]{0,64})\s+GPM:\s*(\w{1,32})/i.exec(line);
    if (old) {
      out.push({ index: Number(old[1]), map: old[2]!, mod: old[3]!, mode: old[4]! });
      continue;
    }
    const m = /^\s*(\d{1,6}):\s*"?([A-Za-z0-9_.\-]{1,96})"?(?:\s+(\w{1,32}))?/.exec(line);
    if (m) out.push({ index: Number(m[1]), map: m[2]!, mode: m[3] ?? "", mod: "" });
  }
  return out;
}

export const sameMap = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Map names of a rotation, each once, in order. */
export function rotationMaps(entries: RotationEntry[], more: string[] = []): string[] {
  const seen = new Map<string, string>();
  for (const m of [...entries.map((e) => e.map), ...more]) if (!seen.has(m.toLowerCase())) seen.set(m.toLowerCase(), m);
  return [...seen.values()];
}
