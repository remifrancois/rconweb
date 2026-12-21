/**
 * Pure tournament engine. Every exported function clones its input (structuredClone) and returns a new
 * value: inputs are never mutated. Invalid input throws TournamentError.
 *
 * Design notes:
 * - Elimination brackets are fully generated up front. Slots of later matches reference their source
 *   with `from`; `propagate()` recomputes those slots from the source results, in array order (the
 *   matches array is always topologically ordered: a match only depends on earlier matches).
 * - Byes: a slot is "dead" when it can never receive a team (empty round-1 slot, or the loser of a bye
 *   match). A match with one dead slot is done with `bye: true` and the other team advances; a match
 *   with two dead slots is done with `bye: true` and winnerId null (it propagates nothing).
 * - Swiss byes count as a win (3 points) with 0 maps played. Byes are never an opponent for Buchholz.
 * - Losers bracket drop-in order: losers of upper round k+1 drop into lower round 2k. For odd k the
 *   order is reversed, for even k the two halves are swapped, so teams do not meet again right away.
 * - Swiss pairing order and score groups come from standings(): teams are grouped by points (equal to
 *   wins when there are no draws). Within a group the top team plays the lowest team it has not met
 *   yet; an odd team floats down to the next group.
 */
import type {
  BestOf,
  BracketKind,
  MapResult,
  SeriesSlot,
  StandingRow,
  Tournament,
  TournamentFormat,
  TournamentMatch,
  TournamentOptions,
  TournamentTeam,
  VetoState,
  VetoStep,
} from "./types.js";

export class TournamentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TournamentError";
  }
}

// ---------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------

const BEST_OFS: readonly number[] = [1, 3, 5];
const SWISS_SEARCH_BUDGET = 200_000;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function isBestOf(v: unknown): v is BestOf {
  return typeof v === "number" && BEST_OFS.includes(v);
}

function isElimination(format: TournamentFormat): boolean {
  return format === "single-elim" || format === "double-elim";
}

function findMatch(t: Tournament, matchId: string): TournamentMatch {
  const m = t.matches.find((x) => x.id === matchId);
  if (!m) throw new TournamentError(`Unknown match "${matchId}"`);
  return m;
}

function slot(teamId: string | null, from?: SeriesSlot["from"]): SeriesSlot {
  return from ? { teamId, from } : { teamId };
}

function newMatch(
  id: string,
  bracket: BracketKind,
  round: number,
  label: string,
  slots: [SeriesSlot, SeriesSlot],
  bestOf: BestOf,
): TournamentMatch {
  return { id, bracket, round, label, slots, bestOf, status: "pending", maps: [], winnerId: null };
}

function makeBye(m: TournamentMatch, winnerId: string | null): void {
  m.bye = true;
  m.status = "done";
  m.winnerId = winnerId;
  m.maps = [];
}

function loserOf(m: TournamentMatch): string | null {
  if (m.status !== "done" || m.bye || m.winnerId === null) return null;
  const [a, b] = [m.slots[0].teamId, m.slots[1].teamId];
  if (m.winnerId === a) return b;
  if (m.winnerId === b) return a;
  return null;
}

function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

/** Classic recursive seed order: [1,2] → [1,4,2,3] → [1,8,4,5,2,7,3,6] … */
function seedOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const len = order.length * 2;
    order = order.flatMap((s) => [s, len + 1 - s]);
  }
  return order;
}

function teamOrder(teams: TournamentTeam[]): TournamentTeam[] {
  return teams
    .map((team, i) => ({ team, i }))
    .sort((a, b) => a.team.seed - b.team.seed || a.i - b.i)
    .map((x) => x.team);
}

function at<T>(arr: readonly T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new TournamentError(`Internal error: index ${i} out of range`);
  return v;
}

function swissRoundCount(t: Tournament): number {
  return t.options.swissRounds ?? Math.ceil(Math.log2(t.teams.length));
}

function latestRound(t: Tournament): number {
  return t.matches.reduce((max, m) => Math.max(max, m.round), 0);
}

// ---------------------------------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------------------------------

