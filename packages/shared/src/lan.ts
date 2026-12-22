/** LAN event extras shared by the server and the web app: schedule, match calls, registrations, news, archive. */

export const SCHEDULE_KINDS = ["doors", "checkin-close", "round", "break", "final", "prizegiving", "custom"] as const;
export type LanScheduleKind = (typeof SCHEDULE_KINDS)[number];

export interface LanScheduleItem {
  id: number;
  eventId: number;
  /** ISO time. */
  at: string;
  title: string;
  kind: LanScheduleKind;
  description: string;
  /** Link to a tournament round / match (kind "round" or "final"). */
  tournamentId: number | null;
  matchId: string | null;
  /** Announce this many minutes before `at` (0 = at the start time); null = no reminder. */
  announceMin: number | null;
  /** When the reminder fired (it fires once). */
  announcedAt: string | null;
}

export interface LanMatchCall {
  id: number;
  eventId: number;
  team1: string;
  team2: string;
  /** Free text shown after the teams, e.g. "Final". */
  text: string;
  serverId: number | null;
  /** Seats text, e.g. "C1-C5 / D1-D5". */
  seats: string;
  tournamentId: number | null;
  matchId: string | null;
  allServers: boolean;
  /** The call stays highlighted on the wall for this many minutes. */
  ttlMin: number;
  createdAt: string;
  createdBy: string;
  ackAt: string | null;
}

export const REG_STATUSES = ["pending", "accepted", "rejected", "waitlist"] as const;
export type LanRegStatus = (typeof REG_STATUSES)[number];

export interface LanRegPlayer {
  name: string;
  /** As typed (STEAM_0:x:y, [U:1:n] or 64-bit). */
  steamId: string;
}

export type RosterIssueCode = "too_few" | "too_many" | "invalid_steamid" | "missing_steamid" | "duplicate_in_team" | "duplicate_across" | "already_in_event" | "duplicate_team" | "missing_name";

export interface RosterIssue {
  code: RosterIssueCode;
  /** Player name or other value the issue is about. */
  detail: string;
}

export interface LanRegistration {
  id: number;
  eventId: number;
  team: string;
  tag: string;
  /** Private: never exported. */
  contact: string;
  tournamentId: number | null;
  status: LanRegStatus;
  note: string;
  players: LanRegPlayer[];
  /** LAN players created when accepted. */
  playerIds: number[];
  createdAt: string;
  decidedAt: string | null;
  issues: RosterIssue[];
}

export interface LanAnnouncement {
  id: number;
  eventId: number;
  title: string;
  body: string;
  pinned: boolean;
  createdAt: string;
}

export interface LanSettings {
  eventId: number;
  slug: string;
  rules: string;
  seatRows: number;
  seatCols: number;
  teamMin: number;
  teamMax: number;
  closedAt: string | null;
  /** 0 = off. */
  autoPublishMin: number;
  lastPublishedAt: string | null;
  /** When the rank baseline for MVPs was captured. */
  baselineAt: string | null;
}

export type LanSettingsInput = Pick<LanSettings, "rules" | "seatRows" | "seatCols" | "teamMin" | "teamMax" | "autoPublishMin">;

export interface LanPodiumEntry {
  place: 1 | 2 | 3;
  team: string;
}

export interface LanMvp {
  name: string;
  team: string;
  kills: number;
  deaths: number;
  headshots: number;
  rounds: number;
  /** Skill points gained (or current skill when basis is "lifetime"). */
  skill: number;
}

export interface LanTournamentResult {
  tournamentId: number;
  name: string;
  finished: boolean;
  podium: LanPodiumEntry[];
  mvp: LanMvp | null;
}

export interface LanDemo {
  tournamentId: number;
  matchId: string;
  map: string;
  /** Name given to `tv_record`. The file stays on the game server. */
  name: string;
}

export interface LanResults {
  basis: "delta" | "lifetime";
  tournaments: LanTournamentResult[];
  eventMvp: LanMvp | null;
  bestKd: LanMvp | null;
  bestHs: LanMvp | null;
  demos: LanDemo[];
  demoNote: string;
  /** Set once the event is closed: the results below are frozen. */
  frozenAt: string | null;
}

export interface LanPublishInfo {
  slug: string;
  dir: string;
  files: string[];
  publishedAt: string;
}

const SLUG_MAX = 40;
/** URL- and path-safe slug for an event; unique through the id suffix. */
export function eventSlug(name: string, id: number): string {
  const base = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/, "");
  return `${base || "event"}-${id}`;
}
