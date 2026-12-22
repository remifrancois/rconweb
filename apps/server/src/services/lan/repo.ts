import { eventSlug, type LanAnnouncement, type LanMatchCall, type LanScheduleItem, type LanScheduleKind, type LanSettings, type LanSettingsInput } from "@rcon/shared";
import type { DB } from "../../lib/db.js";
import { nowIso } from "./util.js";

interface SettingsRow {
  event_id: number;
  rules: string;
  seat_rows: number;
  seat_cols: number;
  team_min: number;
  team_max: number;
  closed_at: string | null;
  auto_publish_min: number;
  last_published_at: string | null;
  baseline_at: string | null;
}

interface ScheduleRow {
  id: number;
  event_id: number;
  at: string;
  title: string;
  kind: string;
  description: string;
  tournament_id: number | null;
  match_id: string | null;
  announce_min: number | null;
  announced_at: string | null;
}

interface CallRow {
  id: number;
  event_id: number;
  team1: string;
  team2: string;
  text: string;
  server_id: number | null;
  seats: string;
  tournament_id: number | null;
  match_id: string | null;
  all_servers: number;
  ttl_min: number;
  created_at: string;
  created_by: string;
  ack_at: string | null;
}

const toSchedule = (r: ScheduleRow): LanScheduleItem => ({
  id: r.id,
  eventId: r.event_id,
  at: r.at,
  title: r.title,
  kind: r.kind as LanScheduleKind,
  description: r.description,
  tournamentId: r.tournament_id,
  matchId: r.match_id,
  announceMin: r.announce_min,
  announcedAt: r.announced_at,
});

const toCall = (r: CallRow): LanMatchCall => ({
  id: r.id,
  eventId: r.event_id,
  team1: r.team1,
  team2: r.team2,
  text: r.text,
  serverId: r.server_id,
  seats: r.seats,
  tournamentId: r.tournament_id,
  matchId: r.match_id,
  allServers: !!r.all_servers,
  ttlMin: r.ttl_min,
  createdAt: r.created_at,
  createdBy: r.created_by,
  ackAt: r.ack_at,
});

export type ScheduleInput = Pick<LanScheduleItem, "at" | "title" | "kind" | "description" | "tournamentId" | "matchId" | "announceMin">;
export type CallInput = Omit<LanMatchCall, "id" | "eventId" | "createdAt" | "ackAt">;
export type AnnouncementInput = Pick<LanAnnouncement, "title" | "body" | "pinned">;

/** Storage for the per-event extras: settings, schedule, match calls, announcements, archive and rank baseline. */
export class LanExtrasRepo {
  constructor(private readonly db: DB) {}

  // ---------------------------------------------------------------- settings
  settings(eventId: number, eventName: string): LanSettings {
    const r = this.db.prepare("SELECT * FROM lan_settings WHERE event_id = ?").get(eventId) as unknown as SettingsRow | undefined;
    return {
      eventId,
      slug: eventSlug(eventName, eventId),
      rules: r?.rules ?? "",
      seatRows: r?.seat_rows ?? 6,
      seatCols: r?.seat_cols ?? 10,
      teamMin: r?.team_min ?? 1,
      teamMax: r?.team_max ?? 10,
      closedAt: r?.closed_at ?? null,
      autoPublishMin: r?.auto_publish_min ?? 0,
      lastPublishedAt: r?.last_published_at ?? null,
      baselineAt: r?.baseline_at ?? null,
    };
  }

  private ensure(eventId: number): void {
    this.db.prepare("INSERT OR IGNORE INTO lan_settings (event_id) VALUES (?)").run(eventId);
  }

  saveSettings(eventId: number, s: LanSettingsInput): void {
    this.ensure(eventId);
    this.db
      .prepare("UPDATE lan_settings SET rules = ?, seat_rows = ?, seat_cols = ?, team_min = ?, team_max = ?, auto_publish_min = ? WHERE event_id = ?")
      .run(s.rules, s.seatRows, s.seatCols, s.teamMin, s.teamMax, s.autoPublishMin, eventId);
  }

  markPublished(eventId: number, at: string): void {
    this.ensure(eventId);
    this.db.prepare("UPDATE lan_settings SET last_published_at = ? WHERE event_id = ?").run(at, eventId);
  }

  setClosed(eventId: number, closedAt: string | null, archive: string | null): void {
    this.ensure(eventId);
    this.db.prepare("UPDATE lan_settings SET closed_at = ?, archive = ? WHERE event_id = ?").run(closedAt, archive, eventId);
  }

  archive(eventId: number): string | null {
    return (this.db.prepare("SELECT archive FROM lan_settings WHERE event_id = ?").get(eventId) as { archive: string | null } | undefined)?.archive ?? null;
  }

  baseline(eventId: number): string | null {
    return (this.db.prepare("SELECT baseline FROM lan_settings WHERE event_id = ?").get(eventId) as { baseline: string | null } | undefined)?.baseline ?? null;
  }

  setBaseline(eventId: number, baseline: string, at: string): void {
    this.ensure(eventId);
    this.db.prepare("UPDATE lan_settings SET baseline = ?, baseline_at = ? WHERE event_id = ?").run(baseline, at, eventId);
  }

  /** Events with auto-publish on, open and due for a rewrite. */
  autoPublishDue(now: Date): number[] {
    const rows = this.db.prepare("SELECT event_id, auto_publish_min, last_published_at FROM lan_settings WHERE auto_publish_min > 0 AND closed_at IS NULL").all() as unknown as {
      event_id: number;
      auto_publish_min: number;
      last_published_at: string | null;
    }[];
    return rows.filter((r) => !r.last_published_at || now.getTime() - new Date(r.last_published_at).getTime() >= r.auto_publish_min * 60_000 - 5_000).map((r) => r.event_id);
  }