function validateInput(format: TournamentFormat, teams: TournamentTeam[], options: TournamentOptions): void {
  if (!["single-elim", "double-elim", "round-robin", "swiss"].includes(format)) {
    throw new TournamentError(`Unknown format "${String(format)}"`);
  }
  if (!Array.isArray(teams) || teams.length < 2) throw new TournamentError("A tournament needs at least 2 teams");
  const ids = new Set<string>();
  for (const team of teams) {
    if (!team.id) throw new TournamentError("Every team needs an id");
    if (ids.has(team.id)) throw new TournamentError(`Duplicate team id "${team.id}"`);
    ids.add(team.id);
    if (!Number.isFinite(team.seed)) throw new TournamentError(`Team "${team.id}" has an invalid seed`);
  }
  if (!isBestOf(options.bestOf)) throw new TournamentError("bestOf must be 1, 3 or 5");
  if (options.finalBestOf !== undefined && !isBestOf(options.finalBestOf)) {
    throw new TournamentError("finalBestOf must be 1, 3 or 5");
  }
  if (format === "round-robin") {
    const groups = options.groups ?? 1;
    if (!Number.isInteger(groups) || groups < 1 || groups > Math.floor(teams.length / 2)) {
      throw new TournamentError(`groups must be an integer between 1 and ${Math.floor(teams.length / 2)}`);
    }
  }
  if (format === "swiss" && options.swissRounds !== undefined) {
    if (!Number.isInteger(options.swissRounds) || options.swissRounds < 1) {
      throw new TournamentError("swissRounds must be a positive integer");
    }
  }
}

function winnersLabel(round: number, rounds: number, index: number, upper: boolean): string {
  const fromEnd = rounds - round;
  const name = fromEnd === 0 ? "final" : fromEnd === 1 ? "semifinal" : fromEnd === 2 ? "quarterfinal" : null;
  if (upper) {
    if (name === "final") return "Upper final";
    if (name) return `Upper ${name} ${index}`;
    return `Upper round ${round} - Match ${index}`;
  }
  if (name === "final") return "Final";
  if (name) return `${name[0]?.toUpperCase()}${name.slice(1)} ${index}`;
  return `Round ${round} - Match ${index}`;
}

/** Winners bracket shared by single and double elimination. Returns the matches and the number of rounds. */
function buildWinners(teams: TournamentTeam[], options: TournamentOptions, upper: boolean): { matches: TournamentMatch[]; rounds: number } {
  const size = nextPow2(teams.length);
  const rounds = Math.log2(size);
  const order = seedOrder(size);
  const matches: TournamentMatch[] = [];
  const finalBestOf = options.finalBestOf ?? options.bestOf;
  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    for (let i = 1; i <= count; i++) {
      const bestOf = !upper && r === rounds ? finalBestOf : options.bestOf;
      let slots: [SeriesSlot, SeriesSlot];
      if (r === 1) {
        const a = teams[at(order, 2 * (i - 1)) - 1];
        const b = teams[at(order, 2 * (i - 1) + 1) - 1];
        slots = [slot(a?.id ?? null), slot(b?.id ?? null)];
      } else {
        slots = [
          slot(null, { matchId: `W${r - 1}-${2 * i - 1}`, result: "winner" }),
          slot(null, { matchId: `W${r - 1}-${2 * i}`, result: "winner" }),
        ];
      }
      matches.push(newMatch(`W${r}-${i}`, "winners", r, winnersLabel(r, rounds, i, upper), slots, bestOf));
    }
  }
  return { matches, rounds };
}

/** Index (1-based) of the upper match whose loser drops into lower drop-in match i of lower round 2k. */
function dropInIndex(k: number, i: number, count: number): number {
  if (count === 1) return 1;
  if (k % 2 === 1) return count + 1 - i;
  return ((i - 1 + count / 2) % count) + 1;
}

function buildLosers(upperRounds: number, size: number, options: TournamentOptions): TournamentMatch[] {
  const matches: TournamentMatch[] = [];
  if (upperRounds < 2) return matches;
  const lowerRounds = 2 * (upperRounds - 1);
  const label = (r: number, i: number): string => (r === lowerRounds ? "Lower final" : `Lower round ${r} - Match ${i}`);
  // Lower round 1: losers of upper round 1, paired.
  for (let i = 1; i <= size / 4; i++) {
    matches.push(
      newMatch(`L1-${i}`, "losers", 1, label(1, i), [
        slot(null, { matchId: `W1-${2 * i - 1}`, result: "loser" }),
        slot(null, { matchId: `W1-${2 * i}`, result: "loser" }),
      ], options.bestOf),
    );
  }
  for (let k = 1; k <= upperRounds - 1; k++) {
    // Drop-in round 2k: lower survivors vs losers of upper round k+1.
    const r = 2 * k;
    const count = size / 2 ** (k + 1);
    for (let i = 1; i <= count; i++) {
      matches.push(
        newMatch(`L${r}-${i}`, "losers", r, label(r, i), [
          slot(null, { matchId: `L${r - 1}-${i}`, result: "winner" }),
          slot(null, { matchId: `W${k + 1}-${dropInIndex(k, i, count)}`, result: "loser" }),
        ], options.bestOf),
      );
    }
    // Consolidation round 2k+1 (none after the last drop-in round).
    if (k < upperRounds - 1) {
      const r2 = r + 1;
      for (let i = 1; i <= count / 2; i++) {
        matches.push(
          newMatch(`L${r2}-${i}`, "losers", r2, label(r2, i), [
            slot(null, { matchId: `L${r}-${2 * i - 1}`, result: "winner" }),
            slot(null, { matchId: `L${r}-${2 * i}`, result: "winner" }),
          ], options.bestOf),
        );
      }
    }
  }
  return matches;
}

