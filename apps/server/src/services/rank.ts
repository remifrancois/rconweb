import { toSteamId64, type LogEvent, type LogPlayer, type PlayerStats, type RankSummary, type ServerConfig, type WeaponStats } from "@rcon/shared";
import type { DB } from "../lib/db.js";
import { chatCommand } from "../games/logs.js";
import { sanitizeText } from "./templates.js";
import type { LiveTracker } from "./live.js";

/** All-servers rows use server_id 0. */
export const ALL_SERVERS = 0;
const K_FACTOR = 8;
const START_SKILL = 1000;
const CHAT_COOLDOWN_MS = 10_000;

/** Real players only: bots, LAN and pending ids don't get stats. */
const statsId = (p: LogPlayer): string | null => (toSteamId64(p.steamId) ? p.steamId : null);

interface Row {
  steam_id: string;
  server_id: number;
  name: string;
  kills: number;
  deaths: number;
  headshots: number;
  assists: number;
  rounds: number;
  rounds_won: number;
  plants: number;
  defuses: number;
  skill: number;
  playtime_sec: number;
  first_seen: string;
  last_seen: string;
  rank?: number;
}

const toStats = (r: Row): PlayerStats => ({
  steamId: r.steam_id,
  serverId: r.server_id,
  name: r.name,
  kills: r.kills,
  deaths: r.deaths,
  headshots: r.headshots,
  assists: r.assists,
  rounds: r.rounds,
  roundsWon: r.rounds_won,
  plants: r.plants,
  defuses: r.defuses,
  skill: Math.round(r.skill),
  playtimeSec: r.playtime_sec,
  firstSeen: r.first_seen,
  lastSeen: r.last_seen,
  rank: r.rank ?? 0,
});

export class RankRepo {
  constructor(private readonly db: DB) {}

