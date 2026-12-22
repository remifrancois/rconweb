import {
  applyVeto,
  champion,
  generateTournament,
  isFinished,
  reportSeries,
  seriesWinner,
  setMatchStatus,
  startVeto,
  TournamentError,
  vetoMaps,
  GAMES,
  type LaunchPlan,
  type MapResult,
  type MatchSettings,
  type MatchState,
  type ServerConfig,
  type ServerStatus,
  type Tournament,
  type TournamentMatch,
  type TournamentRecord,
  type WsEvent,
} from "@rcon/shared";
import { sanitizeText } from "./templates.js";
import { resolvePreset, type MatchManager } from "./match.js";
import type { PresetRepo, LogSettingsRepo } from "./repos2.js";
import type { TournamentRepo } from "./repos3.js";

export class TournamentFlowError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
  }
}

export interface TournamentDeps {
  repo: TournamentRepo;
  matches: MatchManager;
  presets: PresetRepo;
  logSettings: LogSettingsRepo;
  getServer: (id: number) => ServerConfig | null;
  getStatus: (id: number) => ServerStatus | undefined;
  /** RCON commands that point a server's logs at the panel, or null when the receiver is off. */
  logCommands: (server: ServerConfig) => string[] | null;
  enableLogs: (server: ServerConfig) => Promise<boolean>;
  exec: (server: ServerConfig, commands: string[]) => Promise<{ ok: boolean }[]>;
  emit: (e: WsEvent) => void;
  notify: (event: "series-end" | "tournament-end", text: string) => void;
  /** Delay before launching the next map of a series (ms). */
  nextMapDelayMs?: number;
  log?: (msg: string) => void;
}

export const demoName = (t: TournamentRecord, m: TournamentMatch, mapIndex: number, map: string) =>
  `t${t.id}_${m.id}_m${mapIndex + 1}_${map}`.replace(/[^A-Za-z0-9_\-]/g, "_").slice(0, 80);

/**
 * Glue between the bracket engine and the servers: map vetoes, the RCON workflow that starts each
 * game of a series ("launch"), results coming back from the match manager, and bracket progression.
 */
export class TournamentService {
  constructor(private readonly d: TournamentDeps) {
    d.matches.onEnd((m) => void this.onMatchEnd(m).catch((e: Error) => d.log?.(`tournament: ${e.message}`)));
  }

  private load(id: number): TournamentRecord {
    const t = this.d.repo.get(id);
    if (!t) throw new TournamentFlowError("Tournament not found", 404);
    return t;
  }

  private running(id: number): TournamentRecord & { data: Tournament } {
    const t = this.load(id);
    if (t.status === "draft" || !t.data) throw new TournamentFlowError("Start the tournament first");
    return t as TournamentRecord & { data: Tournament };
  }

  private findMatch(t: Tournament, matchId: string): TournamentMatch {
    const m = t.matches.find((x) => x.id === matchId);
    if (!m) throw new TournamentFlowError("Match not found", 404);
    return m;
  }

  private save(t: TournamentRecord, data: Tournament): void {
    const finished = isFinished(data);
    this.d.repo.saveData(t.id, finished ? "finished" : "running", data);
    this.d.emit({ type: "tournament", id: t.id });
    if (finished && t.status !== "finished") {
      const winner = champion(data);
      const name = data.teams.find((x) => x.id === winner)?.name ?? "?";
      this.d.notify("tournament-end", `🏆 ${t.name}: ${name} wins the tournament`);
    }
  }

  private wrap<T>(fn: () => T): T {
    try {
      return fn();
    } catch (e) {
      if (e instanceof TournamentError) throw new TournamentFlowError(e.message);
      throw e;
    }
  }

  // ---------------------------------------------------------------- lifecycle

  start(id: number): TournamentRecord {
    const t = this.load(id);
    if (t.status !== "draft") throw new TournamentFlowError("Tournament already started");
    if (GAMES[t.game].caps.maps && t.options.mapPool.length < t.options.bestOf) throw new TournamentFlowError("The map pool needs at least as many maps as the series length");
    const data = this.wrap(() => generateTournament({ format: t.format, teams: t.teams, options: t.options }));
    this.d.repo.saveData(t.id, "running", data);
    this.d.emit({ type: "tournament", id: t.id });
    return this.load(id);
  }