function generateElimination(format: "single-elim" | "double-elim", teams: TournamentTeam[], options: TournamentOptions): TournamentMatch[] {
  const upper = format === "double-elim";
  const { matches, rounds } = buildWinners(teams, options, upper);
  const size = 2 ** rounds;
  const finalBestOf = options.finalBestOf ?? options.bestOf;
  if (!upper) {
    if (options.thirdPlace && rounds >= 2) {
      matches.push(
        newMatch("3P", "third-place", rounds, "Third place match", [
          slot(null, { matchId: `W${rounds - 1}-1`, result: "loser" }),
          slot(null, { matchId: `W${rounds - 1}-2`, result: "loser" }),
        ], options.bestOf),
      );
    }
    return matches;
  }
  const losers = buildLosers(rounds, size, options);
  matches.push(...losers);
  const lowerFinal = losers[losers.length - 1];
  const lowerChampion: SeriesSlot["from"] = lowerFinal
    ? { matchId: lowerFinal.id, result: "winner" }
    : { matchId: `W${rounds}-1`, result: "loser" };
  matches.push(
    newMatch("GF", "grand-final", 1, "Grand final", [
      slot(null, { matchId: `W${rounds}-1`, result: "winner" }),
      slot(null, lowerChampion),
    ], finalBestOf),
  );
  if (options.grandFinalReset !== false) {
    // Slot 0 = upper-bracket team (GF loser when a reset is needed), slot 1 = lower-bracket team (GF winner).
    matches.push(
      newMatch("GF2", "grand-final", 2, "Grand final reset", [
        slot(null, { matchId: "GF", result: "loser" }),
        slot(null, { matchId: "GF", result: "winner" }),
      ], finalBestOf),
    );
  }
  return matches;
}

function generateRoundRobin(teams: TournamentTeam[], options: TournamentOptions): TournamentMatch[] {
  const groupCount = options.groups ?? 1;
  const groups: TournamentTeam[][] = Array.from({ length: groupCount }, () => []);
  teams.forEach((team, i) => {
    const row = Math.floor(i / groupCount);
    const col = row % 2 === 0 ? i % groupCount : groupCount - 1 - (i % groupCount);
    at(groups, col).push(team);
  });
  const matches: TournamentMatch[] = [];
  groups.forEach((members, g) => {
    const name = String.fromCharCode(65 + g);
    const arr: (TournamentTeam | null)[] = [...members];
    if (arr.length % 2 === 1) arr.push(null);
    const k = arr.length;
    for (let r = 1; r <= k - 1; r++) {
      let index = 0;
      for (let i = 0; i < k / 2; i++) {
        const a = arr[i];
        const b = arr[k - 1 - i];
        if (!a || !b) continue;
        index++;
        // Alternate the first slot of the fixed team so it is not always listed first.
        const [x, y] = i === 0 && r % 2 === 0 ? [b, a] : [a, b];
        const m = newMatch(`${name}-R${r}-${index}`, "group", r, `Group ${name} - Round ${r} - Match ${index}`, [slot(x.id), slot(y.id)], options.bestOf);
        m.group = name;
        m.status = "ready";
        matches.push(m);
      }
      // Circle method: keep arr[0] fixed, rotate the rest clockwise.
      const last = arr.pop();
      if (last !== undefined) arr.splice(1, 0, last);
    }
  });
  return matches;
}

