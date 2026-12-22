import type { LanScheduleItem, WebhookEvent } from "@rcon/shared";
import type { LanRepo } from "../repos3.js";
import type { LanExtrasRepo } from "./repo.js";
import { sayToServers, type SayDeps } from "./say.js";

/** A reminder missed by more than this (panel was down) is dropped instead of announced late. */
const GRACE_MS = 2 * 60_000;

export interface ReminderDeps extends SayDeps {
  extras: LanExtrasRepo;
  lan: LanRepo;
  notify: (event: WebhookEvent, text: string) => void;
  audit: (serverId: number | null, action: string, detail: string) => void;
}

export const reminderText = (eventName: string, item: Pick<LanScheduleItem, "title">, minutes: number): string =>
  minutes <= 0 ? `[${eventName}] ${item.title}: now` : `[${eventName}] ${item.title} in ${minutes} min`;

/**
 * Fires the "announce N minutes before" reminders of schedule items. Each reminder is claimed in the
 * database before it is sent, so it fires once even across restarts and overlapping ticks.
 */
export class ReminderService {
  constructor(private readonly d: ReminderDeps) {}

  async tick(now: Date): Promise<number> {
    let fired = 0;
    for (const item of this.d.extras.pendingReminders()) {
      const start = new Date(item.at).getTime();
      const due = start - (item.announceMin ?? 0) * 60_000;
      if (now.getTime() < due) continue;
      if (now.getTime() > due + GRACE_MS && now.getTime() > start) {
        this.d.extras.claimReminder(item.id, now.toISOString()); // missed: mark so it is not retried
        continue;
      }
      if (!this.d.extras.claimReminder(item.id, now.toISOString())) continue;
      const ev = this.d.lan.get(item.eventId);
      if (!ev || this.d.extras.settings(ev.id, ev.name).closedAt) continue;
      const minutes = Math.max(0, Math.round((start - now.getTime()) / 60_000));
      const text = reminderText(ev.name, item, minutes);
      await sayToServers(this.d, ev.serverIds, text);
      this.d.audit(null, "lan-schedule", text);
      this.d.notify("lan.schedule", text);
      fired++;
    }
    return fired;
  }
}
