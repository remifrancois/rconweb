/**
 * Callbacks of a TrackMania server, as chat and log lines. The server does not send its log file over
 * XML-RPC: these lines are built from what happens on the server.
 *
 * Forever names them TrackMania.X, ManiaPlanet and Trackmania (2020) ManiaPlanet.X, with "Challenge" for "Map".
 */
import type { StreamEvent } from "../types.js";
import { cleanText } from "./gbx-console.js";
import { isStruct, type XmlValue } from "./gbx-xml.js";

const MAX_NAMES = 2000;

/** The server's own login for a player, in the form the panel accepts as an id (LAN logins contain "/" and ":"). */
export function panelId(login: string): string | null {
  const id = login.replace(/[^A-Za-z0-9_.\-]/g, "-");
  return id && id.length <= 64 ? id : null;
}

export function raceTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
}

export class CallbackReader {
  /** Callbacks only carry the login; the nickname comes from the player list and PlayerInfoChanged. */
  private names = new Map<string, string>();

  learn(player: XmlValue | undefined): void {
    if (!isStruct(player) || typeof player.Login !== "string") return;
    const name = cleanText(player.NickName, 64);
    if (!name) return;
    if (this.names.size >= MAX_NAMES) this.names.clear();
    this.names.set(player.Login, name);
  }

  private who(login: XmlValue | undefined): string {
    const id = String(login ?? "");
    return this.names.get(id) ?? cleanText(id, 64);
  }

  /** "Nick (login)", so that a log line identifies the player whatever the nickname says. */
  private full(login: XmlValue | undefined): string {
    const id = cleanText(login, 64);
    const name = this.who(login);
    return name === id ? id : `${name} (${id})`;
  }

  read(method: string, p: XmlValue[]): StreamEvent | null {
    const log = (text: string): StreamEvent => ({ kind: "log", text });
    const [, event = ""] = method.split(".");
    switch (event) {
      case "PlayerChat": {
        const message = cleanText(p[2], 500);
        if (!message) return null;
        // Id 0 is the server itself.
        if (p[0] === 0) return log(`Server: ${message}`);
        return { kind: "chat", name: this.who(p[1]), message, steamId: panelId(String(p[1] ?? "")) };
      }
      case "PlayerInfoChanged":
        this.learn(p[0]);
        return null;
      case "PlayerConnect":
        return log(`${this.full(p[0])} joined${p[1] === true ? " as a spectator" : ""}`);
      case "PlayerDisconnect": {
        const line = `${this.full(p[0])} left${cleanText(p[1]) ? `: ${cleanText(p[1])}` : ""}`;
        this.names.delete(String(p[0] ?? ""));
        return log(line);
      }
      case "PlayerFinish":
        // Time 0: the player restarted or gave up.
        return typeof p[2] === "number" && p[2] > 0 ? log(`${this.full(p[1])} finished: ${raceTime(p[2])}`) : null;
      case "PlayerIncoherence":
        return log(`${this.full(p[1])}: race time refused (incoherent data)`);
      case "BeginMap":
      case "BeginChallenge":
        return log(`Map started: ${isStruct(p[0]) ? cleanText(p[0].Name) : ""}`);
      case "MapListModified":
      case "ChallengeListModified":
        return p[2] === true ? log("The map list was changed") : null;
      case "StatusChanged":
        return log(`Server status: ${cleanText(p[1])}`);
      case "ServerStart":
        return log("Server started");
      case "ServerStop":
        return log("Server stopped");
      case "VoteUpdated":
        return log(`${cleanText(p[0])}: ${cleanText(p[2])} ${cleanText(p[3])}${p[1] ? ` (${this.who(p[1])})` : ""}`);
      case "Echo":
        return log(`Echo: ${cleanText(p[0])} ${cleanText(p[1])}`.trim());
      default:
        return null;
    }
  }
}