function swissMatch(round: number, index: number, a: string, b: string | null, bestOf: BestOf): TournamentMatch {
  if (b === null) {
    const m = newMatch(`S${round}-${index}`, "swiss", round, `Round ${round} - Bye`, [slot(a), slot(null)], bestOf);
    makeBye(m, a);
    return m;
  }
  const m = newMatch(`S${round}-${index}`, "swiss", round, `Round ${round} - Match ${index}`, [slot(a), slot(b)], bestOf);
  m.status = "ready";
  return m;
}

function generateSwissRound1(teams: TournamentTeam[], options: TournamentOptions): TournamentMatch[] {
  const ids = teams.map((t) => t.id);
  const byeTeam = ids.length % 2 === 1 ? ids.pop() ?? null : null;
  const half = ids.length / 2;
  const matches: TournamentMatch[] = [];
  for (let i = 0; i < half; i++) matches.push(swissMatch(1, i + 1, at(ids, i), at(ids, i + half), options.bestOf));
  if (byeTeam) matches.push(swissMatch(1, matches.length + 1, byeTeam, null, options.bestOf));
  return matches;
}

export function generateTournament(input: { format: TournamentFormat; teams: TournamentTeam[]; options: TournamentOptions }): Tournament {
  const { format } = input;
  const teams = teamOrder(clone(input.teams));
  const options = clone(input.options);
  validateInput(format, teams, options);
  let matches: TournamentMatch[];
  if (format === "single-elim" || format === "double-elim") matches = generateElimination(format, teams, options);
  else if (format === "round-robin") matches = generateRoundRobin(teams, options);
  else matches = generateSwissRound1(teams, options);
  const t: Tournament = { format, teams, options, matches };
  if (isElimination(format)) {
    for (const m of t.matches) {
      if (m.slots.some((s) => s.from)) continue;
      const [a, b] = [m.slots[0].teamId, m.slots[1].teamId];
      if (a && b) m.status = "ready";
      else makeBye(m, a ?? b);
    }
    propagate(t);
  }
  return t;
}

// ---------------------------------------------------------------------------------------------------
// Propagation
// ---------------------------------------------------------------------------------------------------

type Resolved = { kind: "team"; id: string } | { kind: "dead" } | { kind: "unknown" };

function resolveSlot(t: Tournament, s: SeriesSlot): Resolved {
  if (!s.from) return s.teamId ? { kind: "team", id: s.teamId } : { kind: "dead" };
  const src = findMatch(t, s.from.matchId);
  if (src.status !== "done") return { kind: "unknown" };
  const id = s.from.result === "winner" ? src.winnerId : loserOf(src);
  return id ? { kind: "team", id } : { kind: "dead" };
}

function resetToPending(m: TournamentMatch): void {
  m.status = "pending";
  m.winnerId = null;
  m.maps = [];
  delete m.bye;
}

function setSlotTeams(m: TournamentMatch, a: string | null, b: string | null): void {
  if (m.slots[0].teamId !== a || m.slots[1].teamId !== b) {
    // Any veto was made for the previous teams.
    if (m.veto) m.veto = null;
  }
  m.slots[0].teamId = a;
  m.slots[1].teamId = b;
}

/** Recomputes every slot fed by `from`, and the resulting statuses/byes, in topological order. */
function propagate(t: Tournament): void {
  for (const m of t.matches) {
    if (!m.slots.some((s) => s.from)) continue;
    if (m.id === "GF2" && t.format === "double-elim") {
      propagateReset(t, m);
      continue;
    }
    const [r0, r1] = [resolveSlot(t, m.slots[0]), resolveSlot(t, m.slots[1])];
    const id0 = r0.kind === "team" ? r0.id : null;
    const id1 = r1.kind === "team" ? r1.id : null;
    // A reported (or live) result is kept: correction is only allowed when no dependent match started.
    if (m.status === "live" || (m.status === "done" && !m.bye)) {
      if (id0 !== m.slots[0].teamId || id1 !== m.slots[1].teamId) {
        throw new TournamentError(`Internal error: started match "${m.id}" lost its teams`);
      }
      continue;
    }
    setSlotTeams(m, id0, id1);
    if (r0.kind === "unknown" || r1.kind === "unknown") {
      resetToPending(m);
    } else if (r0.kind === "dead" || r1.kind === "dead") {
      makeBye(m, id0 ?? id1);
    } else {
      delete m.bye;
      m.winnerId = null;
      m.maps = [];
      m.status = "ready";
    }
  }
}

