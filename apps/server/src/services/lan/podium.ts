import { champion, isFinished, standings, type LanPodiumEntry, type TournamentRecord } from "@rcon/shared";

/**
 * Podium of a tournament from its bracket. Elimination: champion, the other team of the deciding
 * match, and third place from the third-place match (single) or the loser of the last lower-bracket
 * match (double). Round robin / Swiss: the first three rows of the standings. Empty until finished.
 */
export function podium(t: TournamentRecord): LanPodiumEntry[] {
  const d = t.data;
  if (!d) return [];
  const champ = champion(d);
  if (!champ) return [];
  const name = (id: string | null | undefined) => t.teams.find((x) => x.id === id)?.name ?? null;
  const out: LanPodiumEntry[] = [];
  const add = (place: 1 | 2 | 3, id: string | null | undefined) => {
    const team = name(id);
    if (team && !out.some((o) => o.team === team)) out.push({ place, team });
  };
  const loser = (m: { slots: [{ teamId: string | null }, { teamId: string | null }]; winnerId: string | null } | undefined) =>
    m?.winnerId ? m.slots.map((s) => s.teamId).find((x) => x && x !== m.winnerId) : null;

  if (d.format === "round-robin" || d.format === "swiss") {
    if (!isFinished(d)) return [];
    standings(d).slice(0, 3).forEach((r, i) => add((i + 1) as 1 | 2 | 3, r.teamId));
    return out;
  }
  add(1, champ);
  if (d.format === "single-elim") {
    const last = d.matches.filter((m) => m.bracket === "winners").reduce((x, m) => Math.max(x, m.round), 0);
    add(2, loser(d.matches.find((m) => m.id === `W${last}-1`)));
    add(3, d.matches.find((m) => m.bracket === "third-place" && m.status === "done")?.winnerId);
  } else {
    const gf2 = d.matches.find((m) => m.id === "GF2");
    add(2, loser(gf2 && !gf2.bye && gf2.status === "done" ? gf2 : d.matches.find((m) => m.id === "GF")));
    const lastL = d.matches.filter((m) => m.bracket === "losers").sort((a, b) => b.round - a.round)[0];
    add(3, loser(lastL));
  }
  return out;
}
