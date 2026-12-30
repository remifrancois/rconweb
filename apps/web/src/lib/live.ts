import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { LogLine, WsEvent } from "@rcon/shared";
import type { ServerView } from "./api";

export interface ConsoleLine {
  id: number;
  serverId: number;
  ts: string;
  username: string;
  command: string;
  output: string;
  ok: boolean;
}

/** WebSocket close code the panel uses when the session behind the live feed is over. */
const SESSION_ENDED = 4401;
const MAX_LINES = 500;
let seq = 0;
const lines = new Map<number, ConsoleLine[]>();
const listeners = new Set<() => void>();
let connected = false;

const notify = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function pushLine(line: Omit<ConsoleLine, "id">) {
  const list = lines.get(line.serverId) ?? [];
  const next = [...list, { ...line, id: ++seq }].slice(-MAX_LINES);
  lines.set(line.serverId, next);
  notify();
}

const EMPTY: ConsoleLine[] = [];

// Recent game log lines per server (raw view + chat feed).
const MAX_LOG = 400;
const logs = new Map<number, LogLine[]>();
const EMPTY_LOG: LogLine[] = [];

export function useLogLines(serverId: number): LogLine[] {
  return useSyncExternalStore(subscribe, () => logs.get(serverId) ?? EMPTY_LOG);
}

export function useConsoleLines(serverId: number): ConsoleLine[] {
  return useSyncExternalStore(subscribe, () => lines.get(serverId) ?? EMPTY);
}

export function clearConsole(serverId: number) {
  lines.set(serverId, []);
  notify();
}

/** Adds a line locally (used when the WebSocket is down and the push event won't arrive). */
export function addLocalLine(line: Omit<ConsoleLine, "id">) {
  pushLine(line);
}

export function isLiveConnected(): boolean {
  return connected;
}

export function useLiveConnected(): boolean {
  return useSyncExternalStore(subscribe, () => connected);
}

/** Opens the push WebSocket once the user is signed in and keeps the query cache fresh. */
export function useLiveEvents(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let delay = 1000;

    const open = () => {
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${location.host}/api/ws`);
      ws.onopen = () => {
        connected = true;
        delay = 1000;
        notify();
      };
      ws.onmessage = (msg) => {
        let ev: WsEvent;
        try {
          ev = JSON.parse(String(msg.data)) as WsEvent;
        } catch {
          return;
        }
        if (ev.type === "status") {
          const status = ev.status;
          qc.setQueryData<ServerView[]>(["servers"], (old) =>
            old?.map((s) => (s.id === status.serverId ? { ...s, status } : s)),
          );
          qc.setQueryData<ServerView>(["server", status.serverId], (old) => (old ? { ...old, status } : old));
        } else if (ev.type === "console") {
          pushLine(ev);
        } else if (ev.type === "log") {
          const list = logs.get(ev.line.serverId) ?? [];
          logs.set(ev.line.serverId, [...list, ev.line].slice(-MAX_LOG));
          notify();
        } else if (ev.type === "live") {
          qc.setQueryData(["live", ev.state.serverId], ev.state);
        } else if (ev.type === "match") {
          qc.setQueryData(["match", ev.serverId], ev.match);
        } else if (ev.type === "tournament") {
          void qc.invalidateQueries({ queryKey: ["tournament", ev.id] });
          void qc.invalidateQueries({ queryKey: ["tournaments"] });
          void qc.invalidateQueries({ queryKey: ["lan-wall"] });
        } else if (ev.type === "lan") {
          // Every LAN query of the event ("lan", "lan-players", "lan-wall", "lan-schedule", "lan-calls"…).
          void qc.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === "string" && q.queryKey[0].startsWith("lan") && q.queryKey[1] === ev.id });
        } else if (ev.type === "roles-changed") {
          void qc.invalidateQueries({ queryKey: ["auth"] });
          void qc.invalidateQueries({ queryKey: ["roles"] });
        } else if (ev.type === "appearance-changed") {
          void qc.invalidateQueries({ queryKey: ["appearance"] });
        } else if (ev.type === "servers-changed") {
          void qc.invalidateQueries({ queryKey: ["servers"] });
        }
      };
      ws.onclose = (ev) => {
        connected = false;
        notify();
        if (stopped) return;
        // The session ended (signed out, role changed, account removed): find out who we are now.
        if (ev.code === SESSION_ENDED) void qc.invalidateQueries({ queryKey: ["auth"] });
        retry = setTimeout(open, delay);
        delay = Math.min(delay * 2, 15000);
      };
    };
    open();
    return () => {
      stopped = true;
      if (retry) clearTimeout(retry);
      ws?.close();
    };
  }, [enabled, qc]);
}
