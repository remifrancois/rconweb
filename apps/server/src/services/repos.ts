import { BUILTIN_ROLES, PERMISSIONS, isBuiltinRole, normalizePermissions, type AdminPlugin, type AuditEntry, type BuiltinRole, type GameId, type Permission, type Role, type RoleInfo, type RoleInput, type ServerConfig, type ServerInput, type User } from "@rcon/shared";
import type { DB } from "../lib/db.js";
import type { SecretBox } from "../lib/crypto.js";
import { redactSecrets } from "../lib/redact.js";

interface ServerRow {
  id: number;
  name: string;
  game: GameId;
  host: string;
  port: number;
  rcon_port: number | null;
  rcon_user: string;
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
  rconUser: r.rcon_user,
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
    const { last: id } = this.db.prepare("UPDATE server_seq SET last = MAX(last, (SELECT COALESCE(MAX(id), 0) FROM servers)) + 1 RETURNING last").get() as { last: number };
    this.db
      .prepare(
        `INSERT INTO servers (id, name, game, host, port, rcon_port, rcon_user, rcon_password_enc, admin_plugin, grp, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.name,
        input.game,
        input.host,
        input.port,
        input.rconPort ?? null,
        input.rconUser ?? "",
        input.rconPassword ? this.box.encrypt(input.rconPassword) : null,
        input.adminPlugin,
        input.group ?? "",
        input.notes ?? "",
      );
    return this.get(id)!;
  }

  update(id: number, input: ServerInput): ServerConfig | null {
    const existing = this.get(id);
    if (!existing) return null;
    this.db
      .prepare(
        `UPDATE servers SET name = ?, game = ?, host = ?, port = ?, rcon_port = ?, rcon_user = ?, admin_plugin = ?, grp = ?, notes = ?
         WHERE id = ?`,
      )
      .run(input.name, input.game, input.host, input.port, input.rconPort ?? null, input.rconUser ?? "", input.adminPlugin, input.group ?? "", input.notes ?? "", id);
    if (input.rconPassword) {
      this.db.prepare("UPDATE servers SET rcon_password_enc = ? WHERE id = ?").run(this.box.encrypt(input.rconPassword), id);
    }
    return this.get(id);
  }

  /** Also removes the server from everything that would still act on it. History is kept. */
  delete(id: number): boolean {
    this.db.exec("BEGIN");
    try {
      const deleted = this.db.prepare("DELETE FROM servers WHERE id = ?").run(id).changes > 0;
      if (deleted) this.detach(id);
      this.db.exec("COMMIT");
      return deleted;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  private detach(id: number): void {
    const without = (ids: number[]) => ids.filter((x) => x !== id);
    for (const table of ["messages", "schedules", "lan_events"] as const) {
      const rows = this.db.prepare(`SELECT id, server_ids FROM ${table}`).all() as { id: number; server_ids: string }[];
      for (const r of rows) {
        const ids = JSON.parse(r.server_ids) as number[];
        if (!ids.includes(id)) continue;
        const left = without(ids);
        this.db.prepare(`UPDATE ${table} SET server_ids = ? WHERE id = ?`).run(JSON.stringify(left), r.id);
        // A timed job with no server left is switched off, so it is visible in the list.
        if (!left.length && table !== "lan_events") this.db.prepare(`UPDATE ${table} SET enabled = 0 WHERE id = ?`).run(r.id);
      }
    }
    for (const r of this.db.prepare("SELECT id, settings FROM tournaments").all() as { id: number; settings: string }[]) {
      const settings = JSON.parse(r.settings) as { serverIds?: number[] };
      if (!settings.serverIds?.includes(id)) continue;
      this.db.prepare("UPDATE tournaments SET settings = ? WHERE id = ?").run(JSON.stringify({ ...settings, serverIds: without(settings.serverIds) }), r.id);
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE matches SET phase = 'ended', ended_at = ?, state = json_set(state, '$.phase', 'ended', '$.endedAt', ?, '$.endedBy', 'admin')
         WHERE server_id = ? AND phase != 'ended'`,
      )
      .run(now, now, id);
  }
}

interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: BuiltinRole;
  role_id: string | null;
  role_name: string | null;
  role_permissions: string | null;
  created_at: string;
}

/** Unknown names (from a newer or edited database) are dropped, never guessed. */
function parsePermissions(json: string | null): Permission[] {
  try {
    const list: unknown = JSON.parse(json ?? "[]");
    return Array.isArray(list) ? normalizePermissions(PERMISSIONS.filter((p) => list.includes(p))) : [];
  } catch {
    return [];
  }
}