function propagateReset(t: Tournament, gf2: TournamentMatch): void {
  if (gf2.status === "live" || (gf2.status === "done" && !gf2.bye)) return;
  const gf = findMatch(t, "GF");
  if (gf.status !== "done") {
    setSlotTeams(gf2, null, null);
    resetToPending(gf2);
    return;
  }
  const upperTeam = gf.slots[0].teamId;
  if (gf.winnerId === upperTeam || gf.bye) {
    // The upper-bracket team won the grand final: no reset needed.
    setSlotTeams(gf2, null, null);
    makeBye(gf2, gf.winnerId);
    return;
  }
  setSlotTeams(gf2, loserOf(gf), gf.winnerId);
  delete gf2.bye;
  gf2.winnerId = null;
  gf2.maps = [];
  gf2.status = "ready";
}

function isStarted(m: TournamentMatch): boolean {
  return m.status === "live" || (m.status === "done" && !m.bye);
}

/** Ids of every match that depends (transitively) on `matchId` through `from` slots. */
function dependents(t: Tournament, matchId: string): TournamentMatch[] {
  const found = new Map<string, TournamentMatch>();
  const queue = [matchId];
  while (queue.length > 0) {
    const id = queue.shift();
    for (const m of t.matches) {
      if (found.has(m.id)) continue;
      if (m.slots.some((s) => s.from?.matchId === id)) {
        found.set(m.id, m);
        queue.push(m.id);
      }
    }
  }
  return [...found.values()];
}

// ---------------------------------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------------------------------

export function seriesWinner(bestOf: BestOf, maps: MapResult[], team1: string, team2: string): string | null {
  const need = Math.floor(bestOf / 2) + 1;
  let w1 = 0;
  let w2 = 0;
  for (const map of maps) {
    if (map.winnerId === team1) w1++;
    else if (map.winnerId === team2) w2++;
    if (w1 >= need) return team1;
    if (w2 >= need) return team2;
  }
  return null;
}

function validateMaps(t: Tournament, m: TournamentMatch, maps: MapResult[], team1: string, team2: string): string | null {
  if (!Array.isArray(maps) || maps.length === 0) throw new TournamentError("At least one map result is required");
  const drawsAllowed = (t.format === "round-robin" || t.format === "swiss") && m.bestOf === 1;
  for (const map of maps) {
    for (const score of [map.score1, map.score2]) {
      if (!Number.isInteger(score) || score < 0) throw new TournamentError("Map scores must be non-negative integers");
    }
    if (map.winnerId === null) {
      if (map.score1 !== map.score2) throw new TournamentError("A map without a winner must have equal scores");
      if (!drawsAllowed) throw new TournamentError("Draws are only allowed in round robin / swiss BO1 matches");
    } else if (map.winnerId === team1) {
      if (map.score1 < map.score2) throw new TournamentError(`Map ${map.map}: the winner has fewer rounds`);
    } else if (map.winnerId === team2) {
      if (map.score2 < map.score1) throw new TournamentError(`Map ${map.map}: the winner has fewer rounds`);
    } else {
      throw new TournamentError(`Map ${map.map}: winner "${map.winnerId}" is not playing this match`);
    }
  }
  if (drawsAllowed && maps.length === 1 && maps[0]?.winnerId === null) return null;
  for (let i = 1; i <= maps.length; i++) {
    const winner = seriesWinner(m.bestOf, maps.slice(0, i), team1, team2);
    if (winner !== null) {
      if (i < maps.length) throw new TournamentError("The series was already decided before the last map");
      return winner;
    }
  }
  throw new TournamentError(`The maps do not complete a BO${m.bestOf} series`);
}

export function reportSeries(t: Tournament, matchId: string, maps: MapResult[]): Tournament {
  const next = clone(t);
  const newMaps = clone(maps);
  const m = findMatch(next, matchId);
  if (m.bye) throw new TournamentError(`Match "${matchId}" is a bye`);
  if (m.status === "pending") throw new TournamentError(`Match "${matchId}" is not ready`);
  const [team1, team2] = [m.slots[0].teamId, m.slots[1].teamId];
  if (!team1 || !team2) throw new TournamentError(`Match "${matchId}" does not have both teams`);
  const correction = m.status === "done";
  const winner = validateMaps(next, m, newMaps, team1, team2);

  if (correction) {
    if (next.format === "swiss") {
      const later = next.matches.filter((x) => x.round > m.round);
      if (later.some(isStarted)) throw new TournamentError(`Cannot correct "${matchId}": a later round has started`);
      next.matches = next.matches.filter((x) => x.round <= m.round);
    } else {
      const started = dependents(next, matchId).filter(isStarted);
      if (started.length > 0) {
        throw new TournamentError(`Cannot correct "${matchId}": dependent match "${started[0]?.id}" has started`);
      }
    }
  }

  m.maps = newMaps;
  m.winnerId = winner;
  m.status = "done";
  if (isElimination(next.format)) propagate(next);
  if (next.format === "swiss") maybeNextSwissRound(next);
  return next;
}

