import type { LiveState, LogEvent, LogLine, LogPlayer, Team, WsEvent } from "@rcon/shared";
import { parseLogBody } from "../games/logs.js";
import type { StreamEvent } from "../protocols/types.js";
import type { ChatRepo } from "./repos2.js";

const MAX_KILLS = 30;
/** Real log lines are a few hundred characters. Longer ones only cost parsing time. */
const MAX_LINE = 2000;

/** Key that identifies a player across log lines: SteamID when real, else the name. */
export function playerKey(p: { steamId: string | null; name: string }): string {
  const id = p.steamId ?? "";
  if (!id || id === "BOT" || id.startsWith("STEAM_ID_") || id === "Console") return `name:${p.name}`;
  return id;
}

const isPlaying = (t: Team | null): t is "CT" | "TERRORIST" => t === "CT" || t === "TERRORIST";

/**
 * Keeps an in-memory picture of each server built from its log stream: map, score, kill feed,
 * player teams and K/D. Chat is also written to the database.
 */
export class LiveTracker {
  private states = new Map<number, LiveState>();
  private emitTimers = new Map<number, NodeJS.Timeout>();
  private listeners: ((serverId: number, event: LogEvent, line: LogLine) => void)[] = [];
  /** Lines received per server, for /metrics. */
  readonly lineCount = new Map<number, number>();

  constructor(
    private readonly chat: ChatRepo,
    private readonly emit: (e: WsEvent) => void,
  ) {}

  onEvent(fn: (serverId: number, event: LogEvent, line: LogLine) => void): void {
    this.listeners.push(fn);
  }

  get(serverId: number, logsEnabled = false): LiveState {
    let s = this.states.get(serverId);
    if (!s) {
      // No prototype: player ids come from the network and are used as keys.
      s = { serverId, logsEnabled, lastLogAt: null, map: null, scoreCT: 0, scoreT: 0, round: 0, kills: [], players: Object.create(null) as LiveState["players"] };
      this.states.set(serverId, s);
    }
    return s;
  }

  setLogsEnabled(serverId: number, enabled: boolean): void {
    this.get(serverId).logsEnabled = enabled;
    this.push(serverId);
  }

  forget(serverId: number): void {
    this.states.delete(serverId);
  }

  /** Feeds one log body (prefix already stripped). */
  ingest(serverId: number, raw: string, ts = new Date().toISOString()): void {
    const body = raw.slice(0, MAX_LINE);
    const event = parseLogBody(body);
    const line: LogLine = { serverId, ts, raw: body.slice(0, 1000), event };
    const s = this.get(serverId, true);
    this.lineCount.set(serverId, (this.lineCount.get(serverId) ?? 0) + 1);
    s.logsEnabled = true;
    s.lastLogAt = ts;
    this.emit({ type: "log", line });
    if (!event) return;
    this.apply(s, event, ts);
    for (const l of this.listeners) l(serverId, event, line);
    this.push(serverId);
  }

  /** Feeds a line that came over the admin connection of a game without Half-Life style logs. */
  ingestStream(serverId: number, e: StreamEvent, ts = new Date().toISOString()): void {
    const s = this.get(serverId, true);
    s.logsEnabled = true;
    s.lastLogAt = ts;
    this.lineCount.set(serverId, (this.lineCount.get(serverId) ?? 0) + 1);
    if (e.kind === "log") {
      this.emit({ type: "log", line: { serverId, ts, raw: e.text.slice(0, 1000), event: null } });
      return;
    }
    const name = e.name.slice(0, 64);
    const event: LogEvent = { kind: "chat", player: { name, userId: 0, steamId: e.steamId ?? "", team: null }, teamOnly: !!e.teamOnly, message: e.message.slice(0, 500) };
    this.emit({ type: "log", line: { serverId, ts, raw: `${name}: ${event.message}`, event } });
    this.chat.add({ serverId, ts, name, steamId: e.steamId ?? null, team: null, teamOnly: event.teamOnly, message: event.message });
    this.push(serverId);
  }

  private see(s: LiveState, p: LogPlayer): void {
    const key = playerKey(p);
    const cur = s.players[key] ?? { name: p.name, steamId: p.steamId || null, team: null, kills: 0, deaths: 0, headshots: 0 };
    cur.name = p.name;
    if (p.team) cur.team = p.team;
    s.players[key] = cur;
  }

  private apply(s: LiveState, e: LogEvent, ts: string): void {
    switch (e.kind) {
      case "chat":
        this.see(s, e.player);
        this.chat.add({
          serverId: s.serverId,
          ts,
          name: e.player.name,
          steamId: e.player.steamId || null,
          team: e.player.team,
          teamOnly: e.teamOnly,
          message: e.message,
        });
        break;
      case "connect":
      case "enter":
        this.see(s, e.player);
        break;
      case "team":
        this.see(s, { ...e.player, team: e.team });
        break;
      case "disconnect":
        delete s.players[playerKey(e.player)];
        break;
      case "kill": {
        this.see(s, e.killer);
        this.see(s, e.victim);
        const k = s.players[playerKey(e.killer)]!;
        const v = s.players[playerKey(e.victim)]!;
        if (e.killer.team !== e.victim.team || !isPlaying(e.killer.team)) {
          k.kills++;
          if (e.headshot) k.headshots++;
        }
        v.deaths++;
        s.kills = [
          ...s.kills,
          { ts, killer: e.killer.name, killerTeam: e.killer.team, victim: e.victim.name, victimTeam: e.victim.team, weapon: e.weapon, headshot: e.headshot },
        ].slice(-MAX_KILLS);
        break;
      }
      case "round-end":
        if (e.ct !== null && e.t !== null) {
          s.scoreCT = e.ct;
          s.scoreT = e.t;
        } else if (e.winner === "CT") s.scoreCT++;
        else if (e.winner === "TERRORIST") s.scoreT++;
        s.round = s.scoreCT + s.scoreT;
        break;
      case "team-score":
        if (e.team === "CT") s.scoreCT = e.score;
        else if (e.team === "TERRORIST") s.scoreT = e.score;
        s.round = s.scoreCT + s.scoreT;
        break;
      case "match-start":
        s.scoreCT = 0;
        s.scoreT = 0;
        s.round = 0;
        for (const p of Object.values(s.players)) {
          p.kills = 0;
          p.deaths = 0;
          p.headshots = 0;
        }
        if (e.map) s.map = e.map;
        break;
      case "map":
        s.map = e.map;
        s.scoreCT = 0;
        s.scoreT = 0;
        s.round = 0;
        s.kills = [];
        break;
      case "game-over":
        if (e.ct !== null) s.scoreCT = e.ct;
        if (e.t !== null) s.scoreT = e.t;
        break;
      case "round-start":
        break;
    }
  }

  /** Current side of each known player. */
  teams(serverId: number): Map<string, Team | null> {
    const s = this.get(serverId);
    return new Map(Object.entries(s.players).map(([k, p]) => [k, p.team]));
  }

  /** Throttled push of the live state to WebSocket clients. */
  private push(serverId: number): void {
    if (this.emitTimers.has(serverId)) return;
    this.emitTimers.set(
      serverId,
      setTimeout(() => {
        this.emitTimers.delete(serverId);
        const s = this.states.get(serverId);
        if (s) this.emit({ type: "live", state: s });
      }, 300),
    );
  }
}
