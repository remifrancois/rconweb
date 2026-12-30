import type {
  AgentRecord,
  GameId,
  LanEvent,
  LanPlayer,
  Tournament,
  TournamentFormat,
  TournamentOptions,
  TournamentRecord,
  TournamentSettings,
  TournamentTeam,
  Webhook,
  WebhookEvent,
} from "@rcon/shared";
import type { DB } from "../lib/db.js";
import type { SecretBox } from "../lib/crypto.js";

const now = () => new Date().toISOString();
const json = <T>(s: string | null, fallback: T): T => {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

// ------------------------------------------------------------------ tournaments

interface TournamentRow {
  id: number;
  name: string;
  game: GameId;
  status: TournamentRecord["status"];
  format: TournamentFormat;
  teams: string;
  options: string;
  settings: string;
  data: string | null;
  lan_event_id: number | null;
  created_at: string;
  updated_at: string;
}

const toTournament = (r: TournamentRow): TournamentRecord => ({
  id: r.id,
  name: r.name,
  game: r.game,
  status: r.status,
  format: r.format,
  teams: json<TournamentTeam[]>(r.teams, []),
  options: json<TournamentOptions>(r.options, { bestOf: 1, mapPool: [] }),
  settings: json<TournamentSettings>(r.settings, {
    presetId: "5v5",
    knife: true,
    serverIds: [],
    password: "",
    record: false,
    autoAdvance: true,
    playersPerTeam: 5,
  }),
  data: json<Tournament | null>(r.data, null),
  lanEventId: r.lan_event_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export type TournamentInput = Pick<TournamentRecord, "name" | "game" | "format" | "teams" | "options" | "settings" | "lanEventId">;

export class TournamentRepo {
  constructor(private readonly db: DB) {}

  list(): TournamentRecord[] {
    return (this.db.prepare("SELECT * FROM tournaments ORDER BY id DESC").all() as unknown as TournamentRow[]).map(toTournament);
  }

  get(id: number): TournamentRecord | null {
    const r = this.db.prepare("SELECT * FROM tournaments WHERE id = ?").get(id) as unknown as TournamentRow | undefined;
    return r ? toTournament(r) : null;
  }

  create(t: TournamentInput): TournamentRecord {
    const res = this.db
      .prepare("INSERT INTO tournaments (name, game, format, teams, options, settings, lan_event_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(t.name, t.game, t.format, JSON.stringify(t.teams), JSON.stringify(t.options), JSON.stringify(t.settings), t.lanEventId);
    return this.get(Number(res.lastInsertRowid))!;
  }

  update(id: number, t: TournamentInput): TournamentRecord | null {
    this.db
      .prepare("UPDATE tournaments SET name = ?, game = ?, format = ?, teams = ?, options = ?, settings = ?, lan_event_id = ?, updated_at = ? WHERE id = ?")
      .run(t.name, t.game, t.format, JSON.stringify(t.teams), JSON.stringify(t.options), JSON.stringify(t.settings), t.lanEventId, now(), id);
    return this.get(id);
  }

  saveData(id: number, status: TournamentRecord["status"], data: Tournament | null): void {
    this.db.prepare("UPDATE tournaments SET status = ?, data = ?, updated_at = ? WHERE id = ?").run(status, data ? JSON.stringify(data) : null, now(), id);
  }

  delete(id: number): boolean {
    return this.db.prepare("DELETE FROM tournaments WHERE id = ?").run(id).changes > 0;
  }
}

// ------------------------------------------------------------------ LAN events

interface LanRow {
  id: number;
  name: string;
  venue: string;
  starts_at: string | null;
  ends_at: string | null;
  notes: string;
  server_ids: string;
  created_at: string;
}
const toLan = (r: LanRow): LanEvent => ({
  id: r.id,
  name: r.name,
  venue: r.venue,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  notes: r.notes,
  serverIds: json<number[]>(r.server_ids, []),
  createdAt: r.created_at,
});

interface PlayerRow {
  id: number;
  event_id: number;
  name: string;
  steam_id: string | null;
  team: string;
  seat: string;
  checked_in_at: string | null;
}
const toPlayer = (r: PlayerRow): LanPlayer => ({
  id: r.id,
  eventId: r.event_id,
  name: r.name,
  steamId: r.steam_id,
  team: r.team,
  seat: r.seat,
  checkedInAt: r.checked_in_at,
});

export type LanInput = Omit<LanEvent, "id" | "createdAt">;
export type LanPlayerInput = Pick<LanPlayer, "name" | "steamId" | "team" | "seat">;

export class LanRepo {
  constructor(private readonly db: DB) {}

  list(): LanEvent[] {
    return (this.db.prepare("SELECT * FROM lan_events ORDER BY COALESCE(starts_at, created_at) DESC").all() as unknown as LanRow[]).map(toLan);
  }
  get(id: number): LanEvent | null {
    const r = this.db.prepare("SELECT * FROM lan_events WHERE id = ?").get(id) as unknown as LanRow | undefined;
    return r ? toLan(r) : null;
  }
  create(e: LanInput): LanEvent {
    const res = this.db
      .prepare("INSERT INTO lan_events (name, venue, starts_at, ends_at, notes, server_ids) VALUES (?, ?, ?, ?, ?, ?)")
      .run(e.name, e.venue, e.startsAt, e.endsAt, e.notes, JSON.stringify(e.serverIds));
    return this.get(Number(res.lastInsertRowid))!;
  }
  update(id: number, e: LanInput): LanEvent | null {
    this.db
      .prepare("UPDATE lan_events SET name = ?, venue = ?, starts_at = ?, ends_at = ?, notes = ?, server_ids = ? WHERE id = ?")
      .run(e.name, e.venue, e.startsAt, e.endsAt, e.notes, JSON.stringify(e.serverIds), id);
    return this.get(id);
  }
  delete(id: number): boolean {
    return this.db.prepare("DELETE FROM lan_events WHERE id = ?").run(id).changes > 0;
  }

  players(eventId: number): LanPlayer[] {
    return (this.db.prepare("SELECT * FROM lan_players WHERE event_id = ? ORDER BY team, name").all(eventId) as unknown as PlayerRow[]).map(toPlayer);
  }
  player(id: number): LanPlayer | null {
    const r = this.db.prepare("SELECT * FROM lan_players WHERE id = ?").get(id) as unknown as PlayerRow | undefined;
    return r ? toPlayer(r) : null;
  }
  addPlayers(eventId: number, list: LanPlayerInput[]): number {
    const stmt = this.db.prepare("INSERT INTO lan_players (event_id, name, steam_id, team, seat) VALUES (?, ?, ?, ?, ?)");
    this.db.exec("BEGIN");
    try {
      for (const p of list) stmt.run(eventId, p.name, p.steamId, p.team, p.seat);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return list.length;
  }
  updatePlayer(id: number, p: LanPlayerInput): LanPlayer | null {
    this.db.prepare("UPDATE lan_players SET name = ?, steam_id = ?, team = ?, seat = ? WHERE id = ?").run(p.name, p.steamId, p.team, p.seat, id);
    return this.player(id);
  }
  checkIn(id: number, checkedIn: boolean): LanPlayer | null {
    this.db.prepare("UPDATE lan_players SET checked_in_at = ? WHERE id = ?").run(checkedIn ? now() : null, id);
    return this.player(id);
  }
  deletePlayer(id: number): boolean {
    return this.db.prepare("DELETE FROM lan_players WHERE id = ?").run(id).changes > 0;
  }
}

// ------------------------------------------------------------------ agents

export class AgentRepo {
  constructor(private readonly db: DB) {}
  list(): AgentRecord[] {
    return (this.db.prepare("SELECT id, name, url, created_at FROM agents ORDER BY name").all() as unknown as { id: string; name: string; url: string; created_at: string }[]).map((r) => ({
      id: r.id,
      name: r.name,
      url: r.url,
      createdAt: r.created_at,
    }));
  }
  get(id: string): AgentRecord | null {
    return this.list().find((a) => a.id === id) ?? null;
  }
  fingerprint(id: string): string | null {
    const r = this.db.prepare("SELECT fingerprint FROM agents WHERE id = ?").get(id) as { fingerprint: string | null } | undefined;
    return r?.fingerprint ?? null;
  }
  setFingerprint(id: string, value: string): void {
    this.db.prepare("UPDATE agents SET fingerprint = ? WHERE id = ?").run(value, id);
  }
  create(a: Omit<AgentRecord, "createdAt">): AgentRecord {
    this.db.prepare("INSERT INTO agents (id, name, url) VALUES (?, ?, ?)").run(a.id, a.name, a.url);
    return this.get(a.id)!;
  }
  update(id: string, a: { name: string; url: string }): AgentRecord | null {
    this.db.prepare("UPDATE agents SET name = ?, url = ? WHERE id = ?").run(a.name, a.url, id);
    return this.get(id);
  }
  delete(id: string): boolean {
    return this.db.prepare("DELETE FROM agents WHERE id = ?").run(id).changes > 0;
  }
}

// ------------------------------------------------------------------ webhooks

interface WebhookRow {
  id: number;
  name: string;
  kind: Webhook["kind"];
  url_enc: string;
  url_host: string;
  events: string;
  enabled: number;
}

export class WebhookRepo {
  constructor(
    private readonly db: DB,
    private readonly box: SecretBox,
  ) {}

  private toWebhook = (r: WebhookRow): Webhook => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    urlHost: r.url_host,
    events: json<WebhookEvent[]>(r.events, []),
    enabled: r.enabled === 1,
  });

  list(): Webhook[] {
    return (this.db.prepare("SELECT * FROM webhooks ORDER BY name").all() as unknown as WebhookRow[]).map(this.toWebhook);
  }
  get(id: number): Webhook | null {
    const r = this.db.prepare("SELECT * FROM webhooks WHERE id = ?").get(id) as unknown as WebhookRow | undefined;
    return r ? this.toWebhook(r) : null;
  }
  /** Decrypted target URL (contains the webhook token). Never returned through the API. */
  url(id: number): string | null {
    const r = this.db.prepare("SELECT url_enc FROM webhooks WHERE id = ?").get(id) as { url_enc: string } | undefined;
    return r ? this.box.decrypt(r.url_enc) : null;
  }
  create(w: { name: string; kind: Webhook["kind"]; url: string; events: WebhookEvent[]; enabled: boolean }): Webhook {
    const res = this.db
      .prepare("INSERT INTO webhooks (name, kind, url_enc, url_host, events, enabled) VALUES (?, ?, ?, ?, ?, ?)")
      .run(w.name, w.kind, this.box.encrypt(w.url), new URL(w.url).host, JSON.stringify(w.events), w.enabled ? 1 : 0);
    return this.get(Number(res.lastInsertRowid))!;
  }
  update(id: number, w: { name: string; kind: Webhook["kind"]; url?: string; events: WebhookEvent[]; enabled: boolean }): Webhook | null {
    this.db.prepare("UPDATE webhooks SET name = ?, kind = ?, events = ?, enabled = ? WHERE id = ?").run(w.name, w.kind, JSON.stringify(w.events), w.enabled ? 1 : 0, id);
    if (w.url) this.db.prepare("UPDATE webhooks SET url_enc = ?, url_host = ? WHERE id = ?").run(this.box.encrypt(w.url), new URL(w.url).host, id);
    return this.get(id);
  }
  delete(id: number): boolean {
    return this.db.prepare("DELETE FROM webhooks WHERE id = ?").run(id).changes > 0;
  }
}
