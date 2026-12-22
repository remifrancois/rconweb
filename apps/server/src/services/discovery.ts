/**
 * Server discovery for the Scan page: probes private hosts with each game's public status query
 * (A2S, Quake getstatus, GameSpy, Minecraft Server List Ping) and reports what answered.
 *
 * Safety: only loopback and RFC 1918 IPv4 addresses, at most 256 hosts per scan, one scan at a time.
 * No RCON, no passwords: the same unauthenticated queries a game's server browser sends.
 */
import os from "node:os";
import { GAMES, SERVER_GAME_IDS, type A2SInfo, type GameId, type ScanHit, type ScanNetwork, type ServerConfig } from "@rcon/shared";
import { queryInfo } from "../protocols/a2s.js";
import { queryGameSpy } from "../protocols/gamespy.js";
import { queryMinecraft } from "../protocols/minecraft.js";
import { queryQ3 } from "../protocols/q3.js";

export class ScanError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
  }
}

export const MAX_HOSTS = 256;

type Kind = "a2s" | "q3" | "gamespy" | "minecraft";

export interface PortPlan {
  a2s: number[];
  q3: number[];
  gamespy: number[];
  minecraft: number[];
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Default ports on a LAN: the usual game ports and a few extra instances. */
export const LAN_PORTS: PortPlan = {
  a2s: range(27015, 27020),
  q3: range(27960, 27963),
  // Unreal Tournament answers on its query port: UT99 = game port + 1, UT2004 = game port + 10.
  gamespy: [7778, 7788, 7787, 7797],
  minecraft: [25565, 25566],
};

/** On this machine closed ports answer at once, so wider ranges are cheap (several local instances). */
export const LOCAL_PORTS: PortPlan = {
  a2s: range(27000, 27200),
  q3: range(27950, 27970),
  gamespy: [...range(7778, 7798), ...range(7878, 7898)],
  // 25575 (the default RCON port) is left out: it is not a status port.
  minecraft: range(25565, 25570),
};

// ------------------------------------------------------------------ addresses

const ipToInt = (ip: string): number => ip.split(".").reduce((n, o) => n * 256 + Number(o), 0);
const intToIp = (n: number): string => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join(".");

export function parseIpv4(s: string): string | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s.trim());
  if (!m || m.slice(1).some((o) => Number(o) > 255)) return null;
  return m.slice(1).map(Number).join(".");
}

/** Loopback (127/8) or RFC 1918 private ranges (10/8, 172.16/12, 192.168/16). */
export function isPrivateIpv4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number) as [number, number];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** Expands "192.168.1.0/24", "10.0.0.5" or "10.0.0.5, 10.0.0.9" into host addresses (private only, at most 256). */
export function parseTargets(input: string): string[] {
  const parts = input
    .split(/[\s,]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) throw new ScanError("Enter a CIDR such as 192.168.1.0/24 or a list of IPv4 addresses");
  const hosts = new Set<string>();
  for (const part of parts) {
    const cidr = /^([\d.]+)\/(\d{1,2})$/.exec(part);
    if (cidr) {
      const base = parseIpv4(cidr[1]!);
      const bits = Number(cidr[2]);
      if (!base || bits < 24 || bits > 32) throw new ScanError(`${part}: use a /24 or smaller network`);
      const size = 2 ** (32 - bits);
      const start = Math.floor(ipToInt(base) / size) * size;
      // Skip the network and broadcast addresses of networks larger than /31.
      const first = size > 2 ? start + 1 : start;
      const last = size > 2 ? start + size - 2 : start + size - 1;
      for (let n = first; n <= last; n++) hosts.add(intToIp(n));
    } else {
      const ip = parseIpv4(part);
      if (!ip) throw new ScanError(`${part} is not an IPv4 address or CIDR`);
      hosts.add(ip);
    }
    if (hosts.size > MAX_HOSTS) throw new ScanError(`At most ${MAX_HOSTS} hosts per scan`);
  }
  for (const h of hosts) if (!isPrivateIpv4(h)) throw new ScanError(`${h} is not a private or loopback address: only your own network can be scanned`);
  return [...hosts];
}

/** This machine's private IPv4 networks, as /24 ranges to scan. */
export function localNetworks(ifaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces()): ScanNetwork[] {
  const out: ScanNetwork[] = [];
  for (const [name, list] of Object.entries(ifaces)) {
    for (const i of list ?? []) {
      if (i.family !== "IPv4" || i.internal || !isPrivateIpv4(i.address)) continue;
      const cidr = `${i.address.split(".").slice(0, 3).join(".")}.0/24`;
      if (!out.some((n) => n.cidr === cidr)) out.push({ name, address: i.address, cidr });
    }
  }
  return out;
}

// ------------------------------------------------------------------ identification

