/**
 * GameSpy v1 query (UDP), used by Unreal Tournament 99 and 2004.
 *
 *   -> "\status\"
 *   <- "\hostname\My server\hostport\7777\mapname\DM-Deck16\numplayers\1\maxplayers\16\player_0\Bob\frags_0\3\ping_0\20\...\queryid\1.1"
 *   <- "...\final\\queryid\1.2"       (the answer may be split across datagrams, the last one carries \final\)
 */
import dgram from "node:dgram";
import type { A2SInfo, A2SPlayer } from "@rcon/shared";

/** Splits "\key\value\key\value" into pairs. Duplicate keys keep the last value. */
export function parseGameSpy(text: string): Record<string, string> {
  const parts = text.split("\\");
  const out: Record<string, string> = {};
  for (let i = 1; i < parts.length; i += 2) {
    const key = parts[i]!.toLowerCase();
    if (key === "") continue;
    out[key] = parts[i + 1] ?? "";
  }
  return out;
}

/** Joins the datagrams of one answer in `queryid` order (N.M: M is the packet number). */
export function joinGameSpyPackets(packets: string[]): string {
  const order = (p: string) => {
    const m = /\\queryid\\\d+\.(\d+)/.exec(p);
    return m ? Number(m[1]) : 0;
  };
  return [...packets]
    .sort((a, b) => order(a) - order(b))
    .map((p) => p.replace(/\\queryid\\[\d.]+/g, "").replace(/\\final\\$/, ""))
    .join("");
}

export function gameSpyPlayers(kv: Record<string, string>): A2SPlayer[] {
  const idx = new Set<number>();
  for (const k of Object.keys(kv)) {
    const m = /^player_(\d+)$/.exec(k);
    if (m) idx.add(Number(m[1]));
  }
  return [...idx]
    .sort((a, b) => a - b)
    .map((i) => ({
      name: kv[`player_${i}`] ?? "",
      score: Number(kv[`frags_${i}`] ?? kv[`score_${i}`] ?? 0) || 0,
      duration: 0,
      ping: Number(kv[`ping_${i}`] ?? 0) || 0,
    }))
    .filter((p) => p.name !== "");
}

export function gameSpyToInfo(kv: Record<string, string>, gameName: string, players: A2SPlayer[]): A2SInfo {
  const bots = Object.keys(kv).filter((k) => /^player_\d+$/.test(k) && /^bot/i.test(kv[k] ?? "")).length;
  return {
    name: kv.hostname ?? kv.servername ?? "",
    map: kv.mapname ?? kv.maptitle ?? "",
    folder: kv.gamename ?? "",
    game: kv.gametype ? `${gameName} (${kv.gametype})` : gameName,
    players: Number(kv.numplayers ?? players.length) || 0,
    maxPlayers: Number(kv.maxplayers ?? 0) || 0,
    bots,
    serverType: "d",
    environment: "",
    visibility: kv.password === "1" || kv.password === "True" ? "private" : "public",
    vac: false,
    version: kv.gamever ?? "",
    gamePort: kv.hostport ? Number(kv.hostport) : undefined,
  };
}

/** A full server answers in fewer than ten datagrams. */
const MAX_PACKETS = 64;

export interface GameSpyResult {
  info: A2SInfo;
  ping: number;
  players: A2SPlayer[];
}

export async function queryGameSpy(target: { host: string; port: number; gameName: string; timeoutMs?: number }): Promise<GameSpyResult> {
  const sock = dgram.createSocket(target.host.includes(":") ? "udp6" : "udp4");
  try {
    return await new Promise<GameSpyResult>((resolve, reject) => {
      const packets: string[] = [];
      const sentAt = performance.now();
      let rtt = 0;
      let total = 0;
      const timer = setTimeout(() => reject(new Error("GameSpy query timed out")), target.timeoutMs ?? 2500);
      sock.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      sock.on("message", (msg) => {
        if (!rtt) rtt = Math.round(performance.now() - sentAt);
        const text = msg.toString("latin1");
        packets.push(text);
        if (packets.length > MAX_PACKETS) {
          clearTimeout(timer);
          reject(new Error("GameSpy reply too large"));
          return;
        }
        if (/\\final\\/.test(text)) {
          // The final datagram's queryid is "<id>.<n>" with n = the number of datagrams. They may arrive out of order.
          const n = /\\queryid\\\d+\.(\d+)/.exec(text);
          total = n ? Number(n[1]) : 1;
        }
        if (total === 0 || packets.length < total) return;
        clearTimeout(timer);
        const kv = parseGameSpy(joinGameSpyPackets(packets));
        const players = gameSpyPlayers(kv);
        resolve({ info: gameSpyToInfo(kv, target.gameName, players), ping: rtt, players });
      });
      sock.send(Buffer.from("\\status\\", "latin1"), target.port, target.host, (err) => {
        if (err) {
          clearTimeout(timer);
          reject(err);
        }
      });
    });
  } finally {
    sock.close();
  }
}
