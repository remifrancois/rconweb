import type { AdminPlugin, AuditEntry, GameId, Role, ServerConfig, ServerInput, User } from "@rcon/shared";
import type { DB } from "../lib/db.js";
import type { SecretBox } from "../lib/crypto.js";

interface ServerRow {
  id: number;
  name: string;
  game: GameId;
  host: string;
  port: number;
  rcon_port: number | null;
  rcon_password_enc: string | null;
  admin_plugin: AdminPlugin;
  grp: string;
  notes: string;
  created_at: string;
}

const toServer = (r: ServerRow): ServerConfig => ({
  id: r.id,
  name: r.name,
  game: r.game,
  host: r.host,
  port: r.port,
  rconPort: r.rcon_port,
  adminPlugin: r.admin_plugin,
  group: r.grp,
  notes: r.notes,
  hasPassword: !!r.rcon_password_enc,
  createdAt: r.created_at,
});

export class ServerRepo {
  constructor(
    private readonly db: DB,
    private readonly box: SecretBox,
  ) {}

  list(): ServerConfig[] {
    const rows = this.db.prepare("SELECT * FROM servers ORDER BY grp, name").all() as unknown as ServerRow[];
    return rows.map(toServer);
  }

  get(id: number): ServerConfig | null {
    const row = this.db.prepare("SELECT * FROM servers WHERE id = ?").get(id) as unknown as ServerRow | undefined;
    return row ? toServer(row) : null;
  }

  /** Decrypted RCON password. Never returned through the API. */
  password(id: number): string | null {
    const row = this.db.prepare("SELECT rcon_password_enc FROM servers WHERE id = ?").get(id) as
      | { rcon_password_enc: string | null }
      | undefined;
    return row?.rcon_password_enc ? this.box.decrypt(row.rcon_password_enc) : null;
  }

  create(input: ServerInput): ServerConfig {
    const res = this.db
      .prepare(
        `INSERT INTO servers (name, game, host, port, rcon_port, rcon_password_enc, admin_plugin, grp, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.name,
        input.game,
        input.host,
        input.port,
        input.rconPort ?? null,
        input.rconPassword ? this.box.encrypt(input.rconPassword) : null,
        input.adminPlugin,
        input.group ?? "",
        input.notes ?? "",
      );
    return this.get(Number(res.lastInsertRowid))!;
  }

  update(id: number, input: ServerInput): ServerConfig | null {
    const existing = this.get(id);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE servers SET name = ?, game = ?, host = ?, port = ?, rcon_port = ?, admin_plugin = ?, grp = ?, notes = ?
         WHERE id = ?`,
      )
      .run(input.name, input.game, input.host, input.port, input.rconPort ?? null, input.adminPlugin, input.group ?? "", input.notes ?? "", id);
    if (input.rconPassword) {
      this.db.prepare("UPDATE servers SET rcon_password_enc = ? WHERE id = ?").run(this.box.encrypt(input.rconPassword), id);
    }
    return this.get(id);
  }

  delete(id: number): boolean {
    return this.db.prepare("DELETE FROM servers WHERE id = ?").run(id).changes > 0;
  }
}

interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: Role;
  created_at: string;
}

const toUser = (r: UserRow): User => ({ id: r.id, username: r.username, role: r.role, createdAt: r.created_at });

export class UserRepo {
  constructor(private readonly db: DB) {}

  count(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
  }

  list(): User[] {
    return (this.db.prepare("SELECT * FROM users ORDER BY username").all() as unknown as UserRow[]).map(toUser);
  }

  get(id: number): User | null {
    const r = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as unknown as UserRow | undefined;
    return r ? toUser(r) : null;
  }

  findForLogin(username: string): { user: User; hash: string } | null {
    const r = this.db.prepare("SELECT * FROM users WHERE username = ?").get(username) as unknown as UserRow | undefined;
    return r ? { user: toUser(r), hash: r.password_hash } : null;
  }

  create(username: string, passwordHash: string, role: Role): User {
    const res = this.db
      .prepare("INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)")
      .run(username, passwordHash, role);
    return this.get(Number(res.lastInsertRowid))!;
  }

  /** Creates the first admin only if no user exists yet (atomic). */
  createFirstAdmin(username: string, passwordHash: string): User | null {
    const res = this.db
      .prepare(
        "INSERT INTO users (username, password_hash, role) SELECT ?, ?, 'admin' WHERE NOT EXISTS (SELECT 1 FROM users)",
      )
      .run(username, passwordHash);
    return res.changes > 0 ? this.get(Number(res.lastInsertRowid)) : null;
  }

  update(id: number, fields: { role?: Role; passwordHash?: string }): User | null {
    if (fields.role) this.db.prepare("UPDATE users SET role = ? WHERE id = ?").run(fields.role, id);
    if (fields.passwordHash) this.db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(fields.passwordHash, id);
    return this.get(id);
  }

  delete(id: number): boolean {
    return this.db.prepare("DELETE FROM users WHERE id = ?").run(id).changes > 0;
  }

  adminCount(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number }).n;
  }
}

export class AuditRepo {
  constructor(private readonly db: DB) {}

  add(username: string, serverId: number | null, action: string, detail: string): void {
    this.db
      .prepare("INSERT INTO audit_log (username, server_id, action, detail) VALUES (?, ?, ?, ?)")
      .run(username, serverId, action, detail.slice(0, 2000));
  }

  list(opts: { limit: number; serverId?: number }): AuditEntry[] {
    const where = opts.serverId ? "WHERE a.server_id = ?" : "";
    const params: (number | string)[] = opts.serverId ? [opts.serverId, opts.limit] : [opts.limit];
    const rows = this.db
      .prepare(
        `SELECT a.id, a.ts, a.username, a.server_id, s.name AS server_name, a.action, a.detail
         FROM audit_log a LEFT JOIN servers s ON s.id = a.server_id
         ${where} ORDER BY a.id DESC LIMIT ?`,
      )
      .all(...params) as unknown as {
      id: number;
      ts: string;
      username: string;
      server_id: number | null;
      server_name: string | null;
      action: string;
      detail: string;
    }[];
    return rows.map((r) => ({
      id: r.id,
      ts: r.ts,
      username: r.username,
      serverId: r.server_id,
      serverName: r.server_name,
      action: r.action,
      detail: r.detail,
    }));
  }
}