export function setMatchStatus(t: Tournament, matchId: string, status: "ready" | "live"): Tournament {
  const next = clone(t);
  const m = findMatch(next, matchId);
  if (status === "live") {
    if (m.status !== "ready") throw new TournamentError(`Match "${matchId}" can only go live from ready (is ${m.status})`);
  } else if (status === "ready") {
    if (m.status !== "live") throw new TournamentError(`Match "${matchId}" can only go back to ready from live (is ${m.status})`);
  } else {
    throw new TournamentError(`Invalid status "${String(status)}"`);
  }
  m.status = status;
  return next;
}

// ---------------------------------------------------------------------------------------------------
// Standings
// ---------------------------------------------------------------------------------------------------

interface Acc extends StandingRow {
  seed: number;
  opponents: string[];
}

function computeRows(t: Tournament, matches: TournamentMatch[], teamIds: string[]): Map<string, Acc> {
  const seeds = new Map(t.teams.map((team) => [team.id, team.seed]));
  const rows = new Map<string, Acc>();
  for (const id of teamIds) {
    rows.set(id, {
      teamId: id, played: 0, wins: 0, losses: 0, draws: 0, mapWins: 0, mapLosses: 0,
      roundDiff: 0, points: 0, buchholz: 0, rank: 0, seed: seeds.get(id) ?? Number.MAX_SAFE_INTEGER, opponents: [],
    });
  }
  for (const m of matches) {
    if (m.status !== "done") continue;
    const [a, b] = [m.slots[0].teamId, m.slots[1].teamId];
    if (m.bye) {
      // A bye counts as a win with no maps; it is not an opponent for Buchholz.
      // GF2 marked as a bye means "not needed", which is not a win.
      if (m.id === "GF2" || !m.winnerId) continue;
      const row = rows.get(m.winnerId);
      if (row) { row.played++; row.wins++; row.points += 3; }
      continue;
    }
    if (!a || !b) continue;
    for (const [self, other, idx] of [[a, b, 0], [b, a, 1]] as const) {
      const row = rows.get(self);
      if (!row) continue;
      row.played++;
      row.opponents.push(other);
      if (m.winnerId === null) { row.draws++; row.points += 1; }
      else if (m.winnerId === self) { row.wins++; row.points += 3; }
      else row.losses++;
      for (const map of m.maps) {
        const own = idx === 0 ? map.score1 : map.score2;
        const opp = idx === 0 ? map.score2 : map.score1;
        row.roundDiff += own - opp;
        if (map.winnerId === self) row.mapWins++;
        else if (map.winnerId === other) row.mapLosses++;
      }
    }
  }
  for (const row of rows.values()) {
    row.buchholz = row.opponents.reduce((sum, o) => sum + (rows.get(o)?.wins ?? 0), 0);
  }
  return rows;
}

/** Wins of `a` minus wins of `b` in their direct matches. */
function headToHead(matches: TournamentMatch[], a: string, b: string): number {
  let diff = 0;
  for (const m of matches) {
    if (m.status !== "done" || m.bye) continue;
    const ids = [m.slots[0].teamId, m.slots[1].teamId];
    if (!ids.includes(a) || !ids.includes(b)) continue;
    if (m.winnerId === a) diff++;
    else if (m.winnerId === b) diff--;
  }
  return diff;
}

