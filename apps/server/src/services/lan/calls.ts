import { describeSeats, type LanMatchCall, type ServerConfig, type WebhookEvent } from "@rcon/shared";
import type { LanRepo, TournamentRepo } from "../repos3.js";
import type { LanExtrasRepo } from "./repo.js";
import { sayToServers, type SayDeps } from "./say.js";
import { LanError } from "./util.js";

export interface CallRequest {
  tournamentId: number | null;
  matchId: string | null;
  team1: string;
  team2: string;
  text: string;
  serverId: number | null;
  /** Overrides the seats worked out from the players' seats. */
  seats: string | null;
  allServers: boolean;
  ttlMin: number;
}

export interface CallDeps extends SayDeps {
  extras: LanExtrasRepo;
  lan: LanRepo;
  tournaments: TournamentRepo;
  notify: (event: WebhookEvent, text: string) => void;
  audit: (serverId: number | null, action: string, detail: string) => void;
  now?: () => Date;
}

/** Seats of a team's players, e.g. "C1-C5". */
export function teamSeats(players: { team: string; seat: string }[], team: string): string {
  return describeSeats(players.filter((p) => p.team.toLowerCase() === team.toLowerCase() && p.seat).map((p) => p.seat));
}

/** True while a call should be highlighted on the wall. */
export const callActive = (c: LanMatchCall, now: Date): boolean => !c.ackAt && now.getTime() < new Date(c.createdAt).getTime() + c.ttlMin * 60_000;

/** "Team A vs Team B → server X, seats …": stored, shown on the wall, said in game and sent to webhooks. */
export class MatchCallService {
  constructor(private readonly d: CallDeps) {}

  render(c: Pick<LanMatchCall, "team1" | "team2" | "text" | "seats">, server: ServerConfig | null): string {
    const vs = c.team1 && c.team2 ? `${c.team1} vs ${c.team2}` : c.team1 || c.team2;
    const parts = [`[CALL] ${vs}`.trim()];
    if (c.text) parts.push(`(${c.text})`);
    if (server) parts.push(`-> ${server.name}`);
    if (c.seats) parts.push(`seats ${c.seats}`);
    return parts.join(" ");
  }

  async call(eventId: number, req: CallRequest, by: string): Promise<{ call: LanMatchCall; said: number[] }> {
    const ev = this.d.lan.get(eventId);
    if (!ev) throw new LanError("Event not found", 404);
    let { team1, team2, serverId } = req;
    if (req.tournamentId !== null || req.matchId !== null) {
      const t = req.tournamentId !== null ? this.d.tournaments.get(req.tournamentId) : null;
      const m = t?.data?.matches.find((x) => x.id === req.matchId);
      if (!t || !m) throw new LanError("Tournament match not found", 404);
      if (t.lanEventId !== eventId) throw new LanError("That tournament is not part of this event", 400);
      const name = (i: 0 | 1) => t.teams.find((x) => x.id === m.slots[i].teamId)?.name;
      const [a, b] = [name(0), name(1)];
      if (!a || !b) throw new LanError("Both teams of that match are not known yet", 400);
      [team1, team2] = [a, b];
      serverId ??= m.serverId ?? null;
    }
    if (!team1 && !team2 && !req.text) throw new LanError("Nothing to call: give teams or a text", 400);
    if (serverId !== null && !ev.serverIds.includes(serverId)) throw new LanError("That server is not part of this event", 400);
    if (this.d.extras.settings(eventId, ev.name).closedAt) throw new LanError("The event is closed", 409);

    const players = this.d.lan.players(eventId);
    const seats = req.seats ?? [team1, team2].map((n) => (n ? teamSeats(players, n) : "")).filter(Boolean).join(" / ");
    const at = (this.d.now?.() ?? new Date()).toISOString();
    const call = this.d.extras.addCall(eventId, { team1, team2, text: req.text, serverId, seats, tournamentId: req.tournamentId, matchId: req.matchId, allServers: req.allServers, ttlMin: req.ttlMin, createdBy: by }, at);

    const server = serverId !== null ? this.d.getServer(serverId) : null;
    const text = this.render(call, server);
    const targets = req.allServers || serverId === null ? ev.serverIds : [serverId];
    const said = await sayToServers(this.d, targets, text);
    this.d.audit(serverId, "lan-matchcall", text);
    this.d.notify("lan.matchcall", `${ev.name}: ${text.replace(/^\[CALL\] /, "")}`);
    return { call, said };
  }
}
