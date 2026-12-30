import fs from "node:fs";
import { PidFile } from "./pidfile.js";
import os from "node:os";
import path from "node:path";
import type { AgentInfo, AgentInstance, AgentInstanceConfig, AgentJob } from "@rcon/shared";
import { badRequest, conflict, HttpError, notFound } from "./errors.js";
import { JobRunner } from "./jobs.js";
import { buildLaunchCommand, buildSteamcmdArgs, resolveExecutable, serverBinary } from "./launch.js";
import { gameDir, instanceDir, MAX_FILE_BYTES, resolveGamePath, TEXT_EXTENSIONS } from "./paths.js";
import { downloadSteamcmd, steamcmdBinary } from "./steamcmd.js";
import { InstanceStore } from "./store.js";
import { DEFAULT_BACKOFF, DEFAULT_STOP, Supervisor, type BackoffOptions, type SpawnSpec, type StopTimings } from "./supervisor.js";
import { assertId, instanceConfigSchema, zodMessage } from "./validation.js";
import { AGENT_VERSION } from "./version.js";

export interface ManagerOptions {
  dataDir: string;
  instancesRoot: string;
  /** Use this SteamCMD binary instead of downloading one. */
  steamcmdPath?: string | null;
  platform?: NodeJS.Platform;
  /** TEST ONLY: node script spawned instead of the game binary. Defaults to env RCON_AGENT_FAKE_LAUNCH. */
  launchOverride?: string | null;
  /** TEST ONLY: node script spawned instead of SteamCMD. Defaults to env RCON_AGENT_FAKE_STEAMCMD. */
  steamcmdOverride?: string | null;
  backoff?: Partial<BackoffOptions>;
  stop?: Partial<StopTimings>;
}

export interface FileEntry {
  name: string;
  size: number;
  dir: boolean;
}

const MAX_LIST_ENTRIES = 1000;

export class AgentManager {
  readonly dataDir: string;
  readonly instancesRoot: string;
  readonly platform: NodeJS.Platform;
  readonly launchOverride: string | null;
  readonly steamcmdOverride: string | null;
  private readonly steamcmdPath: string | null;
  private readonly backoff: BackoffOptions;
  private readonly stopTimings: StopTimings;
  private readonly pids: PidFile;
  private readonly store: InstanceStore;
  private readonly supervisors = new Map<string, Supervisor>();
  readonly jobs = new JobRunner();

