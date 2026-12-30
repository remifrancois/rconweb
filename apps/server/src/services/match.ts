import {
  BUILTIN_PRESETS,
  CS2_KNIFE_LINES,
  CS2_KNIFE_RESTORE,
  presetCommands,
  type CommandResult,
  type LogEvent,
  type MatchSettings,
  type MatchState,
  type ServerConfig,
  type Team,
  type WsEvent,
} from "@rcon/shared";
import { chatCommand } from "../games/logs.js";
import { sanitizeText } from "./templates.js";
import { playerKey, type LiveTracker } from "./live.js";
import type { MatchRepo, PresetRepo } from "./repos2.js";

type Side = "CT" | "TERRORIST";
const other = (s: Side): Side => (s === "CT" ? "TERRORIST" : "CT");

export interface MatchDeps {
  getServer: (id: number) => ServerConfig | null;
  /** Runs commands in order (already validated). */
  exec: (server: ServerConfig, commands: string[]) => Promise<CommandResult[]>;
  /** Runs a cfg body, batching lines. */
  script: (server: ServerConfig, lines: string[]) => Promise<CommandResult[]>;
  currentMap: (server: ServerConfig) => Promise<string | null>;
  live: LiveTracker;
  repo: MatchRepo;
  presets: PresetRepo;
  emit: (e: WsEvent) => void;
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

export class MatchError extends Error {
  constructor(
    message: string,
    readonly statusCode = 400,
  ) {
    super(message);
  }
}

interface Runtime {
  /** Players (by key) that were on team1 / team2 when the match left warmup. */
  roster1: Set<string>;
  roster2: Set<string>;
  reminder: NodeJS.Timeout | null;
  busy: Promise<unknown>;
}

/** Resolves the cfg lines of a preset id: a built-in id ("5v5") or a saved one ("db:12"). */
export function resolvePreset(presets: PresetRepo, presetId: string, server: ServerConfig): string[] {
  if (presetId.startsWith("db:")) {
    const p = presets.get(Number(presetId.slice(3)));
    if (!p) throw new MatchError("Preset not found", 404);
    if (p.game !== server.game) throw new MatchError(`Preset "${p.name}" is for another game`);
    return presetCommands(p.body);
  }
  const b = BUILTIN_PRESETS.find((x) => x.id === presetId);
  const lines = b?.lines[server.game];
  if (!b) throw new MatchError("Preset not found", 404);
  if (!lines) throw new MatchError(`${b.name} is not available for this game`);
  return presetCommands(lines);
}

const maxRounds = (lines: string[]): number => {
  for (const l of lines) {
    const m = /^mp_maxrounds\s+"?(\d+)/.exec(l);
    if (m) return Number(m[1]);
  }
  return 30;
};

/**
 * Runs matches: warmup with !ready, optional CS2 knife round, live (LO3 on CSS / 1.6),
 * pauses, halftime for engines that need a manual side switch, score and end detection.
 * Player chat commands come from the log stream, so logs must be enabled on the server.
 */
export class MatchManager {
  private matches = new Map<number, MatchState>();
  private endListeners: ((m: MatchState) => void)[] = [];
  private rt = new Map<number, Runtime>();
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(private readonly d: MatchDeps) {
    this.sleep = d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    d.live.onEvent((serverId, event) => {
      const m = this.matches.get(serverId);
      if (m && m.phase !== "ended") this.serial(serverId, () => this.onEvent(m, event));
    });
  }

  /** Called once when a match ends (by the game or an admin). */
  onEnd(fn: (m: MatchState) => void): void {
    this.endListeners.push(fn);
  }

  /** Restores matches that were running before a restart. */
  restore(): void {
    for (const m of this.d.repo.active()) {
      if (!this.d.getServer(m.serverId)) continue;
      this.matches.set(m.serverId, m);
      const r = this.runtime(m.serverId);
      const [team1, team2] = this.d.repo.rosters(m.id);
      r.roster1 = new Set(team1);
      r.roster2 = new Set(team2);
      if (m.phase === "warmup" || m.phase === "halftime") this.startReminder(m);
    }
  }

  stop(): void {
    for (const r of this.rt.values()) if (r.reminder) clearInterval(r.reminder);
  }

