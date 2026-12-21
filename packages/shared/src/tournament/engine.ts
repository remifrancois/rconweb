// CONTRACT STUB — implemented by the tournament engine work. Signatures are fixed; do not change them.
import type { BestOf, MapResult, StandingRow, Tournament, TournamentFormat, TournamentOptions, TournamentTeam, VetoState, VetoStep } from "./types.js";

export class TournamentError extends Error {}

/** Builds the full bracket (swiss: only round 1). Teams are ordered by seed. */
export function generateTournament(_input: { format: TournamentFormat; teams: TournamentTeam[]; options: TournamentOptions }): Tournament {
  throw new TournamentError("not implemented");
}

/**
 * Records the final result of a series and propagates winners/losers. For swiss, generates the next
 * round when the current one is complete. Throws TournamentError on invalid input.
 */
export function reportSeries(_t: Tournament, _matchId: string, _maps: MapResult[]): Tournament {
  throw new TournamentError("not implemented");
}

/** Marks a match live/ready again (e.g. when a server is assigned or the result is cleared). */
export function setMatchStatus(_t: Tournament, _matchId: string, _status: "ready" | "live"): Tournament {
  throw new TournamentError("not implemented");
}

/** Winner of a series from its maps, or null if not decided yet. */
export function seriesWinner(_bestOf: BestOf, _maps: MapResult[], _team1: string, _team2: string): string | null {
  throw new TournamentError("not implemented");
}

/** Standings for round robin (per group when `group` is given) and swiss. */
export function standings(_t: Tournament, _group?: string): StandingRow[] {
  throw new TournamentError("not implemented");
}

export function vetoSequence(_bestOf: BestOf, _poolSize: number): VetoStep[] {
  throw new TournamentError("not implemented");
}

export function startVeto(_bestOf: BestOf, _pool: string[]): VetoState {
  throw new TournamentError("not implemented");
}

/** Applies the next veto step. `team` must match the step's team. The decider is filled automatically. */
export function applyVeto(_veto: VetoState, _team: 0 | 1, _map: string): VetoState {
  throw new TournamentError("not implemented");
}

/** Maps to play, in order, once the veto is complete. */
export function vetoMaps(_veto: VetoState): string[] {
  throw new TournamentError("not implemented");
}

export function isFinished(_t: Tournament): boolean {
  throw new TournamentError("not implemented");
}

/** Team id of the champion (elimination formats) or the rank-1 team (round robin / swiss) once finished. */
export function champion(_t: Tournament): string | null {
  throw new TournamentError("not implemented");
}
