import { GAMES, queryPort, type A2SInfo, type A2SPlayer, type GameId } from "@rcon/shared";
import { queryInfo, queryPlayers } from "./a2s.js";
import { queryGameSpy } from "./gamespy.js";
import { queryMinecraft } from "./minecraft.js";
import { queryQ3 } from "./q3.js";

export interface QueryTarget {
  game: GameId;
  host: string;
  /** The game port (the module adds its own query port offset). */
  port: number;
}

export interface QueryOutcome {
  info: A2SInfo;
  ping: number;
  /** Players from the same exchange, when the protocol sends them along (everything except A2S). */
  players?: A2SPlayer[];
}

/** Public status of a server, whatever its game's query protocol is. Never uses the RCON password. */
export async function queryServer(t: QueryTarget): Promise<QueryOutcome> {
  const m = GAMES[t.game];
  switch (m.query) {
    case "a2s":
      return queryInfo({ host: t.host, port: queryPort(t.game, t.port), goldsrc: false });
    case "a2s-goldsrc":
      return queryInfo({ host: t.host, port: t.port, goldsrc: true });
    case "q3-getstatus":
      return queryQ3({ host: t.host, port: t.port, game: m.name });
    case "minecraft-slp":
      return queryMinecraft({ host: t.host, port: t.port });
    case "gamespy1":
      return queryGameSpy({ host: t.host, port: queryPort(t.game, t.port), gameName: m.name });
    case "quakeworld":
    case "idtech4":
    case "driver":
    case "none":
      throw new Error(`${m.name} has no status query`);
  }
}

/** Player list from the public query. A2S needs its own request; the other protocols answer with the status. */
export async function queryPlayerList(t: QueryTarget): Promise<A2SPlayer[]> {
  const m = GAMES[t.game];
  if (m.query === "a2s" || m.query === "a2s-goldsrc") return queryPlayers({ host: t.host, port: queryPort(t.game, t.port), goldsrc: m.query === "a2s-goldsrc" });
  return (await queryServer(t)).players ?? [];
}