  /** Back to draft (drops the bracket). Refused while a game is being played. */
  reset(id: number): TournamentRecord {
    const t = this.load(id);
    if (t.data?.matches.some((m) => m.status === "live")) throw new TournamentFlowError("A game is live. End it first");
    this.d.repo.saveData(t.id, "draft", null);
    this.d.emit({ type: "tournament", id: t.id });
    return this.load(id);
  }

  // ---------------------------------------------------------------- veto

  vetoStart(id: number, matchId: string): TournamentRecord {
    const t = this.running(id);
    if (!GAMES[t.game].caps.maps) throw new TournamentFlowError(`${GAMES[t.game].name} has no maps: there is nothing to veto`);
    const m = this.findMatch(t.data, matchId);
    if (m.status !== "ready") throw new TournamentFlowError("Both teams must be known and the match not started");
    m.veto = this.wrap(() => startVeto(m.bestOf, t.options.mapPool));
    this.save(t, t.data);
    return this.load(id);
  }

  vetoStep(id: number, matchId: string, team: 0 | 1, map: string): TournamentRecord {
    const t = this.running(id);
    const m = this.findMatch(t.data, matchId);
    if (!m.veto) throw new TournamentFlowError("Start the veto first");
    m.veto = this.wrap(() => applyVeto(m.veto!, team, map));
    this.save(t, t.data);
    return this.load(id);
  }

  // ---------------------------------------------------------------- launch workflow

  private mapsFor(m: TournamentMatch, explicitMap?: string): string[] {
    if (m.veto) return this.wrap(() => vetoMaps(m.veto!));
    if (explicitMap) return [explicitMap];
    throw new TournamentFlowError("Run the map veto first, or pick a map (BO1)");
  }

  private pickServer(t: TournamentRecord & { data: Tournament }, current: TournamentMatch, serverId?: number): ServerConfig {
    const busy = new Set(t.data.matches.filter((m) => m.status === "live" && m.id !== current.id && m.serverId).map((m) => m.serverId!));
    const free = (s: ServerConfig) => {
      const live = this.d.matches.get(s.id);
      return !busy.has(s.id) && (!live || live.phase === "ended");
    };
    if (serverId) {
      const s = this.d.getServer(serverId);
      if (!s) throw new TournamentFlowError("Server not found", 404);
      if (!free(s)) throw new TournamentFlowError(`${s.name} is busy with another game`, 409);
      return s;
    }
    if (current.serverId) {
      const s = this.d.getServer(current.serverId);
      if (s && free(s)) return s;
    }
    const candidates = t.settings.serverIds.map((id) => this.d.getServer(id)).filter((s): s is ServerConfig => !!s && s.game === t.game && s.hasPassword);
    const s = candidates.find((c) => free(c) && this.d.getStatus(c.id)?.online) ?? candidates.find(free);
    if (!s) throw new TournamentFlowError("No free server in this tournament's pool", 409);
    return s;
  }

