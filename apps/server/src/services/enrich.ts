import net from "node:net";
import { toSteamId64, type SteamProfile } from "@rcon/shared";

// ------------------------------------------------------------------ Steam Web API

const CACHE_MS = 10 * 60_000;

/** Profiles and ban status from the Steam Web API. The key never leaves the server. */
export class SteamApi {
  private cache = new Map<string, { at: number; profile: SteamProfile | null }>();

  constructor(
    private readonly key: string | null,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  get enabled(): boolean {
    return !!this.key;
  }

  async profiles(steamIds: (string | null | undefined)[]): Promise<Map<string, SteamProfile>> {
    const out = new Map<string, SteamProfile>();
    if (!this.key) return out;
    const ids = [...new Set(steamIds.map(toSteamId64).filter((x): x is string => !!x))];
    const missing: string[] = [];
    for (const id of ids) {
      const c = this.cache.get(id);
      if (c && Date.now() - c.at < CACHE_MS) {
        if (c.profile) out.set(id, c.profile);
      } else missing.push(id);
    }
    for (let i = 0; i < missing.length; i += 100) {
      const batch = missing.slice(i, i + 100);
      try {
        const [summaries, bans] = await Promise.all([
          this.get<{ response: { players: { steamid: string; personaname: string; avatarmedium: string; profileurl: string }[] } }>(
            "ISteamUser/GetPlayerSummaries/v0002/",
            batch,
          ),
          this.get<{ players: { SteamId: string; VACBanned: boolean; NumberOfVACBans: number; NumberOfGameBans: number; DaysSinceLastBan: number }[] }>(
            "ISteamUser/GetPlayerBans/v1/",
            batch,
          ),
        ]);
        const banMap = new Map(bans.players.map((b) => [b.SteamId, b]));
        for (const id of batch) {
          const s = summaries.response.players.find((p) => p.steamid === id);
          const b = banMap.get(id);
          const profile: SteamProfile | null = s
            ? {
                steamId64: id,
                name: s.personaname,
                avatar: s.avatarmedium,
                profileUrl: s.profileurl,
                vacBanned: b?.VACBanned ?? false,
                vacBans: b?.NumberOfVACBans ?? 0,
                gameBans: b?.NumberOfGameBans ?? 0,
                daysSinceLastBan: b?.DaysSinceLastBan ?? 0,
              }
            : null;
          this.cache.set(id, { at: Date.now(), profile });
          if (profile) out.set(id, profile);
        }
      } catch {
        // Steam down or rate-limited: show players without enrichment.
      }
    }
    return out;
  }

  private async get<T>(path: string, ids: string[]): Promise<T> {
    const url = new URL(`https://api.steampowered.com/${path}`);
    url.searchParams.set("key", this.key!);
    url.searchParams.set("steamids", ids.join(","));
    const res = await this.fetchFn(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`Steam API ${res.status}`);
    return (await res.json()) as T;
  }
}

// ------------------------------------------------------------------ GeoIP

export function isPrivateIp(ip: string): boolean {
  if (ip === "loopback" || ip === "localhost") return true;
  if (!net.isIPv4(ip)) return ip === "::1" || /^f[cd]/i.test(ip) || /^fe80/i.test(ip);
  const [a, b] = ip.split(".").map(Number) as [number, number];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

interface CountryReader {
  get(ip: string): { country?: { iso_code?: string }; registered_country?: { iso_code?: string } } | null;
}

/** Country lookup from a local MaxMind GeoLite2/GeoIP2 Country .mmdb file. No network calls. */
export class GeoIp {
  private constructor(private readonly reader: CountryReader | null) {}

  static async open(path: string | null): Promise<GeoIp> {
    if (!path) return new GeoIp(null);
    const maxmind = await import("maxmind");
    return new GeoIp((await maxmind.default.open(path)) as unknown as CountryReader);
  }

  get enabled(): boolean {
    return this.reader !== null;
  }

  country(ip: string | null | undefined): string | null {
    if (!ip) return null;
    if (isPrivateIp(ip)) return "LAN";
    if (!this.reader || !net.isIP(ip)) return null;
    try {
      const r = this.reader.get(ip);
      return r?.country?.iso_code ?? r?.registered_country?.iso_code ?? null;
    } catch {
      return null;
    }
  }
}