  constructor(opts: ManagerOptions) {
    this.dataDir = path.resolve(opts.dataDir);
    this.instancesRoot = path.resolve(opts.instancesRoot);
    fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.instancesRoot, { recursive: true });
    this.platform = opts.platform ?? process.platform;
    this.steamcmdPath = opts.steamcmdPath ? path.resolve(opts.steamcmdPath) : null;
    this.launchOverride = opts.launchOverride !== undefined ? opts.launchOverride : (process.env.RCON_AGENT_FAKE_LAUNCH ?? null);
    this.steamcmdOverride = opts.steamcmdOverride !== undefined ? opts.steamcmdOverride : (process.env.RCON_AGENT_FAKE_STEAMCMD ?? null);
    this.backoff = { ...DEFAULT_BACKOFF, ...opts.backoff };
    this.stopTimings = { ...DEFAULT_STOP, ...opts.stop };
    this.store = new InstanceStore(this.dataDir);
    this.pids = new PidFile(this.dataDir, this.platform !== "win32");
    for (const id of this.pids.reap()) this.supervisor(id).note("stopped a server left running by a previous agent");
  }

  // ---- instances -------------------------------------------------------------------------

  private config(id: string): AgentInstanceConfig {
    const cfg = this.store.get(assertId(id));
    if (!cfg) throw notFound(`no such instance: ${id}`);
    return cfg;
  }

  private supervisor(id: string): Supervisor {
    let s = this.supervisors.get(id);
    if (!s) {
      s = new Supervisor({
        platform: this.platform,
        backoff: this.backoff,
        stop: this.stopTimings,
        prepare: () => {
          const cfg = this.store.get(id);
          return cfg ? this.spawnSpec(cfg) : null;
        },
        autoRestart: () => this.store.get(id)?.autoRestart ?? false,
        onPid: (pid) => this.pids.set(id, pid),
      });
      this.supervisors.set(id, s);
    }
    return s;
  }

  private installed(cfg: AgentInstanceConfig): boolean {
    const dir = instanceDir(this.instancesRoot, cfg.id);
    return fs.existsSync(resolveExecutable(dir, { command: serverBinary(cfg.game, this.platform), args: [] }, this.platform));
  }

  private toPublic(cfg: AgentInstanceConfig): AgentInstance {
    const { gslt, ...rest } = cfg;
    const status = this.supervisors.get(cfg.id)?.status(this.installed(cfg)) ?? {
      running: false,
      pid: null,
      startedAt: null,
      restarts: 0,
      installed: this.installed(cfg),
      lastExit: null,
    };
    return { ...rest, ...(gslt ? { gslt: "***" } : {}), status };
  }

  listInstances(): AgentInstance[] {
    return this.store.list().map((c) => this.toPublic(c));
  }

  getInstance(id: string): AgentInstance {
    return this.toPublic(this.config(id));
  }

  putInstance(id: string, body: unknown): AgentInstance {
    assertId(id);
    const parsed = instanceConfigSchema.safeParse(body);
    if (!parsed.success) throw badRequest(zodMessage(parsed.error));
    const input = parsed.data;
    if (input.id !== id) throw badRequest("id in body must match the URL");
    const existing = this.store.get(id);
    const clash = this.store.list().find((c) => c.id !== id && c.port === input.port);
    if (clash) throw conflict(`port ${input.port} is already used by instance ${clash.id}`);
    const { gslt: gsltIn, ...rest } = input;
    const gslt = gsltIn === "***" ? existing?.gslt : gsltIn === "" ? undefined : gsltIn;
    const cfg: AgentInstanceConfig = { ...rest, ...(gslt ? { gslt } : {}) };
    this.store.put(cfg);
    return this.toPublic(cfg);
  }

  async deleteInstance(id: string, deleteFiles: boolean): Promise<void> {
    const cfg = this.config(id);
    const sup = this.supervisors.get(id);
    if (sup?.active) throw conflict("instance is running; stop it first");
    if (this.jobs.findRunning((j) => j.instanceId === id)) throw conflict("a SteamCMD job is running for this instance");
    if (deleteFiles) {
      const dir = instanceDir(this.instancesRoot, cfg.id);
      // Double check: a direct child of the real instances root, and not a symlink.
      const realRoot = fs.realpathSync(this.instancesRoot);
      if (path.dirname(dir) !== this.instancesRoot || path.relative(this.instancesRoot, dir) !== cfg.id) throw new HttpError(500, "refusing to delete");
      const st = fs.lstatSync(dir, { throwIfNoEntry: false });
      if (st) {
        if (st.isSymbolicLink()) throw conflict("install folder is a symlink; remove it manually");
        if (path.dirname(fs.realpathSync(dir)) !== realRoot) throw new HttpError(500, "refusing to delete outside the instances root");
        await fs.promises.rm(dir, { recursive: true, force: true });
      }
    }
    this.supervisors.delete(id);
    this.store.delete(id);
  }

  // ---- processes -------------------------------------------------------------------------

  private spawnSpec(cfg: AgentInstanceConfig): SpawnSpec {
    const dir = instanceDir(this.instancesRoot, cfg.id);
    const launch = buildLaunchCommand(cfg, this.platform);
    const secrets = cfg.gslt ? [cfg.gslt] : [];
    if (this.launchOverride) {
      fs.mkdirSync(dir, { recursive: true });
      return { command: process.execPath, args: [this.launchOverride, ...launch.args], cwd: dir, secrets };
    }
    if (!this.installed(cfg)) throw conflict("server files are not installed; run install first");
    return { command: resolveExecutable(dir, launch, this.platform), args: launch.args, cwd: dir, secrets };
  }

  start(id: string): AgentInstance {
    const cfg = this.config(id);
    const sup = this.supervisor(id);
    if (sup.running) throw conflict("already running");
    if (this.jobs.findRunning((j) => j.instanceId === id)) throw conflict("a SteamCMD job is running for this instance");
    const portUser = this.store.list().find((c) => c.id !== id && c.port === cfg.port && this.supervisors.get(c.id)?.running);
    if (portUser) throw conflict(`port ${cfg.port} is used by running instance ${portUser.id}`);
    sup.start(this.spawnSpec(cfg));
    return this.toPublic(cfg);
  }

  async stop(id: string): Promise<AgentInstance> {
    const cfg = this.config(id);
    await this.supervisors.get(id)?.stop();
    return this.toPublic(cfg);
  }

  async restart(id: string): Promise<AgentInstance> {
    await this.stop(id);
    return this.start(id);
  }

  console(id: string, lines: number): string[] {
    this.config(id);
    return this.supervisors.get(id)?.console.tail(lines) ?? [];
  }

  // ---- SteamCMD --------------------------------------------------------------------------

  /** Command + leading args for SteamCMD, or null when it is not available. */
  private steamcmd(): { command: string; prefix: string[]; display: string } | null {
    if (this.steamcmdOverride) return { command: process.execPath, prefix: [this.steamcmdOverride], display: this.steamcmdOverride };
    if (this.steamcmdPath) return fs.existsSync(this.steamcmdPath) ? { command: this.steamcmdPath, prefix: [], display: this.steamcmdPath } : null;
    const bin = steamcmdBinary(this.dataDir, this.platform);
    return fs.existsSync(bin) ? { command: bin, prefix: [], display: bin } : null;
  }

  runSteamcmdJob(id: string, kind: "install" | "update" | "validate"): AgentJob {
    const cfg = this.config(id);
    if (this.jobs.findRunning((j) => j.instanceId === id)) throw conflict("a SteamCMD job is already running for this instance");
    if (this.supervisors.get(id)?.active) throw conflict("stop the server before installing or updating it");
    const steamcmd = this.steamcmd();
    if (!steamcmd) throw conflict("SteamCMD is not installed; POST /v1/steamcmd/install first");
    const dir = instanceDir(this.instancesRoot, cfg.id);
    const args = [...steamcmd.prefix, ...buildSteamcmdArgs(cfg.game, dir, kind === "validate")];
    // CS 1.6 (app 90) often fails the first app_update after app_set_config: retry once.
    const attempts = cfg.game === "cs16" ? 2 : 1;
    return this.jobs.start(kind, id, async (ctx) => {
      fs.mkdirSync(dir, { recursive: true });
      for (let attempt = 1; attempt <= attempts; attempt++) {
        ctx.log(`[agent] steamcmd ${kind} ${cfg.game} (attempt ${attempt}/${attempts})`);
        const cwd = this.steamcmdOverride ? dir : path.dirname(steamcmd.command);
        const { code, signal } = await ctx.run(steamcmd.command, args, cwd);
        if (code === 0) {
          ctx.log("[agent] steamcmd finished successfully");
          return true;
        }
        ctx.log(`[agent] steamcmd failed (code ${code ?? "null"}, signal ${signal ?? "none"})`);
      }
      return false;
    });
  }

  installSteamcmd(): AgentJob {
    if (this.jobs.findRunning((j) => j.kind === "steamcmd")) throw conflict("SteamCMD is already being installed");
    const configured = this.steamcmdOverride ?? this.steamcmdPath;
    return this.jobs.start("steamcmd", null, async (ctx) => {
      if (configured) {
        ctx.log(`using configured SteamCMD: ${configured}`);
        return fs.existsSync(configured);
      }
      await downloadSteamcmd(this.dataDir, this.platform, ctx);
      return true;
    });
  }

  listJobs(): AgentJob[] {
    return this.jobs.list();
  }

  getJob(jobId: string): AgentJob {
    if (!/^[0-9a-f-]{36}$/.test(jobId)) throw badRequest("invalid job id");
    const job = this.jobs.get(jobId);
    if (!job) throw notFound("no such job");
    return job;
  }

  // ---- files -----------------------------------------------------------------------------

  private gameRoot(cfg: AgentInstanceConfig): string {
    return gameDir(this.instancesRoot, cfg.id, cfg.game);
  }

  listFiles(id: string, dir: unknown): FileEntry[] {
    const cfg = this.config(id);
    const root = this.gameRoot(cfg);
    const resolved = resolveGamePath(root, cfg.game, dir ?? "", "dir");
    if (!resolved.exists) throw notFound("no such directory");
    if (!fs.statSync(resolved.abs).isDirectory()) throw badRequest("not a directory");
    const out: FileEntry[] = [];
    for (const name of fs.readdirSync(resolved.abs).sort()) {
      if (out.length >= MAX_LIST_ENTRIES) break;
      const childRel = resolved.rel ? `${resolved.rel}/${name}` : name;
      try {
        const st = fs.statSync(path.join(resolved.abs, name));
        if (st.isDirectory()) {
          resolveGamePath(root, cfg.game, childRel, "dir");
          out.push({ name, size: 0, dir: true });
        } else if (st.isFile() && TEXT_EXTENSIONS.has(path.extname(name).toLowerCase())) {
          resolveGamePath(root, cfg.game, childRel, "file");
          out.push({ name, size: st.size, dir: false });
        }
      } catch {
        // Not allowed (outside the allowlist or escaping symlink) or vanished: skip.
      }
    }
    return out;
  }

  readFile(id: string, rel: unknown): { path: string; content: string } {
    const cfg = this.config(id);
    const resolved = resolveGamePath(this.gameRoot(cfg), cfg.game, rel, "file");
    if (!resolved.exists) throw notFound("no such file");
    const st = fs.statSync(resolved.abs);
    if (!st.isFile()) throw badRequest("not a regular file");
    if (st.size > MAX_FILE_BYTES) throw new HttpError(413, "file is larger than 1 MB");
    const buf = fs.readFileSync(resolved.abs);
    if (buf.length > MAX_FILE_BYTES) throw new HttpError(413, "file is larger than 1 MB");
    if (buf.includes(0)) throw new HttpError(415, "not a text file");
    return { path: resolved.rel, content: buf.toString("utf8") };
  }

  writeFile(id: string, rel: unknown, content: unknown): { path: string; size: number } {
    const cfg = this.config(id);
    if (typeof content !== "string") throw badRequest("content must be a string");
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > MAX_FILE_BYTES) throw new HttpError(413, "content is larger than 1 MB");
    if (content.includes("\0")) throw badRequest("content contains a NUL byte");
    const resolved = resolveGamePath(this.gameRoot(cfg), cfg.game, rel, "file");
    if (resolved.exists && !fs.statSync(resolved.abs).isFile()) throw badRequest("not a regular file");
    fs.writeFileSync(resolved.abs, content, "utf8");
    return { path: resolved.rel, size: bytes };
  }

  // ---- info / lifecycle ------------------------------------------------------------------

  info(agentId: string): AgentInfo {
    return {
      agentId,
      version: AGENT_VERSION,
      hostname: os.hostname(),
      platform: this.platform,
      arch: process.arch,
      steamcmd: this.steamcmd()?.display ?? null,
      uptimeSec: Math.round(process.uptime()),
      instances: this.listInstances(),
    };
  }

  /** Stops every game server cleanly and terminates running SteamCMD jobs. */
  async shutdown(): Promise<void> {
    this.jobs.killAll();
    await Promise.all([...this.supervisors.values()].map((s) => s.stop()));
  }
}
