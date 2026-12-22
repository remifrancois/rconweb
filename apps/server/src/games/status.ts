import type { Player } from "@rcon/shared";

export interface ParsedStatus {
  hostname: string | null;
  map: string | null;
  players: Player[];
}

const blank = (name: string): Player => ({
  userId: null,
  name,
  steamId: null,
  ip: null,
  ping: null,
  time: null,
  score: null,
  bot: false,
  state: null,
});

const stripPort = (adr: string | undefined): string | null => {
  if (!adr || adr === "loopback" || !/\d/.test(adr)) return adr === "loopback" ? "loopback" : null;
  const i = adr.lastIndexOf(":");
  return i > 0 ? adr.slice(0, i) : adr;
};

const num = (s: string | undefined): number | null => {
  if (s === undefined) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const isSteamId = (s: string) => /^(STEAM_\d:\d:\d+|\[U:\d:\d+\]|\d{17})$/.test(s);
const isTime = (s: string) => /^\d{1,2}:\d{2}(:\d{2})?$/.test(s);

/**
 * Parses the output of the `status` command for CS 1.6, CS:Source/CS:GO and CS2.
 * The formats differ a lot, so each player line is tried against every known layout.
 */
export function parseStatus(output: string): ParsedStatus {
  const lines = output.split(/\r?\n/);
  let hostname: string | null = null;
  let map: string | null = null;
  const players: Player[] = [];
  let inCs2Players = false;

  for (const raw of lines) {
    const line = raw.trimEnd();

    const host = /^\s*hostname\s*:\s*(.+)$/.exec(line);
    if (host?.[1]) hostname = host[1].trim();
    const mapLine = /^\s*map\s*:\s*(\S+)/.exec(line);
    if (mapLine?.[1]) map = mapLine[1];
    // CS2: "loaded spawngroup(  1)  : SV:  [1: de_dust2 | main lump | mapload]"
    const spawn = /\[\d+:\s*([\w\-./]+)\s*\|\s*main lump/.exec(line);
    if (spawn?.[1]) map = spawn[1];

    if (/^-+players-+$/.test(line.trim())) {
      inCs2Players = true;
      continue;
    }
    if (line.trim() === "#end") {
      inCs2Players = false;
      continue;
    }

    if (inCs2Players) {
      const p = parseCs2Line(line);
      if (p) players.push(p);
      continue;
    }

    if (line.startsWith("#")) {
      const p = parseHashLine(line);
      if (p) players.push(p);
    }
  }
  return { hostname, map, players };
}

/**
 * CS2 player table:
 *   "  id     time ping loss      state   rate adr name"
 *   "    1      BOT    0    0     active      0 'Rezan'"
 *   "    2    01:23   35    0     active 786432 192.168.1.10:27005 'PlayerName'"
 */
function parseCs2Line(line: string): Player | null {
  const m = /^\s*(\d+)\s+(BOT|\[NoChan\]|[\d:]+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(\d+)(.*?)\s*'(.*)'\s*$/.exec(line);
  if (!m) return null;
  const [, id, time, ping, loss, state, , adr, name] = m;
  if (id === "65535" || time === "[NoChan]") return null;
  void loss;
  const p = blank(name ?? "");
  p.userId = num(id);
  p.bot = time === "BOT";
  p.time = p.bot ? null : (time ?? null);
  p.ping = p.bot ? null : num(ping);
  p.state = state ?? null;
  p.ip = p.bot ? null : stripPort(adr?.replace(/^\D*?(?=\d|loopback)/, "").trim());
  return p;
}

/**
 * Lines starting with "#":
 *   CS 1.6 : '# 1 "Player" 1 STEAM_0:1:12345   0 01:23  50    0 1.2.3.4:27005'
 *            (slot, name, userid, uniqueid, frag, time, ping, loss, adr)
 *   CSS    : '#      2 "Player"  [U:1:12345]  05:12  45  0 active 1.2.3.4:27005'
 *            (userid, name, uniqueid, connected, ping, loss, state, [rate], adr)
 *   CS:GO  : '# 2 1 "Player" STEAM_1:0:123 05:12 45 0 active 786432 1.2.3.4:27005'
 */
function parseHashLine(line: string): Player | null {
  const m = /^#\s*(\d+)\s+(?:(\d+)\s+)?"(.*)"\s+(.*)$/.exec(line);
  if (!m) return null;
  const [, first, second, name, restRaw] = m;
  const rest = (restRaw ?? "").trim().split(/\s+/).filter(Boolean);
  const p = blank(name ?? "");

  // CS 1.6: the token after the name is the userid, then the unique id.
  if (rest.length >= 2 && /^\d+$/.test(rest[0]!) && (isSteamId(rest[1]!) || rest[1] === "BOT" || /^(VALVE_|STEAM_ID_LAN|HLTV)/.test(rest[1]!))) {
    p.userId = num(rest[0]);
    const uid = rest[1]!;
    p.bot = uid === "BOT";
    p.steamId = isSteamId(uid) ? uid : null;
    p.score = num(rest[2]);
    p.time = rest[3] && isTime(rest[3]) ? rest[3] : null;
    p.ping = p.bot ? null : num(rest[4]);
    p.ip = p.bot ? null : stripPort(rest[6]);
    return p;
  }

  // Source: userid is the first number (CS:GO prints "# <slot> <userid>"; we keep the userid).
  p.userId = num(second ?? first);
  const uid = rest[0];
  if (uid === "BOT") {
    p.bot = true;
    p.state = rest[rest.length - 1] ?? null;
    return p;
  }
  if (uid && isSteamId(uid)) p.steamId = uid;
  const tail = rest.slice(1);
  const timeIdx = tail.findIndex(isTime);
  if (timeIdx >= 0) {
    p.time = tail[timeIdx]!;
    p.ping = num(tail[timeIdx + 1]);
    p.state = tail[timeIdx + 3] ?? null;
  }
  const adr = [...tail].reverse().find((t) => /^\d+\.\d+\.\d+\.\d+(:\d+)?$/.test(t) || t === "loopback");
  p.ip = stripPort(adr);
  return p;
}

/** Extracts map names from `maps *` output (any engine). */
export function parseMaps(output: string): string[] {
  const found = new Set<string>();
  for (const m of output.matchAll(/\b([a-z0-9]+_[\w\-]+?)(?:\.(?:bsp|vpk))?\b/gi)) {
    const name = m[1]!;
    if (/^(sv|mp|bot|host|game|tv|maps?)_/i.test(name)) continue;
    found.add(name);
  }
  return [...found].sort();
}

/**
 * Quake III `status` output:
 *   map: q3dm17
 *   num score ping name            lastmsg address               qport rate
 *   --- ----- ---- --------------- ------- --------------------- ----- -----
 *     0     5   32 Player^7               0 192.168.1.2:27960      1234 25000
 * Names may contain spaces, so each line is matched from the right. Bots show "bot" as address.
 */
export function parseQ3Status(output: string): ParsedStatus {
  let map: string | null = null;
  const players: Player[] = [];
  for (const raw of output.split(/\r?\n/)) {
    const mapLine = /^\s*map:\s*(\S+)/.exec(raw);
    if (mapLine?.[1]) map = mapLine[1];
    const m = /^\s*(\d+)\s+(-?\d+)\s+(\d+|CNCT|ZMBI)\s+(.*?)\s+(-?\d+)\s+(bot|loopback|\S+)\s+(-?\d+)\s+(\d+)\s*$/.exec(raw);
    if (!m) continue;
    const [, num, score, ping, name, , adr] = m;
    const bot = adr === "bot";
    const p = blank(name!.replace(/\^[0-9A-Za-z]/g, "").trim());
    p.userId = Number(num);
    p.score = Number(score);
    p.bot = bot;
    p.ping = bot || !/^\d+$/.test(ping!) ? null : Number(ping);
    p.state = /^\d+$/.test(ping!) ? null : ping!;
    p.ip = bot ? null : stripPort(adr);
    players.push(p);
  }
  return { hostname: null, map, players };
}