  get(serverId: number): MatchState | null {
    return this.matches.get(serverId) ?? null;
  }

  /** Drops a removed server's match without telling the server anything. */
  forget(serverId: number): void {
    const r = this.rt.get(serverId);
    if (r?.reminder) clearInterval(r.reminder);
    this.rt.delete(serverId);
    this.matches.delete(serverId);
  }

  history(limit = 50) {
    return this.d.repo.history(limit);
  }

  private runtime(serverId: number): Runtime {
    let r = this.rt.get(serverId);
    if (!r) {
      r = { roster1: new Set(), roster2: new Set(), reminder: null, busy: Promise.resolve() };
      this.rt.set(serverId, r);
    }
    return r;
  }

  /** Runs match logic one step at a time per server. */
  private serial<T>(serverId: number, fn: () => Promise<T>): Promise<T> {
    const r = this.runtime(serverId);
    const p = r.busy.then(fn, fn);
    r.busy = p.catch((e: Error) => this.d.log?.(`match ${serverId}: ${e.message}`));
    return p;
  }

  private server(m: MatchState): ServerConfig {
    const s = this.d.getServer(m.serverId);
    if (!s) throw new MatchError("Server not found", 404);
    return s;
  }

  private save(m: MatchState): void {
    this.d.repo.save(m);
    this.d.emit({ type: "match", match: m, serverId: m.serverId });
  }

  /** Throws when a command didn't reach the server, so a step is never reported as done. */
  private async must(results: Promise<CommandResult[]>): Promise<void> {
    const failed = (await results).find((r) => !r.ok);
    if (failed) throw new MatchError(failed.error ?? "RCON command failed", 502);
  }

  private async say(m: MatchState, text: string): Promise<void> {
    await this.d.exec(this.server(m), [`say "${sanitizeText(`[MATCH] ${text}`, 180)}"`]);
  }

  private teamName(m: MatchState, side: Side): string {
    return m.team1Side === side ? m.settings.team1 : m.settings.team2;
  }

  // ---------------------------------------------------------------- admin entry points

  start(server: ServerConfig, input: MatchSettings): Promise<MatchState> {
    return this.serial(server.id, async () => {
      const existing = this.matches.get(server.id);
      if (existing && existing.phase !== "ended") throw new MatchError("A match is already running on this server", 409);
      const lines = resolvePreset(this.d.presets, input.presetId, server);
      const settings: MatchSettings = {
        ...input,
        team1: sanitizeText(input.team1, 32) || "Team A",
        team2: sanitizeText(input.team2, 32) || "Team B",
        knife: input.knife && server.game === "cs2",
      };

      if (settings.preCommands?.length) await this.must(this.d.exec(server, settings.preCommands));
      if (settings.map && (await this.d.currentMap(server)) !== settings.map) {
        const [changed] = await this.d.exec(server, [`changelevel ${settings.map}`]);
        // A map load can cut the reply short; anything else (bad password, refused) stops here.
        if (changed && !changed.ok && !/timeout|timed out|closed/i.test(changed.error ?? "")) throw new MatchError(changed.error ?? "RCON command failed", 502);
        // CS2 re-runs gamemode cfgs on map load, so wait for the new map before applying settings.
        for (let i = 0; i < 30; i++) {
          await this.sleep(2000);
          if ((await this.d.currentMap(server)) === settings.map) break;
        }
        await this.sleep(3000);
      }

      await this.must(this.d.script(server, lines));
      const extra: string[] = [];
      if (server.game === "cs2") {
        extra.push(`mp_teamname_1 "${settings.team1}"`, `mp_teamname_2 "${settings.team2}"`, "mp_warmup_pausetimer 1", "mp_warmup_start");
      }
      if (settings.password) extra.push(`sv_password "${sanitizeText(settings.password, 64)}"`);
      if (extra.length) await this.must(this.d.exec(server, extra));
      if (settings.postCommands?.length) await this.must(this.d.exec(server, settings.postCommands));

      const state: Omit<MatchState, "id"> = {
        serverId: server.id,
        settings,
        phase: "warmup",
        pausedFrom: null,
        team1Side: "CT",
        score1: 0,
        score2: 0,
        half: 1,
        ready: [],
        knifeWinner: null,
        unpauseVotes: [],
        startedAt: new Date().toISOString(),
        endedAt: null,
      };
      const m = this.d.repo.create(server.id, state);
      this.matches.set(server.id, m);
      const r = this.runtime(server.id);
      r.roster1.clear();
      r.roster2.clear();
      this.save(m);
      await this.say(m, `${settings.team1} vs ${settings.team2}. Type !ready when you are ready (0/${settings.readyNeeded})`);
      this.startReminder(m);
      return m;
    });
  }

