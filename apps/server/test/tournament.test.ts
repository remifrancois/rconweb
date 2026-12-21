import { describe, expect, it } from "vitest";
import {
  TournamentError,
  applyVeto as rawApplyVeto,
  champion,
  generateTournament as rawGenerate,
  isFinished,
  reportSeries as rawReport,
  seriesWinner,
  setMatchStatus as rawSetStatus,
  standings,
  startVeto,
  vetoMaps,
  vetoSequence,
} from "@rcon/shared";
import type { BestOf, MapResult, Tournament, TournamentFormat, TournamentMatch, TournamentOptions, TournamentTeam, VetoState } from "@rcon/shared";

// ---------------------------------------------------------------------------------------------------
// Helpers. Every engine call goes through a wrapper that checks the input was not mutated.
// ---------------------------------------------------------------------------------------------------

function pure<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  return (...args: A) => {
    const snapshot = structuredClone(args);
    try {
      return fn(...args);
    } finally {
      expect(args).toEqual(snapshot);
    }
  };
}

const generateTournament = pure(rawGenerate);
const reportSeries = pure(rawReport);
const setMatchStatus = pure(rawSetStatus);
const applyVeto = pure(rawApplyVeto);

const POOL = ["de_dust2", "de_mirage", "de_inferno", "de_nuke", "de_overpass", "de_ancient", "de_anubis"];

function makeTeams(n: number): TournamentTeam[] {
  return Array.from({ length: n }, (_, i) => ({ id: `t${i + 1}`, name: `Team ${i + 1}`, seed: i + 1, players: [] }));
}

function gen(format: TournamentFormat, n: number, options: Partial<TournamentOptions> = {}): Tournament {
  return generateTournament({ format, teams: makeTeams(n), options: { bestOf: 1, mapPool: POOL, ...options } });
}

function match(t: Tournament, id: string): TournamentMatch {
  const m = t.matches.find((x) => x.id === id);
  if (!m) throw new Error(`no match ${id}`);
  return m;
}

function teamsOf(m: TournamentMatch): [string, string] {
  const [a, b] = [m.slots[0].teamId, m.slots[1].teamId];
  if (!a || !b) throw new Error(`match ${m.id} lacks teams`);
  return [a, b];
}

/** A map won by `winner` (13-7 style, scores in slot order). */
function mapFor(m: TournamentMatch, winner: string, map = "de_dust2", loserRounds = 7): MapResult {
  const [a] = teamsOf(m);
  return winner === a
    ? { map, score1: 13, score2: loserRounds, winnerId: winner }
    : { map, score1: loserRounds, score2: 13, winnerId: winner };
}

/** Clean sweep for `winner` in the match's series length. */
function sweep(m: TournamentMatch, winner: string): MapResult[] {
  const need = Math.floor(m.bestOf / 2) + 1;
  return Array.from({ length: need }, (_, i) => mapFor(m, winner, POOL[i] ?? "de_dust2"));
}

function win(t: Tournament, id: string, winner: string): Tournament {
  return reportSeries(t, id, sweep(match(t, id), winner));
}

function seedOf(t: Tournament, id: string): number {
  return t.teams.find((x) => x.id === id)?.seed ?? Infinity;
}

const higherSeed = (t: Tournament, m: TournamentMatch): string => {
  const [a, b] = teamsOf(m);
  return seedOf(t, a) < seedOf(t, b) ? a : b;
};

/** Plays every ready match (in array order) until none is left. */
function playOut(t: Tournament, pick: (t: Tournament, m: TournamentMatch) => string = higherSeed): Tournament {
  for (let guard = 0; guard < 1000; guard++) {
    const m = t.matches.find((x) => x.status === "ready");
    if (!m) return t;
    t = win(t, m.id, pick(t, m));
  }
  throw new Error("playOut did not terminate");
}

function losses(t: Tournament): Map<string, number> {
  const out = new Map(t.teams.map((x) => [x.id, 0]));
  for (const m of t.matches) {
    if (m.status !== "done" || m.bye || !m.winnerId) continue;
    for (const s of m.slots) if (s.teamId && s.teamId !== m.winnerId) out.set(s.teamId, (out.get(s.teamId) ?? 0) + 1);
  }
  return out;
}

function pairKey(a: string, b: string): string {
  return [a, b].sort().join("|");
}

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------------

describe("generateTournament validation", () => {
  it("rejects invalid input", () => {
    expect(() => gen("single-elim", 1)).toThrow(TournamentError);
    expect(() => generateTournament({ format: "single-elim", teams: [...makeTeams(2), { id: "t1", name: "dup", seed: 3, players: [] }], options: { bestOf: 1, mapPool: POOL } })).toThrow(/Duplicate/);
    expect(() => gen("single-elim", 4, { bestOf: 2 as BestOf })).toThrow(TournamentError);
    expect(() => gen("round-robin", 4, { groups: 3 })).toThrow(TournamentError);
    expect(() => gen("round-robin", 4, { groups: 0 })).toThrow(TournamentError);
    expect(() => gen("swiss", 4, { swissRounds: 0 })).toThrow(TournamentError);
  });

  it("sorts teams by seed", () => {
    const teams = makeTeams(4).reverse();
    const t = generateTournament({ format: "single-elim", teams, options: { bestOf: 1, mapPool: POOL } });
    expect(t.teams.map((x) => x.id)).toEqual(["t1", "t2", "t3", "t4"]);
    expect(teamsOf(match(t, "W1-1"))).toEqual(["t1", "t4"]);
  });

  it("rejects unknown match ids", () => {
    const t = gen("single-elim", 4);
    expect(() => reportSeries(t, "nope", [])).toThrow(/Unknown match/);
    expect(() => setMatchStatus(t, "nope", "live")).toThrow(/Unknown match/);
  });
});