  transaction(fn: () => void): void {
    this.db.exec("BEGIN");
    try {
      fn();
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  private touch(steamId: string, serverId: number, name: string, ts: string): void {
    this.db
      .prepare(
        `INSERT INTO player_stats (steam_id, server_id, name, first_seen, last_seen) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(steam_id, server_id) DO UPDATE SET name = excluded.name, last_seen = excluded.last_seen`,
      )
      .run(steamId, serverId, name.slice(0, 64), ts, ts);
  }

  /** Applies `fields` increments to the per-server row and the all-servers row. */
  bump(steamId: string, serverId: number, name: string, ts: string, fields: Partial<Record<"kills" | "deaths" | "headshots" | "assists" | "teamkills" | "rounds" | "rounds_won" | "plants" | "defuses" | "playtime_sec" | "skill", number>>): void {
    const keys = Object.keys(fields) as (keyof typeof fields)[];
    for (const sid of [serverId, ALL_SERVERS]) {
      this.touch(steamId, sid, name, ts);
      if (!keys.length) continue;
      const set = keys.map((k) => `${k} = ${k === "skill" ? "MAX(0, skill + ?)" : `${k} + ?`}`).join(", ");
      this.db.prepare(`UPDATE player_stats SET ${set} WHERE steam_id = ? AND server_id = ?`).run(...keys.map((k) => fields[k]!), steamId, sid);
    }
  }

  weapon(steamId: string, serverId: number, weapon: string, headshot: boolean): void {
    for (const sid of [serverId, ALL_SERVERS]) {
      this.db
        .prepare(
          `INSERT INTO weapon_stats (steam_id, server_id, weapon, kills, headshots) VALUES (?, ?, ?, 1, ?)
           ON CONFLICT(steam_id, server_id, weapon) DO UPDATE SET kills = kills + 1, headshots = headshots + excluded.headshots`,
        )
        .run(steamId, sid, weapon.slice(0, 32), headshot ? 1 : 0);
    }
  }

  skill(steamId: string, serverId: number): number {
    const r = this.db.prepare("SELECT skill FROM player_stats WHERE steam_id = ? AND server_id = ?").get(steamId, serverId) as { skill: number } | undefined;
    return r?.skill ?? START_SKILL;
  }

  list(opts: { serverId: number; q?: string; limit: number; offset: number; sort?: "skill" | "kills" | "kd" | "hs" | "playtime" }): { rows: PlayerStats[]; total: number } {
    const order = {
      skill: "skill DESC",
      kills: "kills DESC",
      kd: "CAST(kills AS REAL) / MAX(deaths, 1) DESC",
      hs: "CAST(headshots AS REAL) / MAX(kills, 1) DESC",
      playtime: "playtime_sec DESC",
    }[opts.sort ?? "skill"];
    const ranked = `SELECT *, RANK() OVER (ORDER BY skill DESC) AS rank FROM player_stats WHERE server_id = ?`;
    const where = opts.q ? "WHERE name LIKE ? ESCAPE '\\' OR steam_id = ?" : "";
    const like = opts.q ? `%${opts.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const params: (string | number)[] = [opts.serverId, ...(opts.q ? [like!, opts.q] : [])];
    const rows = this.db.prepare(`SELECT * FROM (${ranked}) ${where} ORDER BY ${order}, rank LIMIT ? OFFSET ?`).all(...params, opts.limit, opts.offset) as unknown as Row[];
    const total = (this.db.prepare(`SELECT COUNT(*) AS n FROM (${ranked}) ${where}`).get(...params) as { n: number }).n;
    return { rows: rows.map(toStats), total };
  }

  player(steamId: string, serverId: number): (PlayerStats & { total: number; weapons: WeaponStats[] }) | null {
    const r = this.db
      .prepare(`SELECT * FROM (SELECT *, RANK() OVER (ORDER BY skill DESC) AS rank FROM player_stats WHERE server_id = ?) WHERE steam_id = ?`)
      .get(serverId, steamId) as unknown as Row | undefined;
    if (!r) return null;
    const total = (this.db.prepare("SELECT COUNT(*) AS n FROM player_stats WHERE server_id = ?").get(serverId) as { n: number }).n;
    const weapons = this.db
      .prepare("SELECT weapon, kills, headshots FROM weapon_stats WHERE steam_id = ? AND server_id = ? ORDER BY kills DESC LIMIT 10")
      .all(steamId, serverId) as unknown as WeaponStats[];
    return { ...toStats(r), total, weapons };
  }

  summary(serverId: number): RankSummary {
    const s = this.db.prepare("SELECT COUNT(*) AS players, COALESCE(SUM(kills), 0) AS kills, COALESCE(SUM(headshots), 0) AS headshots FROM player_stats WHERE server_id = ?").get(serverId) as {
      players: number;
      kills: number;
      headshots: number;
    };
    const topWeapons = this.db
      .prepare("SELECT weapon, SUM(kills) AS kills, SUM(headshots) AS headshots FROM weapon_stats WHERE server_id = ? GROUP BY weapon ORDER BY kills DESC LIMIT 10")
      .all(serverId) as unknown as WeaponStats[];
    return { ...s, topWeapons };
  }

  /** Per-server stats rows of the given servers (used by LAN results: MVPs over an event's servers). */
  forServers(serverIds: number[]): PlayerStats[] {
    const ids = serverIds.filter((n) => n !== ALL_SERVERS);
    if (!ids.length) return [];
    const marks = ids.map(() => "?").join(",");
    return (this.db.prepare(`SELECT * FROM player_stats WHERE server_id IN (${marks})`).all(...ids) as unknown as Row[]).map(toStats);
  }

  reset(serverId: number | null): void {
    if (serverId === null) {
      this.db.exec("DELETE FROM player_stats; DELETE FROM weapon_stats;");
    } else {
      this.db.prepare("DELETE FROM player_stats WHERE server_id = ?").run(serverId);
      this.db.prepare("DELETE FROM weapon_stats WHERE server_id = ?").run(serverId);
    }
  }

  chatEnabled(serverId: number): boolean {
    const r = this.db.prepare("SELECT rank_chat FROM servers WHERE id = ?").get(serverId) as { rank_chat: number } | undefined;
    return r?.rank_chat === 1;
  }

  setChatEnabled(serverId: number, on: boolean): void {
    this.db.prepare("UPDATE servers SET rank_chat = ? WHERE id = ?").run(on ? 1 : 0, serverId);
  }
}

/** ELO-style change for a kill: beating a stronger player earns more. */
export function skillDelta(killer: number, victim: number): number {
  const expected = 1 / (1 + 10 ** ((victim - killer) / 400));
  return K_FACTOR * (1 - expected);
}

export interface RankDeps {
  repo: RankRepo;
  live: LiveTracker;
  getServer: (id: number) => ServerConfig | null;
  say: (server: ServerConfig, text: string) => Promise<void>;
  now?: () => Date;
}

/**
 * Builds player statistics from game logs (kills, deaths, headshots, assists, rounds, bomb plays,
 * playtime, weapons, skill) and answers !rank / /rank, !top and !stats in chat.
 */
export class RankService {
  private roundStart = new Map<number, number>();
  private cooldown = new Map<string, number>();
  private readonly now: () => Date;

  constructor(private readonly d: RankDeps) {
    this.now = d.now ?? (() => new Date());
    d.live.onEvent((serverId, event) => {
      try {
        this.d.repo.transaction(() => this.onEvent(serverId, event));
      } catch {
        // stats must never break the log pipeline
      }
    });
  }

  private onEvent(serverId: number, e: LogEvent): void {
    const ts = this.now().toISOString();
    const r = this.d.repo;
    switch (e.kind) {
      case "kill": {
        const k = statsId(e.killer);
        const v = statsId(e.victim);
        const teamkill = e.killer.team !== null && e.killer.team === e.victim.team;
        if (k && v && k === v) {
          r.bump(k, serverId, e.killer.name, ts, { deaths: 1 }); // suicide
          return;
        }
        if (teamkill) {
          if (k) r.bump(k, serverId, e.killer.name, ts, { teamkills: 1, skill: -5 });
          if (v) r.bump(v, serverId, e.victim.name, ts, { deaths: 1 });
          return;
        }
        const delta = skillDelta(k ? r.skill(k, serverId) : START_SKILL, v ? r.skill(v, serverId) : START_SKILL);
        if (k) {
          r.bump(k, serverId, e.killer.name, ts, { kills: 1, headshots: e.headshot ? 1 : 0, skill: delta + (e.headshot ? 0.5 : 0) });
          r.weapon(k, serverId, e.weapon, e.headshot);
        }
        if (v) r.bump(v, serverId, e.victim.name, ts, { deaths: 1, skill: -delta });
        return;
      }
      case "assist": {
        const a = statsId(e.assister);
        if (a) r.bump(a, serverId, e.assister.name, ts, { assists: 1, skill: 1 });
        return;
      }
      case "player-trigger": {
        const p = statsId(e.player);
        if (!p) return;
        if (e.action === "Planted_The_Bomb") r.bump(p, serverId, e.player.name, ts, { plants: 1, skill: 2 });
        if (e.action === "Defused_The_Bomb") r.bump(p, serverId, e.player.name, ts, { defuses: 1, skill: 3 });
        return;
      }
      case "round-start":
        this.roundStart.set(serverId, this.now().getTime());
        return;
      case "round-end": {
        const started = this.roundStart.get(serverId);
        this.roundStart.delete(serverId);
        const secs = started ? Math.min(600, Math.round((this.now().getTime() - started) / 1000)) : 0;
        const live = this.d.live.get(serverId);
        for (const p of Object.values(live.players)) {
          if (!p.steamId || !toSteamId64(p.steamId) || (p.team !== "CT" && p.team !== "TERRORIST")) continue;
          r.bump(p.steamId, serverId, p.name, ts, { rounds: 1, rounds_won: e.winner === p.team ? 1 : 0, playtime_sec: secs });
        }
        return;
      }
      case "chat":
        void this.onChat(serverId, e.player, e.message);
        return;
      default:
        return;
    }
  }

  private async onChat(serverId: number, player: LogPlayer, message: string): Promise<void> {
    const cmd = chatCommand(message);
    if (cmd !== "rank" && cmd !== "top" && cmd !== "stats" && cmd !== "top10") return;
    const server = this.d.getServer(serverId);
    if (!server || !this.d.repo.chatEnabled(serverId)) return;
    const key = `${serverId}:${player.steamId || player.name}`;
    const last = this.cooldown.get(key) ?? 0;
    if (Date.now() - last < CHAT_COOLDOWN_MS) return;
    this.cooldown.set(key, Date.now());

    if (cmd === "top" || cmd === "top10") {
      const { rows } = this.d.repo.list({ serverId, limit: 3, offset: 0 });
      const text = rows.length ? rows.map((p) => `#${p.rank} ${p.name} (${p.skill})`).join(" | ") : "No stats yet";
      await this.d.say(server, `[RANK] Top: ${text}`);
      return;
    }
    const id = statsId(player);
    const me = id ? this.d.repo.player(id, serverId) : null;
    if (!me) {
      await this.d.say(server, `[RANK] ${player.name}: no stats yet`);
      return;
    }
    const kd = (me.kills / Math.max(1, me.deaths)).toFixed(2);
    const hs = Math.round((me.headshots / Math.max(1, me.kills)) * 100);
    const text =
      cmd === "rank"
        ? `${me.name}: #${me.rank} of ${me.total} | skill ${me.skill} | K/D ${kd} | HS ${hs}%`
        : `${me.name}: ${me.kills} kills, ${me.deaths} deaths, ${me.assists} assists, HS ${hs}%, ${me.roundsWon}/${me.rounds} rounds won`;
    await this.d.say(server, `[RANK] ${text}`);
  }
}

export const sayText = (text: string) => `say "${sanitizeText(text, 180)}"`;
