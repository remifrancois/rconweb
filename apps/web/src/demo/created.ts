/** Static demo: what the mock API answers for servers, LAN events and tournaments the visitor creates (not in the snapshot). */
import { GAMES, generateTournament, reportSeries, type GameId, type MapResult } from "@rcon/shared";

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Snapshot = Record<string, Json>;

/** A new server borrows the fake status, players and maps of a snapshot server of the same game (or of a similar one). */
export function newServer(snap: Snapshot, item: Json): Json {
  const game = item.game as GameId;
  const servers = snap["/api/servers"] as Json[];
  const twin = servers.find((s) => s.game === game) ?? servers.find((s) => s.game === "css")!;
  // The typed password is dropped at once: only the fact that there is one is kept.
  const { rconPassword, ...rest } = item;
  const info = twin.game === game ? twin.status.info : { ...twin.status.info, game: GAMES[game].name, map: GAMES[game].maps[0] ?? "" };
  return {
    rconPort: null,
    group: "",
    notes: "",
    ...rest,
    hasPassword: !!rconPassword,
    playerActions: twin.playerActions,
    twinId: twin.id,
    status: { ...twin.status, serverId: item.id, online: true, info: { ...info, name: item.name }, updatedAt: item.createdAt },
  };
}

export function newTournament(item: Json): Json {
  return { ...item, status: "draft", data: null, updatedAt: item.createdAt };
}

/** Bracket operations that need no game server. Returns undefined for the ones the demo cannot do. */
export function tournamentWrite(t: Json, action: string, body: Json): Json | undefined {
  if (action === "start") return { ...t, status: "running", data: generateTournament(t) };
  if (action === "reset") return { ...t, status: "draft", data: null };
  const result = /^matches\/([^/]+)\/result$/.exec(action);
  if (result && t.data) return { ...t, data: reportSeries(t.data, decodeURIComponent(result[1]!), body.maps as MapResult[]) };
  return undefined;
}

/** Empty detail pages of a new LAN event. */
export function newLanRead(snap: Snapshot, event: Json, part: string, servers: Json[], tournaments: Json[]): Json | undefined {
  switch (part) {
    case "players":
    case "schedule":
    case "calls":
    case "registrations":
    case "announcements":
      return [];
    case "settings":
      return { ...snap["/api/lan/1/settings"], eventId: event.id, slug: `demo-${event.id}`, rules: "", baselineAt: null };
    case "results":
      return { ...snap["/api/lan/1/results"], tournaments: [], demos: [] };
    case "screen":
      return { now: new Date().toISOString(), closed: false, schedule: [], calls: [], announcements: [], seating: { rows: 4, cols: 6, seats: [] } };
    case "wall":
      return {
        event,
        checkedIn: 0,
        players: 0,
        servers: servers.filter((s) => event.serverIds.includes(s.id)).map((s) => ({ id: s.id, name: s.name, game: s.game, status: s.status, match: null, scoreCT: 0, scoreT: 0 })),
        tournaments: tournaments.filter((t) => t.lanEventId === event.id),
      };
    default:
      return undefined;
  }
}
