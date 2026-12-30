import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export type DB = DatabaseSync;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin','operator','viewer')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE sessions (
    sid TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_expires ON sessions(expires_at);
  CREATE TABLE servers (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    game TEXT NOT NULL CHECK (game IN ('cs16','css','cs2')),
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    rcon_port INTEGER,
    rcon_password_enc TEXT,
    admin_plugin TEXT NOT NULL DEFAULT 'none',
    grp TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    ts TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    username TEXT NOT NULL,
    server_id INTEGER,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX audit_ts ON audit_log(ts);
  `,
  `
  ALTER TABLE servers ADD COLUMN log_enabled INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE servers ADD COLUMN log_secret TEXT;
  CREATE TABLE presets (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    game TEXT NOT NULL CHECK (game IN ('cs16','css','cs2')),
    body TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY,
    text TEXT NOT NULL,
    interval_min INTEGER,
    server_ids TEXT NOT NULL DEFAULT '[]',
    enabled INTEGER NOT NULL DEFAULT 1,
    last_sent_at TEXT
  );
  CREATE TABLE schedules (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('daily','interval')),
    time TEXT,
    interval_min INTEGER,
    server_ids TEXT NOT NULL DEFAULT '[]',
    commands TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    last_run_at TEXT
  );
  CREATE TABLE chat_messages (
    id INTEGER PRIMARY KEY,
    server_id INTEGER NOT NULL,
    ts TEXT NOT NULL,
    name TEXT NOT NULL,
    steam_id TEXT,
    team TEXT,
    team_only INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL
  );
  CREATE INDEX chat_server_ts ON chat_messages(server_id, id);
  CREATE TABLE matches (
    id INTEGER PRIMARY KEY,
    server_id INTEGER NOT NULL,
    state TEXT NOT NULL,
    phase TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT
  );
  CREATE INDEX matches_server ON matches(server_id, id);
  `,
  `
  CREATE TABLE lan_events (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    venue TEXT NOT NULL DEFAULT '',
    starts_at TEXT,
    ends_at TEXT,
    notes TEXT NOT NULL DEFAULT '',
    server_ids TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE lan_players (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES lan_events(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    steam_id TEXT,
    team TEXT NOT NULL DEFAULT '',
    seat TEXT NOT NULL DEFAULT '',
    checked_in_at TEXT
  );
  CREATE INDEX lan_players_event ON lan_players(event_id);
  CREATE TABLE tournaments (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    game TEXT NOT NULL CHECK (game IN ('cs16','css','cs2')),
    status TEXT NOT NULL DEFAULT 'draft',
    format TEXT NOT NULL,
    teams TEXT NOT NULL DEFAULT '[]',
    options TEXT NOT NULL,
    settings TEXT NOT NULL,
    data TEXT,
    lan_event_id INTEGER REFERENCES lan_events(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE TABLE webhooks (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('discord','json')),
    url_enc TEXT NOT NULL,
    url_host TEXT NOT NULL,
    events TEXT NOT NULL DEFAULT '[]',
    enabled INTEGER NOT NULL DEFAULT 1
  );
  `,
  `
  ALTER TABLE servers ADD COLUMN rank_chat INTEGER NOT NULL DEFAULT 1;
  CREATE TABLE player_stats (
    steam_id TEXT NOT NULL,
    server_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    kills INTEGER NOT NULL DEFAULT 0,
    deaths INTEGER NOT NULL DEFAULT 0,
    headshots INTEGER NOT NULL DEFAULT 0,
    assists INTEGER NOT NULL DEFAULT 0,
    teamkills INTEGER NOT NULL DEFAULT 0,
    rounds INTEGER NOT NULL DEFAULT 0,
    rounds_won INTEGER NOT NULL DEFAULT 0,
    plants INTEGER NOT NULL DEFAULT 0,
    defuses INTEGER NOT NULL DEFAULT 0,
    skill REAL NOT NULL DEFAULT 1000,
    playtime_sec INTEGER NOT NULL DEFAULT 0,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    PRIMARY KEY (steam_id, server_id)
  );
  CREATE INDEX player_stats_skill ON player_stats(server_id, skill DESC);
  CREATE TABLE weapon_stats (
    steam_id TEXT NOT NULL,
    server_id INTEGER NOT NULL,
    weapon TEXT NOT NULL,
    kills INTEGER NOT NULL DEFAULT 0,
    headshots INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (steam_id, server_id, weapon)
  );
  `,
  // Game modules: the game column accepts every id of the registry (validated by the API), so new modules need no migration.
  `
  CREATE TABLE servers_new (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    game TEXT NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    rcon_port INTEGER,
    rcon_password_enc TEXT,
    admin_plugin TEXT NOT NULL DEFAULT 'none',
    grp TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    log_enabled INTEGER NOT NULL DEFAULT 0,
    log_secret TEXT,
    rank_chat INTEGER NOT NULL DEFAULT 1
  );
  INSERT INTO servers_new (id, name, game, host, port, rcon_port, rcon_password_enc, admin_plugin, grp, notes, created_at, log_enabled, log_secret, rank_chat)
    SELECT id, name, game, host, port, rcon_port, rcon_password_enc, admin_plugin, grp, notes, created_at, log_enabled, log_secret, rank_chat FROM servers;
  DROP TABLE servers;
  ALTER TABLE servers_new RENAME TO servers;

  CREATE TABLE presets_new (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    game TEXT NOT NULL,
    body TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  INSERT INTO presets_new (id, name, description, game, body, updated_at) SELECT id, name, description, game, body, updated_at FROM presets;
  DROP TABLE presets;
  ALTER TABLE presets_new RENAME TO presets;

  CREATE TABLE tournaments_new (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    game TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    format TEXT NOT NULL,
    teams TEXT NOT NULL DEFAULT '[]',
    options TEXT NOT NULL,
    settings TEXT NOT NULL,
    data TEXT,
    lan_event_id INTEGER REFERENCES lan_events(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  INSERT INTO tournaments_new (id, name, game, status, format, teams, options, settings, data, lan_event_id, created_at, updated_at)
    SELECT id, name, game, status, format, teams, options, settings, data, lan_event_id, created_at, updated_at FROM tournaments;
  DROP TABLE tournaments;
  ALTER TABLE tournaments_new RENAME TO tournaments;
  `,
  `
  CREATE TABLE lan_settings (
    event_id INTEGER PRIMARY KEY REFERENCES lan_events(id) ON DELETE CASCADE,
    rules TEXT NOT NULL DEFAULT '',
    seat_rows INTEGER NOT NULL DEFAULT 6,
    seat_cols INTEGER NOT NULL DEFAULT 10,
    team_min INTEGER NOT NULL DEFAULT 1,
    team_max INTEGER NOT NULL DEFAULT 10,
    closed_at TEXT,
    archive TEXT,
    auto_publish_min INTEGER NOT NULL DEFAULT 0,
    last_published_at TEXT,
    baseline TEXT,
    baseline_at TEXT
  );
  CREATE TABLE lan_schedule (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES lan_events(id) ON DELETE CASCADE,
    at TEXT NOT NULL,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    tournament_id INTEGER,
    match_id TEXT,
    announce_min INTEGER,
    announced_at TEXT
  );
  CREATE INDEX lan_schedule_event ON lan_schedule(event_id, at);
  CREATE TABLE lan_calls (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES lan_events(id) ON DELETE CASCADE,
    team1 TEXT NOT NULL DEFAULT '',
    team2 TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL DEFAULT '',
    server_id INTEGER,
    seats TEXT NOT NULL DEFAULT '',
    tournament_id INTEGER,
    match_id TEXT,
    all_servers INTEGER NOT NULL DEFAULT 0,
    ttl_min INTEGER NOT NULL DEFAULT 10,
    created_at TEXT NOT NULL,
    created_by TEXT NOT NULL DEFAULT '',
    ack_at TEXT
  );
  CREATE INDEX lan_calls_event ON lan_calls(event_id, id);
  CREATE TABLE lan_registrations (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES lan_events(id) ON DELETE CASCADE,
    team TEXT NOT NULL,
    tag TEXT NOT NULL DEFAULT '',
    contact TEXT NOT NULL DEFAULT '',
    tournament_id INTEGER,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','waitlist')),
    note TEXT NOT NULL DEFAULT '',
    players TEXT NOT NULL DEFAULT '[]',
    player_ids TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    decided_at TEXT
  );
  CREATE INDEX lan_registrations_event ON lan_registrations(event_id);
  CREATE TABLE lan_announcements (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES lan_events(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX lan_announcements_event ON lan_announcements(event_id, id);
  `,
  // Server ids are never reused: schedules, messages and history refer to them. Start above every id
  // ever mentioned, including by servers deleted before this migration.
  `
  CREATE TABLE server_seq (last INTEGER NOT NULL);
  INSERT INTO server_seq SELECT COALESCE(MAX(id), 0) FROM (
    SELECT id FROM servers
    UNION ALL SELECT server_id FROM chat_messages
    UNION ALL SELECT server_id FROM matches
    UNION ALL SELECT server_id FROM player_stats
    UNION ALL SELECT server_id FROM audit_log
    UNION ALL SELECT j.value FROM messages, json_each(messages.server_ids) j
    UNION ALL SELECT j.value FROM schedules, json_each(schedules.server_ids) j
    UNION ALL SELECT j.value FROM lan_events, json_each(lan_events.server_ids) j
    UNION ALL SELECT j.value FROM tournaments, json_each(tournaments.settings, '$.serverIds') j
  );
  `,
  // Which players started on each team, so halftime scores stay right after a restart.
  `ALTER TABLE matches ADD COLUMN rosters TEXT;`,
  // Fingerprint of each agent's current certificate, so a re-issued bundle retires the old one.
  `ALTER TABLE agents ADD COLUMN fingerprint TEXT;`,
  // Remote administration user name, for protocols that have one (TrackMania).
  `ALTER TABLE servers ADD COLUMN rcon_user TEXT NOT NULL DEFAULT '';`,
  // Custom roles. users.role stays 'viewer' for them, so an older panel gives no more than reading.
  `
  CREATE TABLE roles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT NOT NULL DEFAULT '',
    permissions TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  ALTER TABLE users ADD COLUMN role_id TEXT REFERENCES roles(id);
  INSERT INTO roles (id, name, description, permissions) VALUES
    ('lan-admin', 'LAN administrator', 'Runs a whole LAN event: players, seating, schedule, tournaments and the servers of the event.',
      '["servers.control","players.moderate","chat.send","matches.run","tournaments.run","tournaments.manage","lan.run","lan.manage"]'),
    ('tournament-admin', 'Tournament admin', 'Creates tournaments, starts them, corrects results and runs the matches.',
      '["chat.send","matches.run","tournaments.run","tournaments.manage"]'),
    ('referee', 'Referee', 'Runs matches and map vetoes, enters scores, and can kick or ban.',
      '["players.moderate","chat.send","matches.run","tournaments.run"]'),
    ('moderator', 'Moderator', 'Keeps order in game: chat messages, kicks and bans.',
      '["players.moderate","chat.send"]'),
    ('technician', 'Server technician', 'Adds and configures game servers, presets and schedules. No users, no tournaments.',
      '["servers.manage","servers.control","console.use","chat.send","presets.manage","schedules.manage"]');
  `,
  // Skins saved for everyone, and panel-wide choices.
  `
  CREATE TABLE themes (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE panel_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
];

export function openDb(dataDir: string): DB {
  const file = path.join(dataDir, "rcon.sqlite");
  // Owner only, also when the folder was created by hand. SQLite gives its -wal and -shm files the same mode.
  fs.closeSync(fs.openSync(file, "a", 0o600));
  if (process.platform !== "win32") fs.chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;");
  migrate(db);
  return db;
}

export function openMemoryDb(): DB {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  return db;
}

export function migrate(db: DB, upTo = MIGRATIONS.length): void {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = row.user_version; v < upTo; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
}