// ---------------------------------------------------------------------------------------------------
// Single elimination
// ---------------------------------------------------------------------------------------------------

describe("single elimination", () => {
  it("runs an 8-team bracket to a champion", () => {
    let t = gen("single-elim", 8);
    expect(t.matches.map((m) => m.id)).toEqual(["W1-1", "W1-2", "W1-3", "W1-4", "W2-1", "W2-2", "W3-1"]);
    expect(t.matches.slice(0, 4).map((m) => teamsOf(m))).toEqual([["t1", "t8"], ["t4", "t5"], ["t2", "t7"], ["t3", "t6"]]);
    expect(match(t, "W1-2").label).toBe("Quarterfinal 2");
    expect(match(t, "W2-1").label).toBe("Semifinal 1");
    expect(match(t, "W3-1").label).toBe("Final");
    expect(match(t, "W2-1").slots[0].from).toEqual({ matchId: "W1-1", result: "winner" });
    expect(match(t, "W2-1").status).toBe("pending");
    expect(t.matches.every((m) => !m.bye)).toBe(true);

    t = win(t, "W1-1", "t1");
    expect(match(t, "W2-1").slots[0].teamId).toBe("t1");
    expect(match(t, "W2-1").status).toBe("pending");
    t = win(t, "W1-2", "t5");
    expect(match(t, "W2-1").status).toBe("ready");
    expect(isFinished(t)).toBe(false);
    expect(champion(t)).toBeNull();
    t = playOut(t);
    expect(teamsOf(match(t, "W3-1"))).toEqual(["t1", "t2"]);
    expect(isFinished(t)).toBe(true);
    expect(champion(t)).toBe("t1");
  });

  it("gives byes to the top seeds with 6 teams and propagates them", () => {
    let t = gen("single-elim", 6);
    const w11 = match(t, "W1-1");
    expect(w11).toMatchObject({ bye: true, status: "done", winnerId: "t1", maps: [] });
    expect(match(t, "W1-3")).toMatchObject({ bye: true, status: "done", winnerId: "t2" });
    expect(match(t, "W1-2").status).toBe("ready");
    expect(match(t, "W1-4").status).toBe("ready");
    expect(match(t, "W2-1").slots[0].teamId).toBe("t1");
    expect(match(t, "W2-2").slots[0].teamId).toBe("t2");
    expect(match(t, "W2-1").status).toBe("pending");
    expect(() => reportSeries(t, "W1-1", [{ map: "x", score1: 13, score2: 0, winnerId: "t1" }])).toThrow(/bye/);
    t = playOut(t);
    expect(champion(t)).toBe("t1");
    expect(t.matches.every((m) => m.status === "done")).toBe(true);
  });

  it("handles 2 teams (just a final)", () => {
    let t = gen("single-elim", 2, { bestOf: 1, finalBestOf: 3 });
    expect(t.matches).toHaveLength(1);
    expect(match(t, "W1-1")).toMatchObject({ label: "Final", bestOf: 3, status: "ready" });
    t = win(t, "W1-1", "t2");
    expect(isFinished(t)).toBe(true);
    expect(champion(t)).toBe("t2");
  });

  it("uses finalBestOf only for the final", () => {
    const t = gen("single-elim", 8, { bestOf: 1, finalBestOf: 5 });
    expect(match(t, "W3-1").bestOf).toBe(5);
    expect(match(t, "W2-1").bestOf).toBe(1);
  });

  it("plays a third-place match between semifinal losers", () => {
    let t = gen("single-elim", 8, { thirdPlace: true });
    expect(match(t, "3P")).toMatchObject({ bracket: "third-place", status: "pending" });
    expect(match(t, "3P").slots.map((s) => s.from)).toEqual([
      { matchId: "W2-1", result: "loser" },
      { matchId: "W2-2", result: "loser" },
    ]);
    t = playOut(t, (tt, m) => (m.id === "3P" ? "t4" : higherSeed(tt, m)));
    expect(teamsOf(match(t, "3P"))).toEqual(["t4", "t3"]);
    expect(match(t, "3P").winnerId).toBe("t4");
    expect(champion(t)).toBe("t1");
    expect(isFinished(t)).toBe(true);
  });

  it("third-place match becomes a bye when a semifinal was a bye", () => {
    let t = gen("single-elim", 3, { thirdPlace: true });
    t = playOut(t);
    expect(match(t, "3P")).toMatchObject({ bye: true, status: "done", winnerId: "t3" });
    expect(champion(t)).toBe("t1");
  });

  it("seeds 1 and 2 can only meet in the final", () => {
    for (let n = 3; n <= 32; n++) {
      let t = gen("single-elim", n);
      t = playOut(t);
      const meetings = t.matches.filter((m) => !m.bye && m.slots.every((s) => s.teamId === "t1" || s.teamId === "t2"));
      expect(meetings.map((m) => m.label)).toEqual(["Final"]);
      expect(champion(t)).toBe("t1");
    }
  });

  it("validates BO3 series", () => {
    const t = gen("single-elim", 2, { bestOf: 3 });
    const m = match(t, "W1-1");
    const a = mapFor(m, "t1", "de_dust2");
    const b = mapFor(m, "t2", "de_mirage");
    expect(() => reportSeries(t, "W1-1", [a, mapFor(m, "t1", "de_mirage"), mapFor(m, "t2", "de_nuke")])).toThrow(/already decided/);
    expect(() => reportSeries(t, "W1-1", [a, mapFor(m, "t1"), mapFor(m, "t1")])).toThrow(/already decided/);
    expect(() => reportSeries(t, "W1-1", [a])).toThrow(/do not complete/);
    expect(() => reportSeries(t, "W1-1", [a, b])).toThrow(/do not complete/);
    expect(() => reportSeries(t, "W1-1", [])).toThrow(TournamentError);
    expect(() => reportSeries(t, "W1-1", [{ map: "x", score1: 13, score2: 3, winnerId: "t9" }])).toThrow(/not playing/);
    expect(() => reportSeries(t, "W1-1", [{ map: "x", score1: 3, score2: 13, winnerId: "t1" }, a])).toThrow(/fewer rounds/);
    expect(() => reportSeries(t, "W1-1", [{ map: "x", score1: 12, score2: 12, winnerId: null }, a, a])).toThrow(/Draws/);
    const done = reportSeries(t, "W1-1", [a, b, mapFor(m, "t1", "de_nuke")]);
    expect(match(done, "W1-1")).toMatchObject({ status: "done", winnerId: "t1" });
    expect(match(done, "W1-1").maps).toHaveLength(3);
    const sweepDone = reportSeries(t, "W1-1", [b, mapFor(m, "t2", "de_nuke")]);
    expect(champion(sweepDone)).toBe("t2");
  });

  it("rejects reports on pending matches", () => {
    const t = gen("single-elim", 4);
    expect(() => reportSeries(t, "W2-1", [{ map: "x", score1: 13, score2: 0, winnerId: "t1" }])).toThrow(/not ready/);
  });
});