/** A2S answers carry the Steam app id (Source format) and the game folder: map them to a module. */
export function identifyA2S(info: A2SInfo): GameId | null {
  const a2sGames = SERVER_GAME_IDS.filter((g) => GAMES[g].query === "a2s" || GAMES[g].query === "a2s-goldsrc");
  if (info.appId) {
    const byApp = a2sGames.find((g) => GAMES[g].appId === info.appId);
    if (byApp) return byApp;
  }
  const folder = info.folder.toLowerCase();
  const byFolder: Record<string, GameId> = { csgo: "cs2", cs2: "cs2", tf: "tf2", left4dead2: "l4d2", garrysmod: "gmod" };
  if (folder === "cstrike") return info.appId === undefined || info.appId === 10 ? "cs16" : "css";
  return byFolder[folder] ?? null;
}

/** Quake Live answers getstatus like Quake III; its version string and game folder tell them apart. */
export function identifyQ3(info: A2SInfo): GameId {
  return /quake ?live/i.test(info.version) || info.folder.toLowerCase() === "baseqz" ? "ql" : "q3a";
}

/** UT99 and UT2004 both speak GameSpy v1: use the query port offset, then the version. */
export function identifyGameSpy(info: A2SInfo, queryPort: number): { game: GameId; port: number } {
  const gamePort = info.gamePort;
  if (gamePort && queryPort - gamePort === 10) return { game: "ut2004", port: gamePort };
  if (gamePort && queryPort - gamePort === 1) return { game: "ut99", port: gamePort };
  const v = Number(info.version);
  if (v >= 3000) return { game: "ut2004", port: gamePort ?? queryPort - 10 };
  return { game: "ut99", port: gamePort ?? queryPort - 1 };
}

// ------------------------------------------------------------------ scanning

interface Probe {
  host: string;
  port: number;
  kind: Kind;
}

type Found = Omit<ScanHit, "existingServerId">;

async function probe(p: Probe, timeoutMs: number): Promise<Found | null> {
  const base = (game: GameId, port: number, info: A2SInfo, ping: number): Found => ({
    game,
    host: p.host,
    port,
    queryPort: p.port,
    name: info.name,
    map: info.map,
    players: info.players,
    maxPlayers: info.maxPlayers,
    bots: info.bots,
    ping,
    version: info.version,
  });
  try {
    switch (p.kind) {
      case "a2s": {
        const { info, ping } = await queryInfo({ host: p.host, port: p.port, goldsrc: false, timeoutMs });
        const game = identifyA2S(info);
        // A2S answers on the game port itself.
        return game ? base(game, p.port, info, ping) : null;
      }
      case "q3": {
        const { info, ping } = await queryQ3({ host: p.host, port: p.port, game: "Quake", timeoutMs });
        return base(identifyQ3(info), p.port, info, ping);
      }
      case "gamespy": {
        const { info, ping } = await queryGameSpy({ host: p.host, port: p.port, gameName: "Unreal Tournament", timeoutMs });
        const { game, port } = identifyGameSpy(info, p.port);
        return base(game, port, info, ping);
      }
      case "minecraft": {
        const { info, ping } = await queryMinecraft({ host: p.host, port: p.port, timeoutMs });
        return base("minecraft", p.port, info, ping);
      }
    }
  } catch {
    return null; // closed port, timeout or not a game server
  }
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const sameHost = (a: string, b: string) => a.toLowerCase() === b.toLowerCase() || (LOOPBACK.has(a.toLowerCase()) && LOOPBACK.has(b.toLowerCase()));

export interface ScanOptions {
  hosts: string[];
  ports: PortPlan;
  existing: ServerConfig[];
  timeoutMs?: number;
  concurrency?: number;
}

export async function scanServers(o: ScanOptions): Promise<{ probes: number; hits: ScanHit[] }> {
  const probes: Probe[] = [];
  for (const host of o.hosts) {
    for (const kind of ["a2s", "q3", "gamespy", "minecraft"] as const) for (const port of o.ports[kind]) probes.push({ host, port, kind });
  }
  const found: Found[] = [];
  let next = 0;
  const worker = async () => {
    while (next < probes.length) {
      const p = probes[next++]!;
      const hit = await probe(p, o.timeoutMs ?? 700);
      if (hit) found.push(hit);
    }
  };
  await Promise.all(Array.from({ length: Math.min(o.concurrency ?? 96, probes.length) }, worker));

  // One entry per server and game.
  const unique = new Map<string, Found>();
  for (const f of found) {
    const key = `${f.host}:${f.port}:${f.game}:${f.queryPort}`;
    if (!unique.has(key)) unique.set(key, f);
  }
  const hits = [...unique.values()]
    .map((f) => ({ ...f, existingServerId: o.existing.find((s) => s.game === f.game && sameHost(s.host, f.host) && s.port === f.port)?.id ?? null }))
    .sort((a, b) => a.host.localeCompare(b.host, undefined, { numeric: true }) || a.port - b.port);
  return { probes: probes.length, hits };
}

/** Only one scan at a time: it opens many sockets. */
let running = false;
export async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  if (running) throw new ScanError("A scan is already running", 409);
  running = true;
  try {
    return await fn();
  } finally {
    running = false;
  }
}
