import type { Session } from "fastify";
import type { SessionStore } from "@fastify/session";
import type { DB } from "./db.js";

type Cb = (err?: unknown) => void;
type GetCb = (err: unknown, session?: Session | null) => void;

interface StoredSession {
  cookie?: { expires?: string | Date | null };
  __fastifySessionMetadata?: { generation?: string };
}

/** @fastify/session store backed by the SQLite database, so logins survive restarts. */
export class SqliteSessionStore implements SessionStore {
  constructor(
    private readonly db: DB,
    private readonly defaultTtlMs: number,
  ) {
    setInterval(() => this.prune(), 15 * 60_000).unref();
  }

  set(sid: string, session: Session, cb: Cb): void {
    try {
      const cookie = (session as unknown as StoredSession).cookie;
      const exp = cookie?.expires ? new Date(cookie.expires).getTime() : Date.now() + this.defaultTtlMs;
      this.db
        .prepare("INSERT INTO sessions (sid, data, expires_at) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at")
        .run(sid, JSON.stringify(session), exp);
      cb();
    } catch (e) {
      cb(e);
    }
  }

  /** Writes only if the stored session still has the expected generation (SQLite calls are synchronous, so this is atomic). */
  compareAndSet(sid: string, expectedGeneration: string, session: Session, cb: Cb): void {
    try {
      const row = this.db.prepare("SELECT data FROM sessions WHERE sid = ?").get(sid) as { data: string } | undefined;
      const stored = row ? (JSON.parse(row.data) as StoredSession) : null;
      const generation = stored?.__fastifySessionMetadata?.generation ?? sid;
      if (!stored || generation !== expectedGeneration) {
        cb(Object.assign(new Error("The session does not exist or has changed"), { code: "ENOENT" }));
        return;
      }
      this.set(sid, session, cb);
    } catch (e) {
      cb(e);
    }
  }

  get(sid: string, cb: GetCb): void {
    try {
      const row = this.db.prepare("SELECT data, expires_at FROM sessions WHERE sid = ?").get(sid) as
        | { data: string; expires_at: number }
        | undefined;
      if (!row || row.expires_at < Date.now()) return cb(null, null);
      cb(null, JSON.parse(row.data) as Session);
    } catch (e) {
      cb(e);
    }
  }

  destroy(sid: string, cb: Cb): void {
    try {
      this.db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
      cb();
    } catch (e) {
      cb(e);
    }
  }

  destroyForUser(userId: number): void {
    this.db.prepare("DELETE FROM sessions WHERE json_extract(data, '$.userId') = ?").run(userId);
  }

  private prune(): void {
    this.db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());
  }
}
