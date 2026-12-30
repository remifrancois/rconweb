import type { WsEvent } from "@rcon/shared";
import type { SqliteSessionStore } from "../lib/session-store.js";
import { forRole } from "../lib/redact.js";
import type { UserRepo } from "./repos.js";

export interface FeedSocket {
  readyState: number;
  OPEN: number;
  bufferedAmount: number;
  send(data: string): void;
  ping(): void;
  close(code: number, reason: string): void;
  terminate(): void;
}

export interface Feed {
  socket: FeedSocket;
  userId: number;
  sessionId: string;
}

/** WebSocket close codes: the session is over / reconnect with the new session cookie. */
export const SESSION_ENDED = 4401;
export const RECONNECT = 1012;

/** A client that stopped reading is cut off instead of filling the panel's memory. */
const MAX_BUFFERED = 8 * 1024 * 1024;

/**
 * Open live feeds. A WebSocket is authenticated once, when it opens, so it has to be closed when the
 * session behind it ends, and each event is filtered with the user's current role.
 */
export class LiveFeeds {
  private readonly feeds = new Set<Feed>();

  constructor(
    private readonly users: UserRepo,
    private readonly store: SqliteSessionStore,
  ) {}

  add(feed: Feed): void {
    this.feeds.add(feed);
  }

  remove(feed: Feed): void {
    this.feeds.delete(feed);
  }

  send(feed: Feed, event: WsEvent): void {
    const { socket } = feed;
    const user = this.users.get(feed.userId);
    const visible = user && forRole(event, user.role);
    if (!visible || socket.readyState !== socket.OPEN) return;
    if (socket.bufferedAmount > MAX_BUFFERED) {
      this.feeds.delete(feed);
      socket.terminate();
      return;
    }
    socket.send(JSON.stringify(visible));
  }

  broadcast(event: WsEvent): void {
    for (const f of this.feeds) this.send(f, event);
  }

  /** Keep-alive that also catches sessions that expired while the page stayed open. */
  check(feed: Feed): void {
    if (this.store.isLive(feed.sessionId)) feed.socket.ping();
    else this.drop((f) => f === feed);
  }

  dropUser(userId: number): void {
    this.drop((f) => f.userId === userId);
  }

  dropSession(sessionId: string, code = SESSION_ENDED): void {
    this.drop((f) => f.sessionId === sessionId, code);
  }

  private drop(match: (f: Feed) => boolean, code = SESSION_ENDED): void {
    for (const f of this.feeds) {
      if (!match(f)) continue;
      this.feeds.delete(f);
      f.socket.close(code, code === RECONNECT ? "Session changed" : "Session ended");
    }
  }
}
