import type { WsEvent } from "@rcon/shared";
import type { ServerHub } from "./hub.js";
import type { ServerRepo } from "./repos.js";
import type { Notifier } from "./notify.js";

/** Webhook triggers: match live/end and server up/down (after two failed polls, to avoid flapping). */
export function wireNotificationTriggers(hub: ServerHub, servers: ServerRepo, notifier: Notifier): void {
  const wentLive = new Set<number>();
  const downCount = new Map<number, number>();
  const announcedDown = new Set<number>();
  hub.events.on("event", (e: WsEvent) => {
    if (e.type === "match" && e.match) {
      const m = e.match;
      const name = servers.get(m.serverId)?.name ?? `#${m.serverId}`;
      if (m.phase === "live" && !wentLive.has(m.id)) {
        wentLive.add(m.id);
        notifier.send("match-start", `▶️ ${m.settings.team1} vs ${m.settings.team2} is live on ${name}${m.settings.map ? ` (${m.settings.map})` : ""}`);
      }
      if (m.phase === "ended" && wentLive.delete(m.id)) {
        notifier.send("match-end", `🏁 ${m.settings.team1} ${m.score1} - ${m.score2} ${m.settings.team2} on ${name}${m.endedBy === "admin" ? " (ended by admin)" : ""}`);
      }
    }
    if (e.type === "status") {
      const id = e.status.serverId;
      const name = servers.get(id)?.name ?? `#${id}`;
      if (e.status.online) {
        downCount.delete(id);
        if (announcedDown.delete(id)) notifier.send("server-up", `✅ ${name} is back online`);
      } else {
        const n = (downCount.get(id) ?? 0) + 1;
        downCount.set(id, n);
        if (n === 2) {
          announcedDown.add(id);
          notifier.send("server-down", `🔴 ${name} is not answering (${e.status.error ?? "offline"})`);
        }
      }
    }
  });
}