  /**
   * Builds (without running) the RCON workflow for the next game of a series.
   * Returns the settings handed to the match manager and a human preview with the exact commands.
   */
  plan(id: number, matchId: string, opts: { serverId?: number; map?: string } = {}): { plan: LaunchPlan; settings: MatchSettings; server: ServerConfig } {
    const t = this.running(id);
    if (!GAMES[t.game].caps.tournamentLaunch) {
      throw new TournamentFlowError(`${GAMES[t.game].name} games are played outside the panel: enter the result by hand`);
    }
    const m = this.findMatch(t.data, matchId);
    if (m.status !== "ready" && m.status !== "live") throw new TournamentFlowError(m.status === "done" ? "This series is over" : "Both teams aren't known yet");
    const [a, b] = m.slots;
    const team = (slot: 0 | 1) => t.data.teams.find((x) => x.id === m.slots[slot].teamId)!;
    if (!a.teamId || !b.teamId) throw new TournamentFlowError("Both teams aren't known yet");

    const maps = this.mapsFor(m, opts.map);
    const mapIndex = m.maps.length;
    const map = maps[mapIndex];
    if (!map) throw new TournamentFlowError("All maps of the series are played; record the result");
    if (!/^[A-Za-z0-9_\-.]{1,64}$/.test(map)) throw new TournamentFlowError("Invalid map name");
    const server = this.pickServer(t, m, opts.serverId);
    if (server.game !== t.game) throw new TournamentFlowError("That server runs another game");

    const team1Slot: 0 | 1 = mapIndex % 2 === 0 ? 0 : 1;
    const team1 = team(team1Slot);
    const team2 = team(team1Slot === 0 ? 1 : 0);
    const isDecider = maps.length > 1 && mapIndex === maps.length - 1;
    const knife = t.settings.knife && server.game === "cs2" && (m.bestOf === 1 || isDecider);
    const presetLines = (() => {
      try {
        return resolvePreset(this.d.presets, t.settings.presetId, server);
      } catch (e) {
        throw new TournamentFlowError((e as Error).message);
      }
    })();

    const warnings: string[] = [];
    const status = this.d.getStatus(server.id);
    if (!status?.online) warnings.push(`${server.name} doesn't answer A2S queries right now`);
    const logsOn = this.d.logSettings.get(server.id)?.enabled ?? false;
    const logCmds = logsOn ? null : this.d.logCommands(server);
    if (!logsOn && !logCmds) warnings.push("The log receiver is off: !ready and automatic scores won't work; record the result by hand");
    if (t.settings.knife && server.game !== "cs2") warnings.push("Knife rounds need a plugin on this game; sides follow the map order instead");

    const label = sanitizeText(`${t.name} | ${m.label} | Map ${mapIndex + 1}`, 60);
    const record = t.settings.record && server.game !== "cs16";
    const demo = demoName(t, m, mapIndex, map);
    const preCommands = record ? ["tv_enable 1", "tv_delay 90"] : [];
    const postCommands = [`hostname "${label}"`, ...(record ? [`tv_record ${demo}`] : [])];
    const readyNeeded = Math.max(1, t.settings.playersPerTeam * 2);

    const settings: MatchSettings = {
      presetId: t.settings.presetId,
      map,
      team1: team1.name,
      team2: team2.name,
      readyNeeded,
      knife,
      password: t.settings.password || undefined,
      preCommands,
      postCommands,
      tournament: { id: t.id, matchId: m.id, mapIndex, team1Slot },
    };

    const steps: LaunchPlan["steps"] = [];
    if (logCmds) steps.push({ label: "Turn on live logs", commands: logCmds });
    if (preCommands.length) steps.push({ label: "Prepare GOTV (needs the map load)", commands: preCommands });
    steps.push({ label: `Change map to ${map}`, commands: [`changelevel ${map}`, "(wait until the server reports the new map)"] });
    steps.push({ label: `Apply config "${t.settings.presetId}" (${presetLines.length} commands)`, commands: presetLines });
    const teamCmds: string[] = [];
    if (server.game === "cs2") teamCmds.push(`mp_teamname_1 "${team1.name}"`, `mp_teamname_2 "${team2.name}"`, "mp_warmup_pausetimer 1", "mp_warmup_start");
    if (settings.password) teamCmds.push(`sv_password "${sanitizeText(settings.password, 64)}"`);
    if (teamCmds.length) steps.push({ label: "Teams and warmup", commands: teamCmds });
    steps.push({ label: "Server name and demo", commands: postCommands });
    steps.push({
      label: `Wait for ${readyNeeded} × !ready`,
      commands: [`say "[MATCH] ${team1.name} vs ${team2.name}. Type !ready when you are ready (0/${readyNeeded})"`],
    });
    steps.push({
      label: knife ? "Knife round, then !stay / !switch, then live" : server.game === "cs2" ? "Go live" : "LO3, then live",
      commands: knife
        ? ["(knife config)", "mp_warmup_end", "mp_restartgame 1"]
        : server.game === "cs2"
          ? ["mp_warmup_pausetimer 0", "mp_warmup_end", "mp_restartgame 1"]
          : Array(3).fill(server.game === "cs16" ? "sv_restart 1" : "mp_restartgame 1"),
    });

    return { plan: { serverId: server.id, map, mapIndex, steps, warnings }, settings, server };
  }

  /** Runs the workflow from `plan` on the server and marks the series live. */
  async launch(id: number, matchId: string, opts: { serverId?: number; map?: string } = {}): Promise<{ plan: LaunchPlan; match: MatchState }> {
    const { plan, settings, server } = this.plan(id, matchId, opts);
    const t = this.running(id);
    const m = this.findMatch(t.data, matchId);
    if (!m.veto && opts.map) {
      // BO1 without veto: remember the chosen map so the next launch (after a reset) is the same.
      m.veto = { pool: [opts.map], steps: [{ action: "decider", team: null }], done: [{ action: "decider", team: null, map: opts.map }] };
    }
    if (!(this.d.logSettings.get(server.id)?.enabled ?? false) && this.d.logCommands(server)) await this.d.enableLogs(server);
    let match: MatchState;
    try {
      match = await this.d.matches.start(server, settings);
    } catch (e) {
      throw new TournamentFlowError((e as Error).message, (e as { statusCode?: number }).statusCode ?? 400);
    }
    m.serverId = server.id;
    const data = m.status === "ready" ? this.wrap(() => setMatchStatus(t.data, matchId, "live")) : t.data;
    const updated = data.matches.find((x) => x.id === matchId)!;
    updated.serverId = server.id;
    updated.veto = m.veto ?? null;
    this.save(t, data);
    return { plan, match };
  }