export function standings(t: Tournament, group?: string): StandingRow[] {
  const matches = group === undefined ? t.matches : t.matches.filter((m) => m.group === group);
  let teamIds: string[];
  if (group === undefined) teamIds = t.teams.map((team) => team.id);
  else {
    const inGroup = new Set(matches.flatMap((m) => m.slots.map((s) => s.teamId)));
    teamIds = t.teams.map((team) => team.id).filter((id) => inGroup.has(id));
  }
  const rows = computeRows(t, matches, teamIds);
  const swiss = t.format === "swiss";
  const primary = (x: Acc, y: Acc): number => y.points - x.points || (swiss ? y.buchholz - x.buchholz : 0);
  const secondary = (x: Acc, y: Acc): number =>
    (y.mapWins - y.mapLosses) - (x.mapWins - x.mapLosses) || y.roundDiff - x.roundDiff || x.seed - y.seed;
  const sorted = [...rows.values()].sort((x, y) => primary(x, y) || secondary(x, y));
  // Head-to-head between exactly two teams tied on points (round robin).
  if (t.format === "round-robin") {
    for (let i = 0; i < sorted.length; ) {
      let j = i + 1;
      while (j < sorted.length && primary(at(sorted, i), at(sorted, j)) === 0) j++;
      if (j - i === 2) {
        const [x, y] = [at(sorted, i), at(sorted, i + 1)];
        if (headToHead(matches, x.teamId, y.teamId) < 0) { sorted[i] = y; sorted[i + 1] = x; }
      }
      i = j;
    }
  }
  return sorted.map((r, i) => ({
    teamId: r.teamId, played: r.played, wins: r.wins, losses: r.losses, draws: r.draws, mapWins: r.mapWins,
    mapLosses: r.mapLosses, roundDiff: r.roundDiff, points: r.points, buchholz: r.buchholz, rank: i + 1,
  }));
}

// ---------------------------------------------------------------------------------------------------
// Swiss pairing
// ---------------------------------------------------------------------------------------------------

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Backtracking pairing over teams sorted by standing. The first unpaired team prefers, in order: the
 * lowest remaining team of its own score group, going up, then the teams of lower groups top-down
 * (float down). Returns null when no pairing without rematch exists (or the search budget is spent).
 */
function searchPairing(order: string[], points: Map<string, number>, played: Set<string>, allowRematch: boolean): [string, string][] | null {
  let budget = SWISS_SEARCH_BUDGET;
  const rec = (rest: string[]): [string, string][] | null => {
    if (rest.length === 0) return [];
    if (--budget < 0) return null;
    const [x, ...others] = rest;
    if (x === undefined) return [];
    const px = points.get(x) ?? 0;
    const same = others.filter((o) => (points.get(o) ?? 0) === px).reverse();
    const lower = others.filter((o) => (points.get(o) ?? 0) !== px);
    for (const y of [...same, ...lower]) {
      if (!allowRematch && played.has(pairKey(x, y))) continue;
      const sub = rec(others.filter((o) => o !== y));
      if (sub) return [[x, y], ...sub];
      if (budget < 0) return null;
    }
    return null;
  };
  return rec(order);
}

function maybeNextSwissRound(t: Tournament): void {
  const round = latestRound(t);
  if (round >= swissRoundCount(t)) return;
  if (!t.matches.filter((m) => m.round === round).every((m) => m.status === "done")) return;
  const rows = standings(t);
  const order = rows.map((r) => r.teamId);
  const points = new Map(rows.map((r) => [r.teamId, r.points]));
  const played = new Set<string>();
  const hadBye = new Set<string>();
  for (const m of t.matches) {
    const [a, b] = [m.slots[0].teamId, m.slots[1].teamId];
    if (m.bye) { if (m.winnerId) hadBye.add(m.winnerId); continue; }
    if (a && b) played.add(pairKey(a, b));
  }
  let pairs: [string, string][] | null = null;
  let byeTeam: string | null = null;
  if (order.length % 2 === 1) {
    const fresh = [...order].reverse().filter((id) => !hadBye.has(id));
    const candidates = fresh.length > 0 ? fresh : [...order].reverse();
    for (const c of candidates) {
      pairs = searchPairing(order.filter((id) => id !== c), points, played, false);
      if (pairs) { byeTeam = c; break; }
    }
    if (!pairs) {
      byeTeam = at(candidates, 0);
      const rest = order.filter((id) => id !== byeTeam);
      pairs = searchPairing(rest, points, played, true);
    }
  } else {
    pairs = searchPairing(order, points, played, false) ?? searchPairing(order, points, played, true);
  }
  if (!pairs) throw new TournamentError("Internal error: swiss pairing failed");
  const r = round + 1;
  pairs.forEach(([a, b], i) => t.matches.push(swissMatch(r, i + 1, a, b, t.options.bestOf)));
  if (byeTeam) t.matches.push(swissMatch(r, pairs.length + 1, byeTeam, null, t.options.bestOf));
}

// ---------------------------------------------------------------------------------------------------
// Veto
// ---------------------------------------------------------------------------------------------------

