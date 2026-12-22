import { toSteamId64, type LanDemo, type LanMvp, type LanPlayer, type LanResults, type LanTournamentResult, type TournamentRecord } from "@rcon/shared";
import type { LanRepo, TournamentRepo } from "../repos3.js";
import type { RankRepo } from "../rank.js";
import { demoName } from "../tournaments.js";
import type { LanExtrasRepo } from "./repo.js";
import { podium } from "./podium.js";
import { LanError, parseJson } from "./util.js";

/** Rounds a player needs in the event to be an MVP candidate, and kills to be listed for K/D and HS%. */
export const MIN_ROUNDS = 10;
export const MIN_KILLS = 10;

type Counts = { kills: number; deaths: number; headshots: number; rounds: number; skill: number };
/** Rank snapshot taken when the event starts: `${serverId}:${steamId}` -> counters. */
export type Baseline = Record<string, Counts>;

const START_SKILL = 1000;
const key = (sid: number, steam: string) => `${sid}:${steam}`;

export const DEMO_NOTE =
  "Demos are recorded by the game server (tv_record, CS2 and CS:S tournaments with recording on) and stay in its game folder. The panel lists their names only; it does not download them.";

export interface ResultsDeps {
  extras: LanExtrasRepo;
  lan: LanRepo;
  tournaments: TournamentRepo;
  rank: RankRepo;
  now?: () => Date;
}

/** Final standings, MVPs and demos of an event, and the "close event" freeze. */
export class ResultsService {
  constructor(private readonly d: ResultsDeps) {}

  /** Stores the current rank counters of the event's servers as the starting point for MVPs. */
  captureBaseline(eventId: number): number {
    const ev = this.d.lan.get(eventId);
    if (!ev) throw new LanError("Event not found", 404);
    const b: Baseline = {};
    for (const r of this.d.rank.forServers(ev.serverIds)) {
      const id = toSteamId64(r.steamId);
      if (id) b[key(r.serverId, id)] = { kills: r.kills, deaths: r.deaths, headshots: r.headshots, rounds: r.rounds, skill: r.skill };
    }
    this.d.extras.setBaseline(eventId, JSON.stringify(b), (this.d.now?.() ?? new Date()).toISOString());
    return Object.keys(b).length;
  }

  /** Per-player totals over the event's servers: delta since the baseline, or lifetime without one. */
  private totals(eventId: number, serverIds: number[]): { basis: "delta" | "lifetime"; byId: Map<string, LanMvp & { steam: string }> } {
    const raw = this.d.extras.baseline(eventId);
    const base = raw ? parseJson<Baseline>(raw, {}) : null;
    const byId = new Map<string, LanMvp & { steam: string }>();
    for (const r of this.d.rank.forServers(serverIds)) {
      const id = toSteamId64(r.steamId);
      if (!id) continue;
      const b: Counts = base ? (base[key(r.serverId, id)] ?? { kills: 0, deaths: 0, headshots: 0, rounds: 0, skill: START_SKILL }) : { kills: 0, deaths: 0, headshots: 0, rounds: 0, skill: base ? START_SKILL : 0 };
      const cur = byId.get(id) ?? { steam: id, name: r.name, team: "", kills: 0, deaths: 0, headshots: 0, rounds: 0, skill: 0 };
      cur.name = r.name;
      cur.kills += r.kills - b.kills;
      cur.deaths += r.deaths - b.deaths;
      cur.headshots += r.headshots - b.headshots;
      cur.rounds += r.rounds - b.rounds;
      cur.skill = base ? cur.skill + (r.skill - b.skill) : Math.max(cur.skill, r.skill);
      byId.set(id, cur);
    }
    return { basis: base ? "delta" : "lifetime", byId };
  }

  private teamOf(players: LanPlayer[]): Map<string, string> {
    const m = new Map<string, string>();
    for (const p of players) {
      const id = toSteamId64(p.steamId);
      if (id) m.set(id, p.team);
    }
    return m;
  }

  compute(eventId: number): LanResults {
    const ev = this.d.lan.get(eventId);
    if (!ev) throw new LanError("Event not found", 404);
    const players = this.d.lan.players(eventId);
    const teamOf = this.teamOf(players);
    const { basis, byId } = this.totals(eventId, ev.serverIds);
    const all = [...byId.values()].map((p) => ({ ...p, team: teamOf.get(p.steam) ?? "" }));
    // Roster known: only the event's own players compete; otherwise everyone seen on its servers.
    const pool = (ids: Set<string> | null) => (ids ? all.filter((p) => ids.has(p.steam)) : teamOf.size ? all.filter((p) => teamOf.has(p.steam)) : all);
    const strip = ({ steam: _s, ...m }: LanMvp & { steam: string }): LanMvp => m;
    const best = (list: (LanMvp & { steam: string })[], score: (p: LanMvp) => number, ok: (p: LanMvp) => boolean): LanMvp | null => {
      const top = list.filter(ok).sort((a, b) => score(b) - score(a) || b.kills - a.kills || a.name.localeCompare(b.name))[0];
      return top ? strip(top) : null;
    };
    const mvpScore = (p: LanMvp) => p.skill;
    const kd = (p: LanMvp) => p.kills / Math.max(p.deaths, 1);
    const hs = (p: LanMvp) => p.headshots / Math.max(p.kills, 1);

    const tournaments = this.d.tournaments.list().filter((t) => t.lanEventId === eventId && t.status !== "draft");
    const results: LanTournamentResult[] = tournaments.map((t) => {
      const ids = new Set(t.teams.flatMap((x) => x.players.map((p) => toSteamId64(p.steamId)).filter((x): x is string => !!x)));
      const pd = podium(t);
      return { tournamentId: t.id, name: t.name, finished: t.status === "finished" || pd.length > 0, podium: pd, mvp: ids.size ? best(pool(ids), mvpScore, (p) => p.rounds >= MIN_ROUNDS) : null };
    });
    return {
      basis,
      tournaments: results,
      eventMvp: best(pool(null), mvpScore, (p) => p.rounds >= MIN_ROUNDS),
      bestKd: best(pool(null), kd, (p) => p.kills >= MIN_KILLS),
      bestHs: best(pool(null), hs, (p) => p.kills >= MIN_KILLS),
      demos: tournaments.flatMap(demosOf),
      demoNote: DEMO_NOTE,
      frozenAt: null,
    };
  }

  /** The frozen archive when the event is closed, else live numbers. */
  current(eventId: number): LanResults {
    const frozen = this.d.extras.archive(eventId);
    if (frozen) return parseJson<LanResults>(frozen, this.compute(eventId));
    return this.compute(eventId);
  }

  close(eventId: number): LanResults {
    const ev = this.d.lan.get(eventId);
    if (!ev) throw new LanError("Event not found", 404);
    if (this.d.extras.settings(eventId, ev.name).closedAt) throw new LanError("The event is already closed", 409);
    const at = (this.d.now?.() ?? new Date()).toISOString();
    const results = { ...this.compute(eventId), frozenAt: at };
    this.d.extras.setClosed(eventId, at, JSON.stringify(results));
    return results;
  }

  reopen(eventId: number): void {
    this.d.extras.setClosed(eventId, null, null);
  }
}

export function demosOf(t: TournamentRecord): LanDemo[] {
  if (!t.settings.record || t.game === "cs16" || !t.data) return [];
  return t.data.matches.flatMap((m) => m.maps.map((r, i) => ({ tournamentId: t.id, matchId: m.id, map: r.map, name: demoName(t, m, i, r.map) })));
}

