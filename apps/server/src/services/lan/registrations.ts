import { checkRoster, type LanRegPlayer, type LanRegStatus, type LanRegistration, type RegistrationDraft, type RosterIssue, type RosterLimits } from "@rcon/shared";
import type { DB } from "../../lib/db.js";
import type { LanRepo } from "../repos3.js";
import { LanError, nowIso, parseJson } from "./util.js";

interface Row {
  id: number;
  event_id: number;
  team: string;
  tag: string;
  contact: string;
  tournament_id: number | null;
  status: LanRegStatus;
  note: string;
  players: string;
  player_ids: string;
  created_at: string;
  decided_at: string | null;
}

type Stored = Omit<LanRegistration, "issues">;

const toReg = (r: Row): Stored => ({
  id: r.id,
  eventId: r.event_id,
  team: r.team,
  tag: r.tag,
  contact: r.contact,
  tournamentId: r.tournament_id,
  status: r.status,
  note: r.note,
  players: parseJson<LanRegPlayer[]>(r.players, []),
  playerIds: parseJson<number[]>(r.player_ids, []),
  createdAt: r.created_at,
  decidedAt: r.decided_at,
});

export type RegistrationInput = RegistrationDraft & { tournamentId: number | null; note: string };

/** Team registrations of an event: storage, roster checks and the "accept → LAN players" step. */
export class RegistrationService {
  constructor(
    private readonly db: DB,
    private readonly lan: LanRepo,
    /** Roster size limits for an event (and optionally one of its tournaments). */
    private readonly limits: (eventId: number, tournamentId: number | null) => RosterLimits,
  ) {}

  private stored(eventId: number): Stored[] {
    return (this.db.prepare("SELECT * FROM lan_registrations WHERE event_id = ? ORDER BY id").all(eventId) as unknown as Row[]).map(toReg);
  }

  /** Issues are computed on read, so they always reflect the current event. Rejected registrations are ignored by the cross-team checks. */
  list(eventId: number): LanRegistration[] {
    const all = this.stored(eventId);
    const existing = this.lan.players(eventId);
    return all.map((r) => ({ ...r, issues: this.issuesFor(r, all, existing) }));
  }

  private issuesFor(r: Stored, all: Stored[], existing: { id: number; steamId: string | null }[]): RosterIssue[] {
    const others = all.filter((o) => o.id !== r.id && o.status !== "rejected");
    // Players this registration created are in the event already: don't flag them against themselves.
    const inEvent = existing.filter((p) => !r.playerIds.includes(p.id)).map((p) => p.steamId ?? "");
    return checkRoster(r, this.limits(r.eventId, r.tournamentId), others, inEvent);
  }

  get(id: number): LanRegistration | null {
    const row = this.db.prepare("SELECT * FROM lan_registrations WHERE id = ?").get(id) as unknown as Row | undefined;
    return row ? (this.list(row.event_id).find((r) => r.id === id) ?? null) : null;
  }

  add(eventId: number, input: RegistrationInput): LanRegistration {
    const res = this.db
      .prepare("INSERT INTO lan_registrations (event_id, team, tag, contact, tournament_id, note, players, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(eventId, input.team, input.tag, input.contact, input.tournamentId, input.note, JSON.stringify(input.players), nowIso());
    return this.get(Number(res.lastInsertRowid))!;
  }

  update(id: number, input: RegistrationInput): LanRegistration | null {
    const cur = this.get(id);
    if (!cur) return null;
    if (cur.status === "accepted") throw new LanError("Reject the registration first: its players are already in the event", 409);
    this.db
      .prepare("UPDATE lan_registrations SET team = ?, tag = ?, contact = ?, tournament_id = ?, note = ?, players = ? WHERE id = ?")
      .run(input.team, input.tag, input.contact, input.tournamentId, input.note, JSON.stringify(input.players), id);
    return this.get(id);
  }

  delete(id: number): boolean {
    const cur = this.get(id);
    if (!cur) return false;
    for (const pid of cur.playerIds) this.lan.deletePlayer(pid);
    return this.db.prepare("DELETE FROM lan_registrations WHERE id = ?").run(id).changes > 0;
  }

  /**
   * Changes the status. Accepting creates one LAN player per rostered player (team = registration
   * team); leaving "accepted" removes them again. Accepting a roster with issues needs `force`.
   */
  setStatus(id: number, status: LanRegStatus, force = false): LanRegistration | null {
    const cur = this.get(id);
    if (!cur) return null;
    if (cur.status === status) return cur;
    if (status === "accepted" && cur.issues.length && !force) throw new LanError("The roster has issues; fix them or accept anyway", 409);
    this.db.exec("BEGIN");
    try {
      if (cur.status === "accepted") for (const pid of cur.playerIds) this.lan.deletePlayer(pid);
      let playerIds: number[] = [];
      if (status === "accepted") {
        const insert = this.db.prepare("INSERT INTO lan_players (event_id, name, steam_id, team, seat) VALUES (?, ?, ?, ?, '')");
        playerIds = cur.players.map((p) => Number(insert.run(cur.eventId, p.name, p.steamId.trim() || null, cur.team).lastInsertRowid));
      }
      this.db.prepare("UPDATE lan_registrations SET status = ?, player_ids = ?, decided_at = ? WHERE id = ?").run(status, JSON.stringify(playerIds), nowIso(), id);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return this.get(id);
  }

  /** Accepted teams of an event, for exports. */
  accepted(eventId: number): LanRegistration[] {
    return this.list(eventId).filter((r) => r.status === "accepted");
  }
}