export function vetoSequence(bestOf: BestOf, poolSize: number): VetoStep[] {
  if (!isBestOf(bestOf)) throw new TournamentError("bestOf must be 1, 3 or 5");
  if (!Number.isInteger(poolSize)) throw new TournamentError("Invalid pool size");
  const steps: VetoStep[] = [];
  const bans = (count: number): void => {
    for (let i = 0; i < count; i++) steps.push({ action: "ban", team: i % 2 === 0 ? 0 : 1 });
  };
  if (bestOf === 1) {
    if (poolSize < 2) throw new TournamentError("A BO1 veto needs at least 2 maps");
    bans(poolSize - 1);
  } else if (bestOf === 3) {
    if (poolSize < 5) throw new TournamentError("A BO3 veto needs at least 5 maps");
    steps.push({ action: "ban", team: 0 }, { action: "ban", team: 1 }, { action: "pick", team: 0 }, { action: "pick", team: 1 });
    bans(poolSize - 5);
  } else {
    if (poolSize < 7) throw new TournamentError("A BO5 veto needs at least 7 maps");
    // Two bans with the standard 7-map pool; larger pools add alternating bans before the picks.
    bans(poolSize - 5);
    steps.push({ action: "pick", team: 0 }, { action: "pick", team: 1 }, { action: "pick", team: 0 }, { action: "pick", team: 1 });
  }
  steps.push({ action: "decider", team: null });
  return steps;
}

export function startVeto(bestOf: BestOf, pool: string[]): VetoState {
  const unique = [...new Set(pool.map((m) => m.trim()).filter((m) => m.length > 0))];
  if (unique.length < bestOf) throw new TournamentError(`The map pool needs at least ${bestOf} maps`);
  return { pool: unique, steps: vetoSequence(bestOf, unique.length), done: [] };
}

export function applyVeto(veto: VetoState, team: 0 | 1, map: string): VetoState {
  const next = clone(veto);
  const step = next.steps[next.done.length];
  if (!step || step.action === "decider") throw new TournamentError("The veto is already complete");
  if (step.team !== team) throw new TournamentError(`It is team ${step.team === null ? "-" : step.team + 1}'s turn`);
  if (!next.pool.includes(map)) throw new TournamentError(`Map "${map}" is not in the pool`);
  if (next.done.some((d) => d.map === map)) throw new TournamentError(`Map "${map}" was already used`);
  next.done.push({ action: step.action, team, map });
  const following = next.steps[next.done.length];
  if (following?.action === "decider") {
    const remaining = next.pool.filter((p) => !next.done.some((d) => d.map === p));
    const last = remaining[0];
    if (remaining.length !== 1 || last === undefined) throw new TournamentError("Internal error: veto pool mismatch");
    next.done.push({ action: "decider", team: null, map: last });
  }
  return next;
}

export function vetoMaps(veto: VetoState): string[] {
  if (veto.done.length < veto.steps.length) throw new TournamentError("The veto is not complete");
  return [
    ...veto.done.filter((d) => d.action === "pick").map((d) => d.map),
    ...veto.done.filter((d) => d.action === "decider").map((d) => d.map),
  ];
}

// ---------------------------------------------------------------------------------------------------
// End of tournament
// ---------------------------------------------------------------------------------------------------

/**
 * Elimination: every match is done (final, third-place match, and GF2 which becomes a bye when not
 * needed). Round robin: all matches done. Swiss: all rounds generated and done.
 */
export function isFinished(t: Tournament): boolean {
  if (t.matches.length === 0 || !t.matches.every((m) => m.status === "done")) return false;
  if (t.format === "swiss") return latestRound(t) >= swissRoundCount(t);
  return true;
}

export function champion(t: Tournament): string | null {
  if (t.format === "single-elim") {
    const finalRound = t.matches.filter((m) => m.bracket === "winners").reduce((max, m) => Math.max(max, m.round), 0);
    const final = t.matches.find((m) => m.id === `W${finalRound}-1`);
    return final?.status === "done" ? final.winnerId : null;
  }
  if (t.format === "double-elim") {
    const gf2 = t.matches.find((m) => m.id === "GF2");
    if (gf2) return gf2.status === "done" ? gf2.winnerId : null;
    const gf = t.matches.find((m) => m.id === "GF");
    return gf?.status === "done" ? gf.winnerId : null;
  }
  if (!isFinished(t)) return null;
  return standings(t)[0]?.teamId ?? null;
}
