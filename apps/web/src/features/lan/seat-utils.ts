import { parseSeat, rowLetter, seatInGrid, seatLabel, type SeatAssignment, type SeatGrid } from "@rcon/shared";

export interface SeatPlayer {
  id: number;
  name: string;
  team: string;
  seat: string;
}

export interface Cell {
  seat: string;
  row: number;
  col: number;
  player: SeatPlayer | null;
}

/** Rows × columns of cells, each with the player sitting there (if any). */
export function buildGrid(grid: SeatGrid, players: SeatPlayer[]): Cell[][] {
  const by = new Map(players.filter((p) => p.seat).map((p) => [p.seat.toUpperCase(), p]));
  return Array.from({ length: grid.rows }, (_, row) =>
    Array.from({ length: grid.cols }, (_, col) => {
      const seat = seatLabel(row, col);
      return { seat, row, col, player: by.get(seat) ?? null };
    }),
  );
}

/** Grey level (lightness %) of a team: the UI is black and white, so teams differ by shade and by tag. */
const SHADES = [88, 66, 46, 78, 56, 36, 94, 26];
export const teamShade = (team: string, teams: string[]): number => SHADES[Math.max(0, teams.indexOf(team)) % SHADES.length]!;
export const teamTag = (team: string): string => team.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 3).toUpperCase();

/** Moves a player to `seat` (or "" to unseat). Taking an occupied seat swaps the two players. */
export function moveAssignments(players: SeatPlayer[], playerId: number, seat: string): SeatAssignment[] {
  const me = players.find((p) => p.id === playerId);
  if (!me) return [];
  const target = seat.toUpperCase();
  const other = target ? players.find((p) => p.seat.toUpperCase() === target && p.id !== playerId) : undefined;
  const out: SeatAssignment[] = [{ playerId, seat: target }];
  if (other) out.push({ playerId: other.id, seat: me.seat });
  return out;
}

/** Seats the team's unseated players on consecutive free seats of a row, from `start`. */
export function planTeamFill(grid: SeatGrid, players: SeatPlayer[], team: string, start: string): SeatAssignment[] {
  const p0 = parseSeat(start);
  if (!p0 || !seatInGrid(start, grid)) return [];
  const taken = new Set(players.map((p) => p.seat.toUpperCase()).filter(Boolean));
  const queue = players.filter((p) => p.team === team && !p.seat);
  const out: SeatAssignment[] = [];
  for (let col = p0.col; col < grid.cols && out.length < queue.length; col++) {
    const seat = `${rowLetter(p0.row)}${col + 1}`;
    if (!taken.has(seat)) out.push({ playerId: queue[out.length]!.id, seat });
  }
  return out;
}
