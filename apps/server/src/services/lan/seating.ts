import { validateSeating, type LanPlayer, type SeatAssignment, type SeatError, type SeatGrid } from "@rcon/shared";
import type { DB } from "../../lib/db.js";
import type { LanRepo } from "../repos3.js";
import { LanError } from "./util.js";

export class SeatingError extends LanError {
  constructor(readonly errors: SeatError[]) {
    super(`Invalid seating: ${errors.map((e) => `${e.code} ${e.seat || "#" + e.playerId}`).join(", ")}`, 400);
  }
}

/** Applies a batch of seat changes atomically; a swap is two assignments in one batch. */
export class SeatingService {
  constructor(
    private readonly db: DB,
    private readonly lan: LanRepo,
  ) {}

  assign(eventId: number, grid: SeatGrid, batch: SeatAssignment[]): LanPlayer[] {
    const players = this.lan.players(eventId);
    const errors = validateSeating(grid, players, batch);
    if (errors.length) throw new SeatingError(errors);
    const stmt = this.db.prepare("UPDATE lan_players SET seat = ? WHERE id = ? AND event_id = ?");
    this.db.exec("BEGIN");
    try {
      for (const a of batch) stmt.run(a.seat.toUpperCase(), a.playerId, eventId);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return this.lan.players(eventId);
  }
}