  // ---------------------------------------------------------------- results

  /** Adds one map result; reports the series when it is decided. */
  recordMap(id: number, matchId: string, result: Omit<MapResult, "winnerId"> & { winnerId?: string | null }): TournamentRecord {
    const t = this.running(id);
    const m = this.findMatch(t.data, matchId);
    if (m.status === "done") throw new TournamentFlowError("This series is already decided");
    const [a, b] = [m.slots[0].teamId!, m.slots[1].teamId!];
    const winnerId = result.winnerId !== undefined ? result.winnerId : result.score1 > result.score2 ? a : result.score2 > result.score1 ? b : null;
    const maps = [...m.maps, { map: result.map, score1: result.score1, score2: result.score2, winnerId, matchStateId: result.matchStateId }];
    const decided = seriesWinner(m.bestOf, maps, a, b) !== null || (m.bestOf === 1 && winnerId === null && (t.format === "round-robin" || t.format === "swiss"));
    let data: Tournament;
    if (decided) {
      if (m.status === "ready") t.data = this.wrap(() => setMatchStatus(t.data, matchId, "live"));
      data = this.wrap(() => reportSeries(t.data, matchId, maps));
      const w = data.matches.find((x) => x.id === matchId)!.winnerId;
      const wName = data.teams.find((x) => x.id === w)?.name ?? "Draw";
      const n = (tid: string) => data.teams.find((x) => x.id === tid)?.name ?? "?";
      this.d.notify("series-end", `${t.name} · ${m.label}: ${n(a)} ${maps.filter((x) => x.winnerId === a).length} - ${maps.filter((x) => x.winnerId === b).length} ${n(b)} (${wName === "Draw" ? "draw" : `${wName} wins`})`);
    } else {
      m.maps = maps;
      data = t.data;
    }
    this.save(t, data);
    return this.load(id);
  }

  /** Replaces a whole series result (corrections, forfeits). */
  reportManual(id: number, matchId: string, maps: MapResult[]): TournamentRecord {
    const t = this.running(id);
    const m = this.findMatch(t.data, matchId);
    if (m.status === "ready") t.data = this.wrap(() => setMatchStatus(t.data, matchId, "live"));
    const data = this.wrap(() => reportSeries(t.data, matchId, maps));
    this.save(t, data);
    return this.load(id);
  }

  private async onMatchEnd(state: MatchState): Promise<void> {
    const link = state.settings.tournament;
    if (!link) return;
    const server = this.d.getServer(state.serverId);
    const t = this.d.repo.get(link.id);
    if (server && t?.settings.record && server.game !== "cs16") await this.d.exec(server, ["tv_stoprecord"]);
    if (!t?.data || state.endedBy !== "game") return; // admin-ended games are recorded by hand
    const m = t.data.matches.find((x) => x.id === link.matchId);
    if (!m || m.status === "done" || m.maps.length !== link.mapIndex) return;
    const [s0, s1] = link.team1Slot === 0 ? [state.score1, state.score2] : [state.score2, state.score1];
    const updated = this.recordMap(t.id, m.id, { map: state.settings.map ?? "?", score1: s0, score2: s1, matchStateId: state.id });
    const after = updated.data?.matches.find((x) => x.id === m.id);
    if (after && after.status !== "done" && updated.settings.autoAdvance && server) {
      await this.d.exec(server, [`say "[MATCH] Next map in ${Math.round((this.d.nextMapDelayMs ?? 20_000) / 1000)} seconds"`]);
      setTimeout(() => {
        this.launch(t.id, m.id, { serverId: server.id }).catch((e: Error) => this.d.log?.(`auto-advance ${t.id}/${m.id}: ${e.message}`));
      }, this.d.nextMapDelayMs ?? 20_000).unref?.();
    }
  }
}
