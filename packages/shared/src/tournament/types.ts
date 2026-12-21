/**
 * Tournament model shared by the server (orchestration, storage) and the web app (bracket rendering).
 * The engine (./engine.ts) is pure: every function takes a Tournament and returns a new one.
 */

export type TournamentFormat = "single-elim" | "double-elim" | "round-robin" | "swiss";
export type BestOf = 1 | 3 | 5;

export interface TournamentPlayer {
  name: string;
  steamId?: string;
}

export interface TournamentTeam {
  /** Stable id, unique within the tournament (e.g. "t1"). */
  id: string;
  name: string;
  tag?: string;
  /** 1 = best seed. */
  seed: number;
  players: TournamentPlayer[];
}

export interface SeriesSlot {
  teamId: string | null;
  /** Where the team comes from when it is not known yet (bracket progression). */
  from?: { matchId: string; result: "winner" | "loser" };
}

export interface MapResult {
  map: string;
  score1: number;
  score2: number;
  /** Team id of the map winner, null for a draw (round robin / swiss BO1 only). */
  winnerId: string | null;
  /** MatchState id of the panel match that produced this result, if any. */
  matchStateId?: number;
}

export type VetoAction = "ban" | "pick" | "decider";

export interface VetoStep {
  action: VetoAction;
  /** 0 = slot 1 team, 1 = slot 2 team, null = automatic (decider). */
  team: 0 | 1 | null;
}

export interface VetoState {
  pool: string[];
  steps: VetoStep[];
  done: { action: VetoAction; team: 0 | 1 | null; map: string }[];
}

export type MatchStatus = "pending" | "ready" | "live" | "done";
export type BracketKind = "winners" | "losers" | "grand-final" | "third-place" | "group" | "swiss";

export interface TournamentMatch {
  /** Stable id, e.g. "W1-1", "L2-3", "GF", "GF2", "3P", "A-R1-2", "S2-4". */
  id: string;
  bracket: BracketKind;
  /** 1-based round within its bracket (or swiss round). */
  round: number;
  /** Round robin group name ("A", "B"…). */
  group?: string;
  /** Human label, e.g. "Quarterfinal 1", "Lower round 2", "Grand final". */
  label: string;
  slots: [SeriesSlot, SeriesSlot];
  bestOf: BestOf;
  /** pending = a team is unknown, ready = both known, live = being played, done = winner known. */
  status: MatchStatus;
  maps: MapResult[];
  winnerId: string | null;
  /** True when one slot is a bye: the other team advances without playing. */
  bye?: boolean;
  // Orchestration (set by the server, ignored by the engine):
  serverId?: number | null;
  veto?: VetoState | null;
}

export interface TournamentOptions {
  bestOf: BestOf;
  /** Series length of the final(s). Defaults to bestOf. */
  finalBestOf?: BestOf;
  /** Double elimination: play a second grand final if the lower-bracket team wins the first. Default true. */
  grandFinalReset?: boolean;
  /** Single elimination: add a third-place match. Default false. */
  thirdPlace?: boolean;
  /** Round robin: number of groups (teams are snake-seeded into groups). Default 1. */
  groups?: number;
  /** Swiss: number of rounds. Default ceil(log2(teams)). */
  swissRounds?: number;
  /** Map pool used for vetoes. */
  mapPool: string[];
}

export interface Tournament {
  format: TournamentFormat;
  teams: TournamentTeam[];
  options: TournamentOptions;
  matches: TournamentMatch[];
}

export interface StandingRow {
  teamId: string;
  played: number;
  wins: number;
  losses: number;
  draws: number;
  mapWins: number;
  mapLosses: number;
  /** Sum of round differences over all maps. */
  roundDiff: number;
  /** 3 per win, 1 per draw (round robin / swiss). */
  points: number;
  /** Swiss tie-break: sum of opponents' wins. */
  buchholz: number;
  rank: number;
}