describe("seriesWinner", () => {
  const m = (w: string | null): MapResult => ({ map: "x", score1: 0, score2: 0, winnerId: w });
  it("decides once a team has more than bestOf/2 maps", () => {
    expect(seriesWinner(1, [m("a")], "a", "b")).toBe("a");
    expect(seriesWinner(1, [m(null)], "a", "b")).toBeNull();
    expect(seriesWinner(3, [m("a"), m("b")], "a", "b")).toBeNull();
    expect(seriesWinner(3, [m("a"), m("b"), m("b")], "a", "b")).toBe("b");
    expect(seriesWinner(3, [m(null), m("a"), m(null), m("a")], "a", "b")).toBe("a");
    expect(seriesWinner(5, [m("a"), m("a"), m("b"), m("a")], "a", "b")).toBe("a");
    expect(seriesWinner(5, [m("a"), m("a"), m("a")], "a", "b")).toBe("a");
    expect(seriesWinner(5, [m("a"), m("a")], "a", "b")).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------
// Double elimination
// ---------------------------------------------------------------------------------------------------

function checkDoubleElimEnd(t: Tournament): void {
  expect(isFinished(t)).toBe(true);
  expect(t.matches.every((m) => m.status === "done")).toBe(true);
  const champ = champion(t);
  expect(champ).not.toBeNull();
  for (const [team, n] of losses(t)) {
    if (team === champ) expect(n).toBeLessThanOrEqual(1);
    else expect(n).toBe(2);
  }
}

describe("double elimination", () => {
  it("builds the 4-team structure", () => {
    const t = gen("double-elim", 4);
    expect(t.matches.map((m) => m.id)).toEqual(["W1-1", "W1-2", "W2-1", "L1-1", "L2-1", "GF", "GF2"]);
    expect(match(t, "W2-1").label).toBe("Upper final");
    expect(match(t, "L1-1").label).toBe("Lower round 1 - Match 1");
    expect(match(t, "L2-1").label).toBe("Lower final");
    expect(match(t, "GF").label).toBe("Grand final");
    expect(match(t, "GF2").label).toBe("Grand final reset");
    expect(match(t, "L2-1").slots[1].from).toEqual({ matchId: "W2-1", result: "loser" });
  });

  it("4 teams: lower-bracket team wins GF, the reset is played", () => {
    let t = gen("double-elim", 4);
    t = win(t, "W1-1", "t1");
    t = win(t, "W1-2", "t2");
    expect(teamsOf(match(t, "L1-1"))).toEqual(["t4", "t3"]);
    t = win(t, "W2-1", "t1");
    t = win(t, "L1-1", "t3");
    t = win(t, "L2-1", "t3");
    expect(teamsOf(match(t, "GF"))).toEqual(["t1", "t3"]);
    expect(match(t, "GF2").status).toBe("pending");
    t = win(t, "GF", "t3");
    expect(match(t, "GF2")).toMatchObject({ status: "ready" });
    expect(teamsOf(match(t, "GF2"))).toEqual(["t1", "t3"]);
    expect(isFinished(t)).toBe(false);
    expect(champion(t)).toBeNull();
    t = win(t, "GF2", "t3");
    expect(champion(t)).toBe("t3");
    checkDoubleElimEnd(t);
  });

  it("4 teams: upper-bracket team wins GF, the reset becomes a bye", () => {
    let t = gen("double-elim", 4);
    t = playOut(t);
    expect(match(t, "GF").winnerId).toBe("t1");
    expect(match(t, "GF2")).toMatchObject({ status: "done", bye: true, winnerId: "t1" });
    expect(champion(t)).toBe("t1");
    checkDoubleElimEnd(t);
  });

  it("no GF2 when grandFinalReset is false", () => {
    let t = gen("double-elim", 4, { grandFinalReset: false });
    expect(t.matches.some((m) => m.id === "GF2")).toBe(false);
    t = playOut(t, (tt, m) => (m.id === "GF" ? teamsOf(m)[1] : higherSeed(tt, m)));
    expect(champion(t)).toBe(match(t, "GF").winnerId);
    expect(isFinished(t)).toBe(true);
  });

  it("builds the 8-team lower bracket and avoids immediate rematches", () => {
    let t = gen("double-elim", 8);
    const lower = t.matches.filter((m) => m.bracket === "losers");
    expect(lower.map((m) => m.id)).toEqual(["L1-1", "L1-2", "L2-1", "L2-2", "L3-1", "L4-1"]);
    expect(match(t, "L4-1").label).toBe("Lower final");
    expect(match(t, "L2-1").label).toBe("Lower round 2 - Match 1");
    // Drop-in order reversed: the L1-1 survivor (from the W1-1/W1-2 side) meets the W2-2 loser.
    expect(match(t, "L2-1").slots[1].from).toEqual({ matchId: "W2-2", result: "loser" });
    t = playOut(t);
    const played = new Map<string, string>();
    for (const m of t.matches) {
      if (m.bye || m.status !== "done" || m.bracket !== "losers") continue;
      const key = pairKey(...teamsOf(m));
      expect(played.has(key)).toBe(false);
      played.set(key, m.id);
    }
    // No lower-bracket match is a rematch of an upper-bracket match from the previous round.
    for (const m of t.matches.filter((x) => x.bracket === "losers" && x.round === 2)) {
      const key = pairKey(...teamsOf(m));
      const before = t.matches.filter((x) => x.bracket === "winners" && !x.bye).map((x) => pairKey(...teamsOf(x)));
      expect(before).not.toContain(key);
    }
  });

  it("8 teams complete run with a reset", () => {
    let t = gen("double-elim", 8, { bestOf: 3, finalBestOf: 5 });
    expect(match(t, "GF").bestOf).toBe(5);
    expect(match(t, "W3-1").bestOf).toBe(3);
    // t2 loses W2 against t3 then wins the lower bracket and both grand finals.
    t = playOut(t, (tt, m) => {
      const [a, b] = teamsOf(m);
      if (m.id === "GF" || m.id === "GF2") return a === "t2" || b === "t2" ? "t2" : higherSeed(tt, m);
      if (m.bracket === "winners" && m.round === 2 && (a === "t2" || b === "t2")) return a === "t2" ? b : a;
      if (m.bracket === "losers" && (a === "t2" || b === "t2")) return "t2";
      return higherSeed(tt, m);
    });
    expect(match(t, "GF2").bye).toBeUndefined();
    expect(match(t, "GF2").status).toBe("done");
    expect(champion(t)).toBe("t2");
    checkDoubleElimEnd(t);
  });

  it("8 teams complete run without a reset", () => {
    let t = gen("double-elim", 8);
    t = playOut(t);
    expect(match(t, "GF2")).toMatchObject({ bye: true, winnerId: "t1" });
    expect(champion(t)).toBe("t1");
    checkDoubleElimEnd(t);
  });

  it("6 teams with byes reach a champion", () => {
    let t = gen("double-elim", 6);
    expect(match(t, "W1-1")).toMatchObject({ bye: true, winnerId: "t1" });
    expect(match(t, "W1-3")).toMatchObject({ bye: true, winnerId: "t2" });
    // L1-1 = loser of W1-1 (bye, nobody) vs loser of W1-2: pending until W1-2 is played, then a bye.
    expect(match(t, "L1-1").status).toBe("pending");
    t = win(t, "W1-2", "t4");
    expect(match(t, "L1-1")).toMatchObject({ bye: true, status: "done", winnerId: "t5" });
    t = playOut(t);
    checkDoubleElimEnd(t);
    expect(champion(t)).toBe("t1");
  });

  it("handles every size from 2 to 17 with random results", () => {
    const rand = mulberry32(42);
    for (let n = 2; n <= 17; n++) {
      for (let run = 0; run < 3; run++) {
        let t = gen("double-elim", n);
        t = playOut(t, (_tt, m) => teamsOf(m)[rand() < 0.5 ? 0 : 1]);
        checkDoubleElimEnd(t);
        for (const m of t.matches) for (const s of m.slots) if (s.from && !m.bye) expect(s.teamId).not.toBeNull();
      }
    }
  });

  it("single elimination works for every size from 2 to 17 with random results", () => {
    const rand = mulberry32(7);
    for (let n = 2; n <= 17; n++) {
      let t = gen("single-elim", n, { thirdPlace: true });
      t = playOut(t, (_tt, m) => teamsOf(m)[rand() < 0.5 ? 0 : 1]);
      expect(isFinished(t)).toBe(true);
      const champ = champion(t);
      const l = losses(t);
      expect(l.get(champ ?? "")).toBe(0);
      expect([...l.values()].filter((x) => x === 0)).toHaveLength(1);
    }
  });
});

// ---------------------------------------------------------------------------------------------------
// Round robin
// ---------------------------------------------------------------------------------------------------

describe("round robin", () => {
  it("4 teams: 6 matches, each pair once, 3 rounds, all ready", () => {
    const t = gen("round-robin", 4);
    expect(t.matches).toHaveLength(6);
    expect(new Set(t.matches.map((m) => pairKey(...teamsOf(m)))).size).toBe(6);
    expect(new Set(t.matches.map((m) => m.round))).toEqual(new Set([1, 2, 3]));
    for (let r = 1; r <= 3; r++) {
      const ids = t.matches.filter((m) => m.round === r).flatMap((m) => teamsOf(m));
      expect(new Set(ids).size).toBe(4);
    }
    expect(t.matches.every((m) => m.status === "ready" && m.group === "A" && m.bracket === "group")).toBe(true);
    expect(t.matches[0]?.id).toBe("A-R1-1");
  });

  it("odd group: every pair once, one team rests each round", () => {
    const t = gen("round-robin", 5);
    expect(t.matches).toHaveLength(10);
    expect(new Set(t.matches.map((m) => pairKey(...teamsOf(m)))).size).toBe(10);
    expect(Math.max(...t.matches.map((m) => m.round))).toBe(5);
  });

  it("2 groups of 4 with snake seeding", () => {
    let t = gen("round-robin", 8, { groups: 2 });
    const groupTeams = (g: string): string[] =>
      [...new Set(t.matches.filter((m) => m.group === g).flatMap((m) => teamsOf(m)))].sort();
    expect(groupTeams("A")).toEqual(["t1", "t4", "t5", "t8"]);
    expect(groupTeams("B")).toEqual(["t2", "t3", "t6", "t7"]);
    expect(t.matches).toHaveLength(12);
    expect(t.matches.filter((m) => m.group === "B")[0]?.id).toBe("B-R1-1");
    expect(standings(t, "A").map((r) => r.teamId)).toEqual(["t1", "t4", "t5", "t8"]);
    expect(standings(t, "A").every((r) => r.played === 0)).toBe(true);
    t = playOut(t);
    expect(isFinished(t)).toBe(true);
    expect(standings(t, "B").map((r) => r.teamId)).toEqual(["t2", "t3", "t6", "t7"]);
    expect(standings(t).map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(champion(t)).toBe("t1");
  });

  it("allows draws in BO1 but not in BO3", () => {
    const t = gen("round-robin", 4);
    const id = t.matches[0]?.id ?? "";
    const drawn = reportSeries(t, id, [{ map: "de_nuke", score1: 15, score2: 15, winnerId: null }]);
    expect(match(drawn, id)).toMatchObject({ status: "done", winnerId: null });
    const rows = standings(drawn);
    const [a, b] = teamsOf(match(drawn, id));
    for (const team of [a, b]) expect(rows.find((r) => r.teamId === team)).toMatchObject({ draws: 1, points: 1, played: 1 });
    expect(() => reportSeries(t, id, [{ map: "de_nuke", score1: 15, score2: 14, winnerId: null }])).toThrow(/equal scores/);
    const bo3 = gen("round-robin", 4, { bestOf: 3 });
    expect(() => reportSeries(bo3, bo3.matches[0]?.id ?? "", [{ map: "x", score1: 15, score2: 15, winnerId: null }])).toThrow(/Draws/);
    const se = gen("single-elim", 2);
    expect(() => reportSeries(se, "W1-1", [{ map: "x", score1: 15, score2: 15, winnerId: null }])).toThrow(/Draws/);
  });

  /** Reports a BO1 result between two teams in a round robin, whatever the match id/slot order. */
  function rr(t: Tournament, x: string, y: string, sx: number, sy: number): Tournament {
    const m = t.matches.find((mm) => pairKey(...teamsOf(mm)) === pairKey(x, y));
    if (!m) throw new Error("pair not found");
    const [a] = teamsOf(m);
    const [s1, s2] = a === x ? [sx, sy] : [sy, sx];
    return reportSeries(t, m.id, [{ map: "de_dust2", score1: s1, score2: s2, winnerId: sx > sy ? x : sy > sx ? y : null }]);
  }

  it("head-to-head breaks a tie between exactly two teams, before round difference and seed", () => {
    let t = gen("round-robin", 4);
    t = rr(t, "t1", "t2", 15, 15);
    t = rr(t, "t1", "t3", 15, 15);
    t = rr(t, "t1", "t4", 16, 0);
    t = rr(t, "t3", "t2", 16, 14);
    t = rr(t, "t4", "t3", 16, 0);
    t = rr(t, "t2", "t4", 16, 0);
    const rows = standings(t);
    expect(rows.map((r) => [r.teamId, r.points])).toEqual([["t1", 5], ["t3", 4], ["t2", 4], ["t4", 3]]);
    expect(rows.find((r) => r.teamId === "t2")?.roundDiff).toBe(14);
    expect(rows.find((r) => r.teamId === "t3")?.roundDiff).toBe(-14);
    expect(isFinished(t)).toBe(true);
    expect(champion(t)).toBe("t1");
  });

  it("map difference breaks a three-way tie", () => {
    let t = gen("round-robin", 4, { bestOf: 3 });
    const bo3 = (tt: Tournament, x: string, y: string, xw: number, yw: number): Tournament => {
      const m = tt.matches.find((mm) => pairKey(...teamsOf(mm)) === pairKey(x, y));
      if (!m) throw new Error("pair not found");
      const maps: MapResult[] = [];
      // Loser's map first so the series is only decided on the last map.
      for (let i = 0; i < yw; i++) maps.push(mapFor(m, y));
      for (let i = 0; i < xw; i++) maps.push(mapFor(m, x));
      return reportSeries(tt, m.id, maps);
    };
    t = bo3(t, "t1", "t2", 2, 0);
    t = bo3(t, "t2", "t3", 2, 1);
    t = bo3(t, "t3", "t1", 2, 1);
    t = bo3(t, "t1", "t4", 2, 0);
    t = bo3(t, "t2", "t4", 2, 0);
    t = bo3(t, "t3", "t4", 2, 0);
    const rows = standings(t);
    expect(rows.map((r) => r.teamId)).toEqual(["t1", "t3", "t2", "t4"]);
    expect(rows.map((r) => r.mapWins - r.mapLosses)).toEqual([3, 2, 1, -6]);
    expect(rows.slice(0, 3).every((r) => r.points === 6)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------
// Swiss
// ---------------------------------------------------------------------------------------------------

function swissChecks(t: Tournament): void {
  const pairs = new Set<string>();
  for (const m of t.matches) {
    if (m.bye) continue;
    const key = pairKey(...teamsOf(m));
    expect(pairs.has(key), `rematch ${key} in ${m.id}`).toBe(false);
    pairs.add(key);
  }
}

function winsBefore(t: Tournament, round: number): Map<string, number> {
  const wins = new Map(t.teams.map((x) => [x.id, 0]));
  for (const m of t.matches) {
    if (m.round >= round || !m.winnerId) continue;
    wins.set(m.winnerId, (wins.get(m.winnerId) ?? 0) + 1);
  }
  return wins;
}

function playRound(t: Tournament, pick: (t: Tournament, m: TournamentMatch) => string = higherSeed): Tournament {
  const round = Math.max(...t.matches.map((m) => m.round));
  for (const m of t.matches.filter((x) => x.round === round && x.status === "ready")) t = win(t, m.id, pick(t, m));
  return t;
}

describe("swiss", () => {
  it("8 teams: 3 rounds generated progressively, paired by record, no rematches", () => {
    let t = gen("swiss", 8);
    expect(t.matches.map((m) => m.id)).toEqual(["S1-1", "S1-2", "S1-3", "S1-4"]);
    expect(t.matches.map((m) => teamsOf(m))).toEqual([["t1", "t5"], ["t2", "t6"], ["t3", "t7"], ["t4", "t8"]]);
    expect(t.matches.every((m) => m.bracket === "swiss" && m.status === "ready")).toBe(true);
    t = win(t, "S1-1", "t1");
    t = win(t, "S1-2", "t6");
    t = win(t, "S1-3", "t3");
    expect(t.matches).toHaveLength(4);
    t = win(t, "S1-4", "t4");
    expect(t.matches.filter((m) => m.round === 2)).toHaveLength(4);
    for (let round = 2; round <= 3; round++) {
      const before = winsBefore(t, round);
      for (const m of t.matches.filter((x) => x.round === round)) {
        const [a, b] = teamsOf(m);
        expect(before.get(a)).toBe(before.get(b));
      }
      expect(isFinished(t)).toBe(false);
      t = playRound(t);
    }
    expect(Math.max(...t.matches.map((m) => m.round))).toBe(3);
    expect(t.matches).toHaveLength(12);
    swissChecks(t);
    expect(isFinished(t)).toBe(true);
    const rows = standings(t);
    expect(champion(t)).toBe(rows[0]?.teamId);
    expect(rows[0]?.wins).toBe(3);
  });

  it("buchholz = sum of the opponents' wins, used as tie-break", () => {
    let t = gen("swiss", 8);
    const rand = mulberry32(3);
    while (!isFinished(t)) t = playRound(t, (_tt, m) => teamsOf(m)[rand() < 0.5 ? 0 : 1]);
    const rows = standings(t);
    const wins = new Map(rows.map((r) => [r.teamId, r.wins]));
    for (const row of rows) {
      const opponents = t.matches
        .filter((m) => !m.bye && m.slots.some((s) => s.teamId === row.teamId))
        .map((m) => teamsOf(m).find((x) => x !== row.teamId) ?? "");
      expect(row.buchholz).toBe(opponents.reduce((s, o) => s + (wins.get(o) ?? 0), 0));
    }
    for (let i = 1; i < rows.length; i++) {
      const [p, c] = [rows[i - 1], rows[i]];
      if (!p || !c) continue;
      expect(p.points >= c.points).toBe(true);
      if (p.points === c.points) expect(p.buchholz >= c.buchholz).toBe(true);
    }
    swissChecks(t);
  });

  it("7 teams: one bye per round, never twice to the same team, bye = win without maps", () => {
    let t = gen("swiss", 7);
    expect(match(t, "S1-4")).toMatchObject({ bye: true, status: "done", winnerId: "t7", maps: [] });
    const rand = mulberry32(11);
    while (!isFinished(t)) t = playRound(t, (_tt, m) => teamsOf(m)[rand() < 0.5 ? 0 : 1]);
    const byes = t.matches.filter((m) => m.bye);
    expect(byes).toHaveLength(3);
    expect(new Set(byes.map((m) => m.winnerId)).size).toBe(3);
    for (let r = 1; r <= 3; r++) expect(t.matches.filter((m) => m.round === r && m.bye)).toHaveLength(1);
    swissChecks(t);
    const rows = standings(t);
    const r7 = rows.find((r) => r.teamId === "t7");
    const t7Matches = t.matches.filter((m) => m.slots.some((s) => s.teamId === "t7"));
    expect(r7?.played).toBe(t7Matches.length);
    expect(r7?.mapWins).toBe(t7Matches.filter((m) => !m.bye && m.winnerId === "t7").length);
    // Buchholz ignores the bye.
    const wins = new Map(rows.map((r) => [r.teamId, r.wins]));
    const opp = t7Matches.filter((m) => !m.bye).map((m) => teamsOf(m).find((x) => x !== "t7") ?? "");
    expect(r7?.buchholz).toBe(opp.reduce((s, o) => s + (wins.get(o) ?? 0), 0));
  });

  it("random 16-team and 9-team runs never rematch", () => {
    for (const [n, seed] of [[16, 1], [9, 2], [12, 5], [6, 9]] as const) {
      const rand = mulberry32(seed);
      let t = gen("swiss", n, { swissRounds: n === 6 ? 4 : undefined });
      while (!isFinished(t)) t = playRound(t, (_tt, m) => teamsOf(m)[rand() < 0.5 ? 0 : 1]);
      swissChecks(t);
      expect(champion(t)).toBe(standings(t)[0]?.teamId);
    }
  });

  it("allows a rematch as a last resort", () => {
    let t = gen("swiss", 4, { swissRounds: 4 });
    while (!isFinished(t)) t = playRound(t);
    expect(Math.max(...t.matches.map((m) => m.round))).toBe(4);
    expect(t.matches).toHaveLength(8);
  });
});

// ---------------------------------------------------------------------------------------------------
// Veto
// ---------------------------------------------------------------------------------------------------

function runVeto(v: VetoState): VetoState {
  while (v.done.length < v.steps.length) {
    const step = v.steps[v.done.length];
    if (!step || step.team === null) throw new Error("unexpected decider");
    const free = v.pool.find((p) => !v.done.some((d) => d.map === p)) ?? "";
    v = applyVeto(v, step.team, free);
  }
  return v;
}

describe("veto", () => {
  it("BO1 with 7 maps: alternating bans then decider", () => {
    expect(vetoSequence(1, 7)).toEqual([
      { action: "ban", team: 0 }, { action: "ban", team: 1 }, { action: "ban", team: 0 },
      { action: "ban", team: 1 }, { action: "ban", team: 0 }, { action: "ban", team: 1 },
      { action: "decider", team: null },
    ]);
    const v = runVeto(startVeto(1, POOL));
    expect(v.done.at(-1)).toEqual({ action: "decider", team: null, map: "de_anubis" });
    expect(vetoMaps(v)).toEqual(["de_anubis"]);
  });

  it("BO3 gives pick, pick, decider", () => {
    expect(vetoSequence(3, 7).map((s) => `${s.action}${s.team ?? ""}`)).toEqual(["ban0", "ban1", "pick0", "pick1", "ban0", "ban1", "decider"]);
    let v = startVeto(3, POOL);
    v = applyVeto(v, 0, "de_dust2");
    v = applyVeto(v, 1, "de_mirage");
    v = applyVeto(v, 0, "de_nuke");
    v = applyVeto(v, 1, "de_inferno");
    v = applyVeto(v, 0, "de_overpass");
    expect(() => vetoMaps(v)).toThrow(/not complete/);
    v = applyVeto(v, 1, "de_anubis");
    expect(vetoMaps(v)).toEqual(["de_nuke", "de_inferno", "de_ancient"]);
    expect(() => applyVeto(v, 0, "de_ancient")).toThrow(/complete/);
  });

  it("BO5 with 7 maps", () => {
    expect(vetoSequence(5, 7).map((s) => `${s.action}${s.team ?? ""}`)).toEqual(["ban0", "ban1", "pick0", "pick1", "pick0", "pick1", "decider"]);
    const v = runVeto(startVeto(5, POOL));
    expect(vetoMaps(v)).toEqual(["de_inferno", "de_nuke", "de_overpass", "de_ancient", "de_anubis"]);
  });

  it("rejects wrong team, used maps, unknown maps and small pools", () => {
    const v = startVeto(3, POOL);
    expect(() => applyVeto(v, 1, "de_dust2")).toThrow(/turn/);
    const v1 = applyVeto(v, 0, "de_dust2");
    expect(() => applyVeto(v1, 1, "de_dust2")).toThrow(/already used/);
    expect(() => applyVeto(v1, 1, "de_cache")).toThrow(/not in the pool/);
    expect(() => vetoSequence(3, 4)).toThrow(TournamentError);
    expect(() => vetoSequence(5, 6)).toThrow(TournamentError);
    expect(() => vetoSequence(1, 1)).toThrow(TournamentError);
    expect(() => startVeto(3, ["a", "b"])).toThrow(TournamentError);
    expect(startVeto(1, ["a", "b", "a"]).pool).toEqual(["a", "b"]);
  });
});

// ---------------------------------------------------------------------------------------------------
// Statuses, corrections, immutability
// ---------------------------------------------------------------------------------------------------

describe("setMatchStatus", () => {
  it("moves ready ↔ live only", () => {
    const t = gen("single-elim", 4);
    const live = setMatchStatus(t, "W1-1", "live");
    expect(match(live, "W1-1").status).toBe("live");
    expect(match(t, "W1-1").status).toBe("ready");
    expect(match(setMatchStatus(live, "W1-1", "ready"), "W1-1").status).toBe("ready");
    expect(() => setMatchStatus(t, "W1-1", "ready")).toThrow(TournamentError);
    expect(() => setMatchStatus(live, "W1-1", "live")).toThrow(TournamentError);
    expect(() => setMatchStatus(t, "W2-1", "live")).toThrow(TournamentError);
    const done = win(live, "W1-1", "t1");
    expect(match(done, "W1-1").status).toBe("done");
    expect(() => setMatchStatus(done, "W1-1", "live")).toThrow(TournamentError);
  });
});

describe("result correction", () => {
  it("single elim: allowed before the next match starts, rejected after", () => {
    let t = gen("single-elim", 4);
    t = win(t, "W1-1", "t1");
    t = win(t, "W1-2", "t2");
    expect(teamsOf(match(t, "W2-1"))).toEqual(["t1", "t2"]);
    const corrected = win(t, "W1-1", "t4");
    expect(teamsOf(match(corrected, "W2-1"))).toEqual(["t4", "t2"]);
    expect(match(corrected, "W1-1").winnerId).toBe("t4");
    const live = setMatchStatus(t, "W2-1", "live");
    expect(() => win(live, "W1-1", "t4")).toThrow(/has started/);
    const finished = win(t, "W2-1", "t1");
    expect(() => win(finished, "W1-1", "t4")).toThrow(/has started/);
    // Correcting the final itself is fine.
    expect(champion(win(finished, "W2-1", "t2"))).toBe("t2");
  });

  it("double elim: a correction also re-routes the loser, and the GF2 reset follows the GF", () => {
    let t = gen("double-elim", 4);
    t = win(t, "W1-1", "t1");
    t = win(t, "W1-2", "t2");
    expect(teamsOf(match(t, "L1-1"))).toEqual(["t4", "t3"]);
    t = win(t, "W1-1", "t4");
    expect(teamsOf(match(t, "L1-1"))).toEqual(["t1", "t3"]);
    expect(match(t, "W2-1").slots[0].teamId).toBe("t4");
    // Upper-bracket team (slot 0) wins the grand final: no reset.
    t = playOut(t, (tt, m) => (m.id === "GF" ? teamsOf(m)[0] : higherSeed(tt, m)));
    expect(match(t, "GF2").bye).toBe(true);
    const lowerTeam = teamsOf(match(t, "GF"))[1];
    const reset = win(t, "GF", lowerTeam);
    expect(match(reset, "GF2").status).toBe("ready");
    expect(champion(reset)).toBeNull();
    const played = win(reset, "GF2", lowerTeam);
    expect(() => win(played, "GF", teamsOf(match(played, "GF"))[0])).toThrow(/has started/);
  });

  it("double elim: a correction is rejected when a dependent match reached through a bye has started", () => {
    let t = gen("double-elim", 6);
    t = win(t, "W1-2", "t4");
    t = win(t, "W1-4", "t3");
    t = win(t, "W2-2", "t2");
    // L1-1 is a bye that forwards t5 (W1-2 loser) to L2-1, where it meets t3 (W2-2 loser).
    expect(match(t, "L1-1")).toMatchObject({ bye: true, winnerId: "t5" });
    expect(teamsOf(match(t, "L2-1"))).toEqual(["t5", "t3"]);
    expect(match(t, "W2-1").status).toBe("ready");
    // Before L2-1 starts, the correction re-routes through the bye.
    const ok = win(t, "W1-2", "t5");
    expect(match(ok, "L1-1").winnerId).toBe("t4");
    expect(teamsOf(match(ok, "L2-1"))).toEqual(["t4", "t3"]);
    // Once L2-1 is live (W2-1, the direct dependent, has not started), the correction is rejected.
    const live = setMatchStatus(t, "L2-1", "live");
    expect(() => win(live, "W1-2", "t5")).toThrow(/"L2-1" has started/);
  });

  it("swiss: next round is regenerated if it has not started, otherwise rejected", () => {
    let t = gen("swiss", 8);
    t = playRound(t);
    const round2 = t.matches.filter((m) => m.round === 2).map((m) => pairKey(...teamsOf(m)));
    const corrected = win(t, "S1-1", "t5");
    expect(corrected.matches.filter((m) => m.round === 2)).toHaveLength(4);
    const newRound2 = corrected.matches.filter((m) => m.round === 2).map((m) => pairKey(...teamsOf(m)));
    expect(newRound2).not.toEqual(round2);
    const winsAfterR1 = winsBefore(corrected, 2);
    for (const m of corrected.matches.filter((x) => x.round === 2)) {
      const [a, b] = teamsOf(m);
      expect(winsAfterR1.get(a)).toBe(winsAfterR1.get(b));
    }
    const live = setMatchStatus(t, "S2-1", "live");
    expect(() => win(live, "S1-1", "t5")).toThrow(/later round/);
  });

  it("round robin: results can always be corrected", () => {
    let t = playOut(gen("round-robin", 4));
    const m = t.matches[0];
    if (!m) throw new Error("no match");
    const loser = teamsOf(m).find((x) => x !== m.winnerId) ?? "";
    t = win(t, m.id, loser);
    expect(match(t, m.id).winnerId).toBe(loser);
  });
});

describe("immutability", () => {
  it("never mutates inputs (deep snapshot after every call)", () => {
    // Every call in this file already goes through pure(); this test also freezes inputs deeply.
    const deepFreeze = <T>(o: T): T => {
      if (o && typeof o === "object") {
        for (const v of Object.values(o)) deepFreeze(v);
        Object.freeze(o);
      }
      return o;
    };
    let t = deepFreeze(gen("double-elim", 6, { bestOf: 3 }));
    for (let guard = 0; guard < 100; guard++) {
      const m = t.matches.find((x) => x.status === "ready");
      if (!m) break;
      t = deepFreeze(setMatchStatus(t, m.id, "live"));
      t = deepFreeze(win(t, m.id, higherSeed(t, m)));
      standings(t);
      isFinished(t);
      champion(t);
    }
    expect(isFinished(t)).toBe(true);
    const v = deepFreeze(startVeto(3, POOL));
    expect(applyVeto(v, 0, "de_dust2").done).toHaveLength(1);
    expect(v.done).toHaveLength(0);
  });
});