  /** Admin controls from the panel. */
  control(serverId: number, action: "force-start" | "pause" | "unpause" | "end" | "go-live" | "swap"): Promise<MatchState> {
    return this.serial(serverId, async () => {
      const m = this.matches.get(serverId);
      if (!m || m.phase === "ended") throw new MatchError("No match running on this server", 404);
      switch (action) {
        case "force-start":
          if (m.phase !== "warmup" && m.phase !== "halftime") throw new MatchError("Only possible in warmup or halftime");
          await this.say(m, "Admin forced the start");
          await this.leaveWarmup(m);
          break;
        case "pause":
          await this.pause(m, "Admin paused the match");
          break;
        case "unpause":
          await this.unpause(m, true);
          break;
        case "go-live":
          if (m.phase === "knife-choice" || m.phase === "knife" || m.phase === "warmup" || m.phase === "halftime") await this.goLive(m);
          else throw new MatchError("Already live");
          break;
        case "swap":
          m.team1Side = other(m.team1Side);
          this.save(m);
          break;
        case "end":
          await this.end(m, "Match ended by admin", "admin");
          break;
      }
      return m;
    });
  }

  // ---------------------------------------------------------------- phases

  private startReminder(m: MatchState): void {
    const r = this.runtime(m.serverId);
    if (r.reminder) clearInterval(r.reminder);
    r.reminder = setInterval(() => {
      const cur = this.matches.get(m.serverId);
      if (!cur || (cur.phase !== "warmup" && cur.phase !== "halftime")) {
        clearInterval(r.reminder!);
        r.reminder = null;
        return;
      }
      void this.say(cur, `${cur.ready.length}/${cur.settings.readyNeeded} ready. Type !ready`).catch(() => undefined);
    }, 45_000);
    r.reminder.unref?.();
  }

  private snapshotRoster(m: MatchState): void {
    const r = this.runtime(m.serverId);
    r.roster1.clear();
    r.roster2.clear();
    for (const [key, team] of this.d.live.teams(m.serverId)) {
      if (team === m.team1Side) r.roster1.add(key);
      else if (team === other(m.team1Side)) r.roster2.add(key);
    }
    this.d.repo.saveRosters(m.id, r.roster1, r.roster2);
  }

  /** Re-derives which side team1 is on from where its players are now (handles halftime and manual switches). */
  private updateSides(m: MatchState): void {
    const r = this.runtime(m.serverId);
    if (r.roster1.size === 0 && r.roster2.size === 0) return;
    let ct = 0;
    let t = 0;
    const teams = this.d.live.teams(m.serverId);
    for (const k of r.roster1) {
      if (teams.get(k) === "CT") ct++;
      else if (teams.get(k) === "TERRORIST") t++;
    }
    for (const k of r.roster2) {
      if (teams.get(k) === "CT") t++;
      else if (teams.get(k) === "TERRORIST") ct++;
    }
    if (ct !== t) m.team1Side = ct > t ? "CT" : "TERRORIST";
  }

  /** Runs a phase change; if a command fails, the match goes back to where it was. */
  private async attempt(m: MatchState, change: () => Promise<void>): Promise<void> {
    const before = { phase: m.phase, half: m.half, pausedFrom: m.pausedFrom };
    try {
      await change();
    } catch (e) {
      Object.assign(m, before);
      this.save(m);
      throw e;
    }
  }

