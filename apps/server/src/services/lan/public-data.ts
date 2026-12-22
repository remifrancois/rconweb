import { parseMarkdown, standings, champion, type LanResults, type MatchState, type MdBlock, type TournamentRecord } from "@rcon/shared";
import type { LanRepo, TournamentRepo } from "../repos3.js";
import type { LanExtrasRepo } from "./repo.js";
import type { RegistrationService } from "./registrations.js";
import type { ResultsService } from "./results.js";
import { LanError } from "./util.js";

/** Anything that could identify a person or a machine is removed from every string of the export. */
const LEAKS: RegExp[] = [/STEAM_\d:\d:\d+/gi, /\[U:1:\d+\]/gi, /\b7656\d{13}\b/g, /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{2,5})?\b/g, /\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b/gi, /(?:\b[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4}\b)?|::1\b/gi];

export const scrub = (s: string): string => LEAKS.reduce((acc, re) => acc.replace(re, "…"), s);

function scrubDeep<T>(v: T): T {
  if (typeof v === "string") return scrub(v) as T;
  if (Array.isArray(v)) return v.map(scrubDeep) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubDeep(x)])) as T;
  return v;
}

export interface PublicDeps {
  lan: LanRepo;
  extras: LanExtrasRepo;
  regs: RegistrationService;
  tournaments: TournamentRepo;
  results: ResultsService;
  /** Current panel match of a server (live scores). */
  matchOf: (serverId: number) => MatchState | null;
}

const md = (text: string): MdBlock[] => parseMarkdown(text);

function bracket(t: TournamentRecord) {
  const d = t.data;
  if (!d) return null;
  const name = (id: string | null) => t.teams.find((x) => x.id === id)?.name ?? null;
  const champ = champion(d);
  return {
    name: t.name,
    format: t.format,
    status: t.status,
    champion: name(champ),
    teams: t.teams.map((x) => ({ name: x.name, tag: x.tag ?? "" })),
    matches: d.matches
      .filter((m) => !m.bye)
      .map((m) => ({
        id: m.id,
        label: m.label,
        bracket: m.bracket,
        round: m.round,
        status: m.status,
        team1: name(m.slots[0].teamId),
        team2: name(m.slots[1].teamId),
        winner: name(m.winnerId),
        maps: m.maps.map((r) => ({ map: r.map, s1: r.score1, s2: r.score2 })),
      })),
    standings: t.format === "round-robin" || t.format === "swiss" ? standings(d).map((r) => ({ team: name(r.teamId), played: r.played, wins: r.wins, losses: r.losses, points: r.points })) : [],
  };
}

/**
 * The public, read-only picture of an event. Contains team and player display names, the schedule,
 * rules, news, seating (names only), brackets, live scores and results. Never contains SteamIDs,
 * IP addresses, server names/hosts/ports, RCON data, contacts, or panel user names.
 */
export function buildPublicData(d: PublicDeps, eventId: number, now: Date) {
  const ev = d.lan.get(eventId);
  if (!ev) throw new LanError("Event not found", 404);
  const s = d.extras.settings(eventId, ev.name);
  const players = d.lan.players(eventId);
  const accepted = d.regs.accepted(eventId);
  const results: LanResults = d.results.current(eventId);
  const tournaments = d.tournaments.list().filter((t) => t.lanEventId === eventId && t.status !== "draft");
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const live = ev.serverIds.flatMap((sid, i) => {
    const m = d.matchOf(sid);
    return m && m.phase !== "ended" ? [{ server: `Server ${letters[i % 26]}`, team1: m.settings.team1, team2: m.settings.team2, score1: m.score1, score2: m.score2, phase: m.phase, map: m.settings.map }] : [];
  });
  const data = {
    version: 1,
    generatedAt: now.toISOString(),
    event: { name: ev.name, venue: ev.venue, startsAt: ev.startsAt, endsAt: ev.endsAt, closed: !!s.closedAt },
    rules: md(s.rules),
    announcements: d.extras.announcements(eventId).map((a) => ({ title: a.title, body: md(a.body), pinned: a.pinned, createdAt: a.createdAt })),
    schedule: d.extras.schedule(eventId).map((i) => ({ at: i.at, title: i.title, kind: i.kind, description: i.description })),
    teams: accepted.map((r) => ({ name: r.team, tag: r.tag, players: r.players.map((p) => p.name) })),
    seating: { rows: s.seatRows, cols: s.seatCols, seats: players.filter((p) => p.seat).map((p) => ({ seat: p.seat, name: p.name, team: p.team })).sort((a, b) => a.seat.localeCompare(b.seat, "en", { numeric: true })) },
    tournaments: tournaments.map(bracket).filter((b) => b !== null),
    live,
    calls: d.extras
      .calls(eventId, 5)
      .map((c) => ({ team1: c.team1, team2: c.team2, text: c.text, seats: c.seats, at: c.createdAt })),
    results: {
      basis: results.basis,
      podiums: results.tournaments.map((t) => ({ tournament: t.name, podium: t.podium, mvp: t.mvp })),
      eventMvp: results.eventMvp,
      bestKd: results.bestKd,
      bestHs: results.bestHs,
    },
  };
  return scrubDeep(data);
}

export type PublicData = ReturnType<typeof buildPublicData>;
