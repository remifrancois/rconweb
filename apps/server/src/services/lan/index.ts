import type { MatchState, ServerConfig, WebhookEvent } from "@rcon/shared";
import type { DB } from "../../lib/db.js";
import type { LanRepo, TournamentRepo } from "../repos3.js";
import type { RankRepo } from "../rank.js";
import { MatchCallService } from "./calls.js";
import { Publisher } from "./publish.js";
import { RegistrationService } from "./registrations.js";
import { ReminderService } from "./reminders.js";
import { LanExtrasRepo } from "./repo.js";
import { ResultsService } from "./results.js";
import { SeatingService } from "./seating.js";

export interface LanServiceDeps {
  db: DB;
  lan: LanRepo;
  tournaments: TournamentRepo;
  rank: RankRepo;
  getServer: (id: number) => ServerConfig | null;
  exec: (server: ServerConfig, commands: string[]) => Promise<{ ok: boolean }[]>;
  notify: (event: WebhookEvent, text: string) => void;
  audit: (serverId: number | null, action: string, detail: string) => void;
  matchOf: (serverId: number) => MatchState | null;
  dataDir: string | undefined;
  log?: (msg: string) => void;
  now?: () => Date;
}

/** Everything the LAN event extras need, wired once. `tick` runs from the scheduler. */
export function createLanServices(d: LanServiceDeps) {
  const extras = new LanExtrasRepo(d.db);
  const regs = new RegistrationService(d.db, d.lan, (eventId, tournamentId) => {
    const ev = d.lan.get(eventId);
    const s = extras.settings(eventId, ev?.name ?? "");
    const t = tournamentId !== null ? d.tournaments.get(tournamentId) : null;
    // A linked tournament fixes the minimum (its players-per-team); substitutes up to the event maximum.
    return t ? { min: t.settings.playersPerTeam, max: Math.max(t.settings.playersPerTeam, s.teamMax) } : { min: s.teamMin, max: s.teamMax };
  });
  const seating = new SeatingService(d.db, d.lan);
  const results = new ResultsService({ extras, lan: d.lan, tournaments: d.tournaments, rank: d.rank, now: d.now });
  const calls = new MatchCallService({ extras, lan: d.lan, tournaments: d.tournaments, getServer: d.getServer, exec: d.exec, notify: d.notify, audit: d.audit, now: d.now });
  const reminders = new ReminderService({ extras, lan: d.lan, getServer: d.getServer, exec: d.exec, notify: d.notify, audit: d.audit });
  const publisher = new Publisher({ lan: d.lan, extras, regs, tournaments: d.tournaments, results, matchOf: d.matchOf, dataDir: d.dataDir, now: d.now });

  /** Reminders, rank baseline at event start, auto-publish. Never throws. */
  async function tick(now: Date): Promise<void> {
    try {
      await reminders.tick(now);
      for (const ev of d.lan.list()) {
        const s = extras.settings(ev.id, ev.name);
        if (!s.closedAt && !s.baselineAt && ev.startsAt && new Date(ev.startsAt) <= now) results.captureBaseline(ev.id);
      }
      for (const id of extras.autoPublishDue(now)) publisher.publish(id);
    } catch (e) {
      d.log?.(`lan tick: ${(e as Error).message}`);
    }
  }

  return { extras, regs, seating, results, calls, reminders, publisher, tick };
}

export type LanServices = ReturnType<typeof createLanServices>;
