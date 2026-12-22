import { toSteamId64, type Player } from "@rcon/shared";
import type { LiveTracker } from "./live.js";
import type { GeoIp, SteamApi } from "./enrich.js";

export interface PlayerEnrichDeps {
  live: LiveTracker;
  steam: SteamApi;
  geo: GeoIp;
}

/** Adds GeoIP country and Steam profile to players. CS2 status has no SteamID, so it is taken from the logs. */
export async function enrichPlayers(deps: PlayerEnrichDeps, serverId: number, players: Player[]): Promise<Player[]> {
  const fromLogs = new Map(Object.values(deps.live.get(serverId).players).map((p) => [p.name, p.steamId]));
  for (const p of players) {
    if (!p.bot && !p.steamId) p.steamId = fromLogs.get(p.name) ?? null;
    p.country = p.bot ? null : deps.geo.country(p.ip);
  }
  const profiles = await deps.steam.profiles(players.filter((p) => !p.bot).map((p) => p.steamId));
  for (const p of players) {
    const id = toSteamId64(p.steamId);
    p.steam = id ? (profiles.get(id) ?? null) : null;
  }
  return players;
}
