import crypto from "node:crypto";
import type { ChatMessage, GameId, MatchState, PresetRecord, SavedMessage, Schedule } from "@rcon/shared";
import type { DB } from "../lib/db.js";

const now = () => new Date().toISOString();
const ids = (s: string): number[] => {
  try {
    const v = JSON.parse(s) as unknown;
    return Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : [];
  } catch {
    return [];
  }
};

// ------------------------------------------------------------------ log settings on servers

export interface LogSettings {
  enabled: boolean;
  /** Numeric for sv_logsecret (UDP) and used as the HTTP path token (CS2). */
  secret: string;
}

export class LogSettingsRepo {
  constructor(private readonly db: DB) {}

  get(serverId: number): LogSettings | null {
    const r = this.db.prepare("SELECT log_enabled, log_secret FROM servers WHERE id = ?").get(serverId) as
      | { log_enabled: number; log_secret: string | null }
      | undefined;
    if (!r) return null;
    return { enabled: r.log_enabled === 1, secret: r.log_secret ?? this.rotate(serverId) };
  }

  /** New random secret: 9 digits so it is valid for sv_logsecret, unguessable enough on a LAN, rotated on every enable. */
  rotate(serverId: number): string {
    const secret = String(crypto.randomInt(100_000_000, 2_147_483_647));
    this.db.prepare("UPDATE servers SET log_secret = ? WHERE id = ?").run(secret, serverId);
    return secret;
  }

  setEnabled(serverId: number, enabled: boolean): void {
    this.db.prepare("UPDATE servers SET log_enabled = ? WHERE id = ?").run(enabled ? 1 : 0, serverId);
  }

  enabledServers(): { id: number; secret: string }[] {
    return (this.db.prepare("SELECT id, log_secret FROM servers WHERE log_enabled = 1 AND log_secret IS NOT NULL").all() as unknown as {
      id: number;
      log_secret: string;
    }[]).map((r) => ({ id: r.id, secret: r.log_secret }));
  }
}

// ------------------------------------------------------------------ presets

interface PresetRow {
  id: number;
  name: string;
  description: string;
  game: GameId;
  body: string;
  updated_at: string;
}
const toPreset = (r: PresetRow): PresetRecord => ({ id: r.id, name: r.name, description: r.description, game: r.game, body: r.body, updatedAt: r.updated_at });

export class PresetRepo {
  constructor(private readonly db: DB) {}
  list(): PresetRecord[] {
    return (this.db.prepare("SELECT * FROM presets ORDER BY game, name").all() as unknown as PresetRow[]).map(toPreset);
  }
  get(id: number): PresetRecord | null {
    const r = this.db.prepare("SELECT * FROM presets WHERE id = ?").get(id) as unknown as PresetRow | undefined;
    return r ? toPreset(r) : null;
  }
  create(p: Omit<PresetRecord, "id" | "updatedAt">): PresetRecord {
    const res = this.db.prepare("INSERT INTO presets (name, description, game, body) VALUES (?, ?, ?, ?)").run(p.name, p.description, p.game, p.body);
    return this.get(Number(res.lastInsertRowid))!;
  }
  update(id: number, p: Omit<PresetRecord, "id" | "updatedAt">): PresetRecord | null {
    this.db.prepare("UPDATE presets SET name = ?, description = ?, game = ?, body = ?, updated_at = ? WHERE id = ?").run(p.name, p.description, p.game, p.body, now(), id);
    return this.get(id);
  }
  delete(id: number): boolean {
    return this.db.prepare("DELETE FROM presets WHERE id = ?").run(id).changes > 0;
  }
}

// ------------------------------------------------------------------ saved / auto messages

interface MessageRow {
  id: number;
  text: string;
  interval_min: number | null;
  server_ids: string;
  enabled: number;
  last_sent_at: string | null;
}
const toMessage = (r: MessageRow): SavedMessage => ({
  id: r.id,
  text: r.text,
  intervalMin: r.interval_min,
  serverIds: ids(r.server_ids),
  enabled: r.enabled === 1,
  lastSentAt: r.last_sent_at,
});

export type MessageInput = Omit<SavedMessage, "id" | "lastSentAt">;

export class MessageRepo {
  constructor(private readonly db: DB) {}
  list(): SavedMessage[] {
    return (this.db.prepare("SELECT * FROM messages ORDER BY id").all() as unknown as MessageRow[]).map(toMessage);
  }
  get(id: number): SavedMessage | null {
    const r = this.db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as unknown as MessageRow | undefined;
    return r ? toMessage(r) : null;
  }
  create(m: MessageInput): SavedMessage {
    const res = this.db
      .prepare("INSERT INTO messages (text, interval_min, server_ids, enabled) VALUES (?, ?, ?, ?)")
      .run(m.text, m.intervalMin, JSON.stringify(m.serverIds), m.enabled ? 1 : 0);
    return this.get(Number(res.lastInsertRowid))!;
  }
  update(id: number, m: MessageInput): SavedMessage | null {
    this.db
      .prepare("UPDATE messages SET text = ?, interval_min = ?, server_ids = ?, enabled = ? WHERE id = ?")
      .run(m.text, m.intervalMin, JSON.stringify(m.serverIds), m.enabled ? 1 : 0, id);
    return this.get(id);
  }
  markSent(id: number, at: string): void {
    this.db.prepare("UPDATE messages SET last_sent_at = ? WHERE id = ?").run(at, id);
  }
  delete(id: number): boolean {
    return this.db.prepare("DELETE FROM messages WHERE id = ?").run(id).changes > 0;
  }
}

// ------------------------------------------------------------------ schedules

