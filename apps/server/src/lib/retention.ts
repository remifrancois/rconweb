import type { DB } from "./db.js";

/** Deletes chat, audit entries and finished matches older than `days`. Stats and tournaments stay. */
export function pruneHistory(db: DB, days: number, now = Date.now()): void {
  const before = new Date(now - days * 24 * 3600_000).toISOString();
  db.prepare("DELETE FROM chat_messages WHERE ts < ?").run(before);
  db.prepare("DELETE FROM audit_log WHERE ts < ?").run(before);
  db.prepare("DELETE FROM matches WHERE phase = 'ended' AND ended_at < ?").run(before);
}