  private async leaveWarmup(m: MatchState): Promise<void> {
    m.ready = [];
    if (m.phase === "warmup") this.snapshotRoster(m);
    if (m.phase === "warmup" && m.settings.knife) {
      const server = this.server(m);
      await this.attempt(m, async () => {
        m.phase = "knife";
        this.save(m);
        await this.must(this.d.script(server, CS2_KNIFE_LINES));
        await this.must(this.d.exec(server, ["mp_warmup_pausetimer 0", "mp_warmup_end", "mp_restartgame 1"]));
        await this.say(m, "KNIFE ROUND! Winner chooses the side");
      });
      return;
    }
    await this.goLive(m);
  }

  private async goLive(m: MatchState): Promise<void> {
    const server = this.server(m);
    const fromHalftime = m.phase === "halftime";
    const fromWarmup = m.phase === "warmup";
    if (fromWarmup) this.snapshotRoster(m);
    await this.attempt(m, async () => {
      m.phase = "live";
      m.ready = [];
      m.unpauseVotes = [];
      if (fromHalftime) m.half = 2;
      this.save(m);

      if (server.game === "cs2") {
        const lines = resolvePreset(this.d.presets, m.settings.presetId, server);
        if (m.settings.knife) await this.must(this.d.script(server, [...lines, ...CS2_KNIFE_RESTORE]));
        await this.must(this.d.exec(server, fromWarmup ? ["mp_warmup_pausetimer 0", "mp_warmup_end", "mp_restartgame 1"] : ["mp_restartgame 1"]));
        await this.sleep(1500);
        await this.say(m, "LIVE! LIVE! LIVE! GL HF");
        return;
      }
      // LO3: three restarts, then live.
      const restart = server.game === "cs16" ? "sv_restart 1" : "mp_restartgame 1";
      await this.say(m, "LO3: live after 3 restarts");
      for (let i = 1; i <= 3; i++) {
        await this.must(this.d.exec(server, [restart]));
        await this.sleep(2500);
        if (i < 3) await this.say(m, `Restart ${i}/3`);
      }
      await this.say(m, fromHalftime ? "SECOND HALF LIVE! GL HF" : "LIVE! LIVE! LIVE! GL HF");
    });
  }

  private async pause(m: MatchState, reason: string): Promise<void> {
    if (m.phase !== "live" && m.phase !== "knife") throw new MatchError("Nothing to pause");
    const server = this.server(m);
    await this.must(this.d.exec(server, [server.game === "cs2" ? "mp_pause_match" : "pause"]));
    m.pausedFrom = m.phase;
    m.phase = "paused";
    m.unpauseVotes = [];
    this.save(m);
    await this.say(m, `${reason}. Both teams type !unpause to resume`);
  }

  private async unpause(m: MatchState, force: boolean, side?: Side): Promise<void> {
    if (m.phase !== "paused") throw new MatchError("The match isn't paused");
    if (!force) {
      if (side && !m.unpauseVotes.includes(side)) m.unpauseVotes.push(side);
      if (m.unpauseVotes.length < 2) {
        this.save(m);
        await this.say(m, `${side ? this.teamName(m, side) : "A team"} is ready to resume. Waiting for the other team`);
        return;
      }
    }
    const server = this.server(m);
    await this.must(this.d.exec(server, [server.game === "cs2" ? "mp_unpause_match" : server.game === "css" ? "unpause" : "pause"]));
    m.phase = m.pausedFrom ?? "live";
    m.pausedFrom = null;
    m.unpauseVotes = [];
    this.save(m);
    await this.say(m, "Match resumed");
  }

  private async end(m: MatchState, text: string, by: "game" | "admin" = "game"): Promise<void> {
    m.phase = "ended";
    m.endedAt = new Date().toISOString();
    m.endedBy = by;
    this.save(m);
    for (const l of this.endListeners) {
      try {
        l(m);
      } catch (e) {
        this.d.log?.(`match end listener: ${(e as Error).message}`);
      }
    }
    const r = this.runtime(m.serverId);
    if (r.reminder) clearInterval(r.reminder);
    r.reminder = null;
    await this.say(m, `${text}. ${m.settings.team1} ${m.score1} - ${m.score2} ${m.settings.team2}`);
  }

  // ---------------------------------------------------------------- events