  // ---------------------------------------------------------------- schedule
  schedule(eventId: number): LanScheduleItem[] {
    return (this.db.prepare("SELECT * FROM lan_schedule WHERE event_id = ? ORDER BY at, id").all(eventId) as unknown as ScheduleRow[]).map(toSchedule);
  }
  scheduleItem(id: number): LanScheduleItem | null {
    const r = this.db.prepare("SELECT * FROM lan_schedule WHERE id = ?").get(id) as unknown as ScheduleRow | undefined;
    return r ? toSchedule(r) : null;
  }
  /** Items with a reminder that has not fired yet. */
  pendingReminders(): LanScheduleItem[] {
    return (this.db.prepare("SELECT * FROM lan_schedule WHERE announce_min IS NOT NULL AND announced_at IS NULL ORDER BY at").all() as unknown as ScheduleRow[]).map(toSchedule);
  }
  addScheduleItem(eventId: number, i: ScheduleInput): LanScheduleItem {
    const res = this.db
      .prepare("INSERT INTO lan_schedule (event_id, at, title, kind, description, tournament_id, match_id, announce_min) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(eventId, i.at, i.title, i.kind, i.description, i.tournamentId, i.matchId, i.announceMin);
    return this.scheduleItem(Number(res.lastInsertRowid))!;
  }
  /** Changing the time or the reminder re-arms it. */
  updateScheduleItem(id: number, i: ScheduleInput): LanScheduleItem | null {
    this.db
      .prepare(
        `UPDATE lan_schedule SET at = ?, title = ?, kind = ?, description = ?, tournament_id = ?, match_id = ?, announce_min = ?,
         announced_at = CASE WHEN at = ? AND announce_min IS ? THEN announced_at ELSE NULL END WHERE id = ?`,
      )
      .run(i.at, i.title, i.kind, i.description, i.tournamentId, i.matchId, i.announceMin, i.at, i.announceMin, id);
    return this.scheduleItem(id);
  }
  deleteScheduleItem(id: number): boolean {
    return this.db.prepare("DELETE FROM lan_schedule WHERE id = ?").run(id).changes > 0;
  }
  /** Claims a reminder; returns false when it already fired (so it fires at most once). */
  claimReminder(id: number, at: string): boolean {
    return this.db.prepare("UPDATE lan_schedule SET announced_at = ? WHERE id = ? AND announced_at IS NULL").run(at, id).changes > 0;
  }

  // ---------------------------------------------------------------- calls
  calls(eventId: number, limit = 100): LanMatchCall[] {
    return (this.db.prepare("SELECT * FROM lan_calls WHERE event_id = ? ORDER BY id DESC LIMIT ?").all(eventId, limit) as unknown as CallRow[]).map(toCall);
  }
  call(id: number): LanMatchCall | null {
    const r = this.db.prepare("SELECT * FROM lan_calls WHERE id = ?").get(id) as unknown as CallRow | undefined;
    return r ? toCall(r) : null;
  }
  addCall(eventId: number, c: CallInput, at: string): LanMatchCall {
    const res = this.db
      .prepare("INSERT INTO lan_calls (event_id, team1, team2, text, server_id, seats, tournament_id, match_id, all_servers, ttl_min, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(eventId, c.team1, c.team2, c.text, c.serverId, c.seats, c.tournamentId, c.matchId, c.allServers ? 1 : 0, c.ttlMin, at, c.createdBy);
    return this.call(Number(res.lastInsertRowid))!;
  }
  ackCall(id: number, at: string): LanMatchCall | null {
    this.db.prepare("UPDATE lan_calls SET ack_at = COALESCE(ack_at, ?) WHERE id = ?").run(at, id);
    return this.call(id);
  }

  // ---------------------------------------------------------------- announcements
  announcements(eventId: number): LanAnnouncement[] {
    const rows = this.db.prepare("SELECT * FROM lan_announcements WHERE event_id = ? ORDER BY pinned DESC, id DESC").all(eventId) as unknown as {
      id: number;
      event_id: number;
      title: string;
      body: string;
      pinned: number;
      created_at: string;
    }[];
    return rows.map((r) => ({ id: r.id, eventId: r.event_id, title: r.title, body: r.body, pinned: !!r.pinned, createdAt: r.created_at }));
  }
  announcement(id: number): LanAnnouncement | null {
    const r = this.db.prepare("SELECT event_id FROM lan_announcements WHERE id = ?").get(id) as { event_id: number } | undefined;
    return r ? (this.announcements(r.event_id).find((a) => a.id === id) ?? null) : null;
  }
  addAnnouncement(eventId: number, a: AnnouncementInput): LanAnnouncement {
    const res = this.db.prepare("INSERT INTO lan_announcements (event_id, title, body, pinned, created_at) VALUES (?, ?, ?, ?, ?)").run(eventId, a.title, a.body, a.pinned ? 1 : 0, nowIso());
    return this.announcement(Number(res.lastInsertRowid))!;
  }
  updateAnnouncement(id: number, a: AnnouncementInput): LanAnnouncement | null {
    this.db.prepare("UPDATE lan_announcements SET title = ?, body = ?, pinned = ? WHERE id = ?").run(a.title, a.body, a.pinned ? 1 : 0, id);
    return this.announcement(id);
  }
  deleteAnnouncement(id: number): boolean {
    return this.db.prepare("DELETE FROM lan_announcements WHERE id = ?").run(id).changes > 0;
  }
}
