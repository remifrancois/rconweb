import { toSteamId64 } from "./steamid.js";
import type { LanRegPlayer, RosterIssue } from "./lan.js";

export interface RosterLimits {
  min: number;
  max: number;
}

export interface RosterTeam {
  team: string;
  players: LanRegPlayer[];
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Roster checks for one team. `others` are the other registered teams (for players listed twice);
 * `existing` are SteamIDs (any format) of players already in the event, e.g. added by hand.
 */
export function checkRoster(team: RosterTeam, limits: RosterLimits, others: RosterTeam[] = [], existing: string[] = []): RosterIssue[] {
  const issues: RosterIssue[] = [];
  if (team.players.length < limits.min) issues.push({ code: "too_few", detail: `${team.players.length}/${limits.min}` });
  if (team.players.length > limits.max) issues.push({ code: "too_many", detail: `${team.players.length}/${limits.max}` });
  if (others.some((o) => norm(o.team) === norm(team.team))) issues.push({ code: "duplicate_team", detail: team.team });
  const mine = new Set<string>();
  const taken = new Map<string, string>();
  for (const o of others) for (const p of o.players) taken.set(toSteamId64(p.steamId.trim()) ?? "", o.team);
  const inEvent = new Set(existing.map((x) => toSteamId64(x.trim())).filter((x): x is string => !!x));
  for (const p of team.players) {
    if (!p.name.trim()) issues.push({ code: "missing_name", detail: p.steamId });
    if (!p.steamId.trim()) {
      issues.push({ code: "missing_steamid", detail: p.name });
      continue;
    }
    const id = toSteamId64(p.steamId.trim());
    if (!id) {
      issues.push({ code: "invalid_steamid", detail: p.name });
      continue;
    }
    if (mine.has(id)) issues.push({ code: "duplicate_in_team", detail: p.name });
    mine.add(id);
    if (taken.has(id)) issues.push({ code: "duplicate_across", detail: `${p.name} (${taken.get(id)})` });
    if (inEvent.has(id)) issues.push({ code: "already_in_event", detail: p.name });
  }
  return issues;
}

export interface RegistrationDraft {
  team: string;
  tag: string;
  contact: string;
  players: LanRegPlayer[];
}

/**
 * Parses registration CSV: one player per line, `team,player,steamid[,tag,contact]`, separators , ; or tab.
 * Consecutive and non-consecutive lines of the same team are grouped. A header line starting with "team" is skipped.
 */
export function parseRegistrationCsv(text: string): RegistrationDraft[] {
  const teams = new Map<string, RegistrationDraft>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^team\s*[,;\t]/i.test(line)) continue;
    const [team = "", player = "", steamId = "", tag = "", contact = ""] = line.split(/[,;\t]/).map((x) => x.trim());
    if (!team) continue;
    const key = norm(team);
    let d = teams.get(key);
    if (!d) teams.set(key, (d = { team: team.slice(0, 40), tag: tag.slice(0, 8), contact: contact.slice(0, 120), players: [] }));
    if (!d.tag && tag) d.tag = tag.slice(0, 8);
    if (!d.contact && contact) d.contact = contact.slice(0, 120);
    if (player) d.players.push({ name: player.slice(0, 32), steamId: steamId.slice(0, 32) });
  }
  return [...teams.values()];
}