  private async onEvent(m: MatchState, e: LogEvent): Promise<void> {
    if (e.kind === "chat") return this.onChat(m, e.player.name, playerKey(e.player), e.player.team, e.message);
    if (e.kind === "game-over" && (m.phase === "live" || m.phase === "paused")) {
      this.updateSides(m);
      if (e.ct !== null && e.t !== null) this.setScores(m, e.ct, e.t);
      return this.end(m, "Game over");
    }
    if (e.kind !== "round-end" || !e.winner || (e.winner !== "CT" && e.winner !== "TERRORIST")) return;

    if (m.phase === "knife") {
      m.knifeWinner = e.winner;
      m.phase = "knife-choice";
      this.save(m);
      const server = this.server(m);
      await this.d.exec(server, ["mp_pause_match"]);
      await this.say(m, `${this.teamName(m, e.winner)} won the knife round: type !stay or !switch`);
      return;
    }
    if (m.phase !== "live") return;

    this.updateSides(m);
    const server = this.server(m);
    if (server.game === "cs2" && e.ct !== null && e.t !== null) this.setScores(m, e.ct, e.t);
    else if (e.winner === m.team1Side) m.score1++;
    else m.score2++;
    this.save(m);

    if (server.game === "cs2") return; // CS2 handles halftime, overtime and game over itself.
    const max = maxRounds(resolvePreset(this.d.presets, m.settings.presetId, server));
    const half = Math.floor(max / 2);
    const total = m.score1 + m.score2;
    if (m.score1 > half || m.score2 > half) return this.end(m, `${m.score1 > half ? m.settings.team1 : m.settings.team2} wins`);
    if (total >= max) return this.end(m, "Draw");
    if (m.half === 1 && total === half) {
      m.phase = "halftime";
      m.ready = [];
      this.save(m);
      await this.say(m, "HALFTIME! Switch teams, then type !ready");
      this.startReminder(m);
    }
  }

  private setScores(m: MatchState, ct: number, t: number): void {
    if (m.team1Side === "CT") {
      m.score1 = ct;
      m.score2 = t;
    } else {
      m.score1 = t;
      m.score2 = ct;
    }
  }

  private async onChat(m: MatchState, name: string, key: string, team: Team | null, message: string): Promise<void> {
    const cmd = chatCommand(message);
    if (!cmd) return;
    const side = team === "CT" || team === "TERRORIST" ? team : null;
    // Only players on a team take part; spectators can't ready up, pause or resume.
    if (!side && cmd !== "help") return;

    switch (cmd) {
      case "ready":
      case "r":
      case "rdy": {
        if (m.phase !== "warmup" && m.phase !== "halftime") return;
        if (!m.ready.includes(key)) m.ready.push(key);
        this.save(m);
        await this.say(m, `${name} is ready (${m.ready.length}/${m.settings.readyNeeded})`);
        if (m.ready.length >= m.settings.readyNeeded) await this.leaveWarmup(m);
        return;
      }
      case "unready":
      case "notready": {
        if (m.phase !== "warmup" && m.phase !== "halftime") return;
        m.ready = m.ready.filter((k) => k !== key);
        this.save(m);
        await this.say(m, `${name} is not ready (${m.ready.length}/${m.settings.readyNeeded})`);
        return;
      }
      case "pause":
      case "tech":
        if (m.phase === "live" || m.phase === "knife") await this.pause(m, `${cmd === "tech" ? "Technical pause" : "Pause"} called by ${name}`);
        return;
      case "unpause":
        if (m.phase === "paused") await this.unpause(m, false, side!);
        return;
      case "stay":
      case "switch": {
        if (m.phase !== "knife-choice" || !side || side !== m.knifeWinner) return;
        const server = this.server(m);
        if (cmd === "switch") {
          await this.d.exec(server, ["mp_unpause_match", "mp_swapteams"]);
          // The rosters keep naming the same players; only the side changes.
          m.team1Side = other(m.team1Side);
        } else {
          await this.d.exec(server, ["mp_unpause_match"]);
        }
        await this.say(m, `${this.teamName(m, cmd === "switch" ? other(side) : side)} ${cmd === "switch" ? "switches sides" : "stays"}`);
        await this.goLive(m);
        return;
      }
      case "help":
        await this.say(m, "Commands: !ready !unready !pause !tech !unpause !stay !switch");
        return;
      default:
        return;
    }
  }
}