const toUser = (r: UserRow): User => ({
  id: r.id,
  username: r.username,
  role: r.role_id ?? r.role,
  roleName: r.role_name,
  permissions: r.role_id ? parsePermissions(r.role_permissions) : [...BUILTIN_ROLES[r.role]],
  createdAt: r.created_at,
});

const USERS = "SELECT u.*, r.name AS role_name, r.permissions AS role_permissions FROM users u LEFT JOIN roles r ON r.id = u.role_id";
/** The two columns behind a role id. */
const roleColumns = (role: Role): [string, string | null] => (isBuiltinRole(role) ? [role, null] : ["viewer", role]);

export class UserRepo {
  constructor(private readonly db: DB) {}

  count(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
  }

  list(): User[] {
    return (this.db.prepare(`${USERS} ORDER BY u.username`).all() as unknown as UserRow[]).map(toUser);
  }

  get(id: number): User | null {
    const r = this.db.prepare(`${USERS} WHERE u.id = ?`).get(id) as unknown as UserRow | undefined;
    return r ? toUser(r) : null;
  }

  findForLogin(username: string): { user: User; hash: string } | null {
    const r = this.db.prepare(`${USERS} WHERE u.username = ?`).get(username) as unknown as UserRow | undefined;
    return r ? { user: toUser(r), hash: r.password_hash } : null;
  }

  create(username: string, passwordHash: string, role: Role): User {
    const res = this.db
      .prepare("INSERT INTO users (username, password_hash, role, role_id) VALUES (?, ?, ?, ?)")
      .run(username, passwordHash, ...roleColumns(role));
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
    if (fields.role) this.db.prepare("UPDATE users SET role = ?, role_id = ? WHERE id = ?").run(...roleColumns(fields.role), id);
    if (fields.passwordHash) this.db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(fields.passwordHash, id);
    return this.get(id);
  }

  /** Swaps a hash for a stronger one of the same password, unless the password changed meanwhile. */
  replaceHash(id: number, oldHash: string, newHash: string): void {
    this.db.prepare("UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?").run(newHash, id, oldHash);
  }

  delete(id: number): boolean {
    return this.db.prepare("DELETE FROM users WHERE id = ?").run(id).changes > 0;
  }

  adminCount(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number }).n;
  }
}

interface RoleRow {
  id: string;
  name: string;
  description: string;
  permissions: string;
  users: number;
}

/** Custom roles. The built-in ones live in code (BUILTIN_ROLES) and can't be changed. */
export class RoleRepo {
  constructor(private readonly db: DB) {}

  list(): RoleInfo[] {
    const count = (role: string) => (this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = ? AND role_id IS NULL").get(role) as { n: number }).n;
    const builtin = (Object.keys(BUILTIN_ROLES) as BuiltinRole[]).map((id): RoleInfo => ({
      id, name: id, description: "", permissions: [...BUILTIN_ROLES[id]], builtin: true, users: count(id),
    }));
    const rows = this.db
      .prepare("SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id) AS users FROM roles r ORDER BY r.name COLLATE NOCASE")
      .all() as unknown as RoleRow[];
    return [...builtin, ...rows.map((r): RoleInfo => ({ id: r.id, name: r.name, description: r.description, permissions: parsePermissions(r.permissions), builtin: false, users: r.users }))];
  }

  get(id: string): RoleInfo | null {
    return this.list().find((r) => r.id === id) ?? null;
  }

  nameTaken(name: string, exceptId?: string): boolean {
    return this.list().some((r) => r.id !== exceptId && r.name.toLowerCase() === name.toLowerCase());
  }

  create(id: string, input: RoleInput): RoleInfo {
    this.db
      .prepare("INSERT INTO roles (id, name, description, permissions) VALUES (?, ?, ?, ?)")
      .run(id, input.name, input.description, JSON.stringify(normalizePermissions(input.permissions)));
    return this.get(id)!;
  }

  update(id: string, input: RoleInput): RoleInfo | null {
    this.db
      .prepare("UPDATE roles SET name = ?, description = ?, permissions = ? WHERE id = ?")
      .run(input.name, input.description, JSON.stringify(normalizePermissions(input.permissions)), id);
    return this.get(id);
  }

  /** False when an account still has the role. */
  delete(id: string): boolean {
    return this.db.prepare("DELETE FROM roles WHERE id = ? AND NOT EXISTS (SELECT 1 FROM users WHERE role_id = roles.id)").run(id).changes > 0;
  }
}

export class AuditRepo {
  constructor(private readonly db: DB) {}

  add(username: string, serverId: number | null, action: string, detail: string): void {
    this.db
      .prepare("INSERT INTO audit_log (username, server_id, action, detail) VALUES (?, ?, ?, ?)")
      .run(username, serverId, action, redactSecrets(detail).slice(0, 2000));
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
