/** Seat helpers: a room is a rows × columns grid, seats are named "C4" (row letter + column number). */

export const MAX_SEAT_ROWS = 26;
export const MAX_SEAT_COLS = 40;

export interface SeatGrid {
  rows: number;
  cols: number;
}

export const rowLetter = (row: number): string => String.fromCharCode(65 + row);
export const seatLabel = (row: number, col: number): string => `${rowLetter(row)}${col + 1}`;

/** "C4" -> { row: 2, col: 3 } (zero-based); null when not a seat name. */
export function parseSeat(seat: string): { row: number; col: number } | null {
  const m = /^([A-Z])(\d{1,2})$/.exec(seat.trim().toUpperCase());
  if (!m) return null;
  const col = Number(m[2]) - 1;
  return col < 0 ? null : { row: m[1]!.charCodeAt(0) - 65, col };
}

export const seatInGrid = (seat: string, g: SeatGrid): boolean => {
  const p = parseSeat(seat);
  return !!p && p.row < g.rows && p.col < g.cols;
};

export interface SeatAssignment {
  playerId: number;
  /** "" frees the seat. */
  seat: string;
}

export interface SeatError {
  playerId: number;
  code: "unknown_player" | "bad_seat" | "outside_grid" | "taken" | "duplicate";
  seat: string;
}

/**
 * Validates a batch of seat changes against the current seating. The batch is applied as a whole, so
 * two players can swap seats. Returns the errors (empty when valid).
 */
export function validateSeating(grid: SeatGrid, players: { id: number; seat: string }[], batch: SeatAssignment[]): SeatError[] {
  const errors: SeatError[] = [];
  const known = new Set(players.map((p) => p.id));
  const next = new Map(players.map((p) => [p.id, p.seat.toUpperCase()]));
  const seen = new Set<number>();
  for (const a of batch) {
    if (!known.has(a.playerId)) errors.push({ playerId: a.playerId, code: "unknown_player", seat: a.seat });
    else if (seen.has(a.playerId)) errors.push({ playerId: a.playerId, code: "duplicate", seat: a.seat });
    else if (a.seat && !parseSeat(a.seat)) errors.push({ playerId: a.playerId, code: "bad_seat", seat: a.seat });
    else if (a.seat && !seatInGrid(a.seat, grid)) errors.push({ playerId: a.playerId, code: "outside_grid", seat: a.seat });
    else next.set(a.playerId, a.seat.toUpperCase());
    seen.add(a.playerId);
  }
  const owner = new Map<string, number>();
  for (const [pid, seat] of next) {
    if (!seat) continue;
    const other = owner.get(seat);
    if (other !== undefined) {
      const culprit = batch.some((a) => a.playerId === pid) ? pid : batch.some((a) => a.playerId === other) ? other : null;
      if (culprit !== null) errors.push({ playerId: culprit, code: "taken", seat });
    }
    owner.set(seat, pid);
  }
  return errors;
}

/** Compact text for a group of seats: "C1-C5, D2". Consecutive seats of one row are merged. */
export function describeSeats(seats: string[]): string {
  const parsed = seats.map(parseSeat).filter((p): p is { row: number; col: number } => !!p).sort((a, b) => a.row - b.row || a.col - b.col);
  const out: string[] = [];
  for (let i = 0; i < parsed.length; ) {
    let j = i;
    while (j + 1 < parsed.length && parsed[j + 1]!.row === parsed[i]!.row && parsed[j + 1]!.col === parsed[j]!.col + 1) j++;
    const a = seatLabel(parsed[i]!.row, parsed[i]!.col);
    out.push(j > i ? `${a}-${seatLabel(parsed[j]!.row, parsed[j]!.col)}` : a);
    i = j + 1;
  }
  return out.join(", ");
}