interface ScheduleRow {
  id: number;
  name: string;
  kind: "daily" | "interval";
  time: string | null;
  interval_min: number | null;
  server_ids: string;
  commands: string;
  enabled: number;
  last_run_at: string | null;
}
const toSchedule = (r: ScheduleRow): Schedule => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  time: r.time,
  intervalMin: r.interval_min,
  serverIds: ids(r.server_ids),
  commands: r.commands,
  enabled: r.enabled === 1,
  lastRunAt: r.last_run_at,
});

export type ScheduleInput = Omit<Schedule, "id" | "lastRunAt">;

export class ScheduleRepo {
  constructor(private readonly db: DB) {}
  list(): Schedule[] {
    return (this.db.prepare("SELECT * FROM schedules ORDER BY name").all() as unknown as ScheduleRow[]).map(toSchedule);
  }
  get(id: number): Schedule | null {
    const r = this.db.prepare("SELECT * FROM schedules WHERE id = ?").get(id) as unknown as ScheduleRow | undefined;
    return r ? toSchedule(r) : null;
  }
  create(s: ScheduleInput): Schedule {
    const res = this.db
      .prepare("INSERT INTO schedules (name, kind, time, interval_min, server_ids, commands, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(s.name, s.kind, s.time, s.intervalMin, JSON.stringify(s.serverIds), s.commands, s.enabled ? 1 : 0);
    return this.get(Number(res.lastInsertRowid))!;
  }
  update(id: number, s: ScheduleInput): Schedule | null {
    this.db
      .prepare("UPDATE schedules SET name = ?, kind = ?, time = ?, interval_min = ?, server_ids = ?, commands = ?, enabled = ? WHERE id = ?")
      .run(s.name, s.kind, s.time, s.intervalMin, JSON.stringify(s.serverIds), s.commands, s.enabled ? 1 : 0, id);
    return this.get(id);
  }
  markRun(id: number, at: string): void {
    this.db.prepare("UPDATE schedules SET last_run_at = ? WHERE id = ?").run(at, id);
  }
  delete(id: number): boolean {
    return this.db.prepare("DELETE FROM schedules WHERE id = ?").run(id).changes > 0;
  }
}

// ------------------------------------------------------------------ chat

export class ChatRepo {
  constructor(private readonly db: DB) {}

  add(m: Omit<ChatMessage, "id" | "serverName">): void {
    this.db
      .prepare("INSERT INTO chat_messages (server_id, ts, name, steam_id, team, team_only, message) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(m.serverId, m.ts, m.name.slice(0, 64), m.steamId, m.team, m.teamOnly ? 1 : 0, m.message.slice(0, 512));
  }

  search(opts: { serverId?: number; q?: string; limit: number; beforeId?: number }): ChatMessage[] {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts.serverId) {
      where.push("c.server_id = ?");
      params.push(opts.serverId);
    }
    if (opts.q) {
      where.push("(c.message LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR c.steam_id = ?)");
      const like = `%${opts.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      params.push(like, like, opts.q);
    }
    if (opts.beforeId) {
      where.push("c.id < ?");
      params.push(opts.beforeId);
    }
    params.push(opts.limit);
    const rows = this.db
      .prepare(
        `SELECT c.*, s.name AS server_name FROM chat_messages c LEFT JOIN servers s ON s.id = c.server_id
         ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY c.id DESC LIMIT ?`,
      )
      .all(...params) as unknown as {
      id: number;
      server_id: number;
      server_name: string | null;
      ts: string;
      name: string;
      steam_id: string | null;
      team: string | null;
      team_only: number;
      message: string;
    }[];
    return rows.map((r) => ({
      id: r.id,
      serverId: r.server_id,
      serverName: r.server_name,
      ts: r.ts,
      name: r.name,
      steamId: r.steam_id,
      team: r.team,
      teamOnly: r.team_only === 1,
      message: r.message,
    }));
  }
}

// ------------------------------------------------------------------ matches

export class MatchRepo {
  constructor(private readonly db: DB) {}

  create(serverId: number, state: Omit<MatchState, "id">): MatchState {
    const res = this.db
      .prepare("INSERT INTO matches (server_id, state, phase, started_at) VALUES (?, ?, ?, ?)")
      .run(serverId, JSON.stringify(state), state.phase, state.startedAt);
    return { ...state, id: Number(res.lastInsertRowid) };
  }

  save(m: MatchState): void {
    this.db.prepare("UPDATE matches SET state = ?, phase = ?, ended_at = ? WHERE id = ?").run(JSON.stringify(m), m.phase, m.endedAt, m.id);
  }

  saveRosters(id: number, team1: Iterable<string>, team2: Iterable<string>): void {
    this.db.prepare("UPDATE matches SET rosters = ? WHERE id = ?").run(JSON.stringify([[...team1], [...team2]]), id);
  }

  rosters(id: number): [string[], string[]] {
    const r = this.db.prepare("SELECT rosters FROM matches WHERE id = ?").get(id) as { rosters: string | null } | undefined;
    return r?.rosters ? (JSON.parse(r.rosters) as [string[], string[]]) : [[], []];
  }

  /** Matches that were running when the panel stopped. */
  active(): MatchState[] {
    return (this.db.prepare("SELECT id, state FROM matches WHERE phase != 'ended'").all() as unknown as { id: number; state: string }[]).map(
      (r) => ({ ...(JSON.parse(r.state) as MatchState), id: r.id }),
    );
  }

  history(limit: number): (MatchState & { serverName: string | null })[] {
    return (
      this.db
        .prepare("SELECT m.id, m.state, s.name AS server_name FROM matches m LEFT JOIN servers s ON s.id = m.server_id ORDER BY m.id DESC LIMIT ?")
        .all(limit) as unknown as { id: number; state: string; server_name: string | null }[]
    ).map((r) => ({ ...(JSON.parse(r.state) as MatchState), id: r.id, serverName: r.server_name }));
  }
}
