import { spawn, type ChildProcess } from "node:child_process";
import type { AgentInstanceStatus } from "@rcon/shared";
import { LineSplitter, RingBuffer } from "./ring.js";

export const CONSOLE_LINES = 2000;

export interface BackoffOptions {
  initialMs: number;
  maxMs: number;
  /** Uptime after which the backoff resets to initialMs. */
  resetAfterMs: number;
}

export const DEFAULT_BACKOFF: BackoffOptions = { initialMs: 5_000, maxMs: 5 * 60_000, resetAfterMs: 10 * 60_000 };

export interface StopTimings {
  /** Time given to the server to exit after "quit" on stdin before SIGTERM. */
  graceMs: number;
  /** Time after SIGTERM before SIGKILL. */
  killMs: number;
}

export const DEFAULT_STOP: StopTimings = { graceMs: 3_000, killMs: 10_000 };

export interface SpawnSpec {
  command: string;
  args: string[];
  cwd: string;
  /** Strings to mask in console output (e.g. the GSLT). */
  secrets: string[];
}

export interface SupervisorOptions {
  platform: NodeJS.Platform;
  backoff: BackoffOptions;
  stop: StopTimings;
  /** Called on every (re)start to get a fresh spawn spec; null means "don't restart". */
  prepare: () => SpawnSpec | null;
  /** Read at exit time so config changes apply to supervision. */
  autoRestart: () => boolean;
  /** Told the pid of each new process, and null when it exits. */
  onPid?: (pid: number | null) => void;
}

/** Runs one dedicated server process: console buffer, stop escalation, crash restarts with backoff. */
export class Supervisor {
  readonly console = new RingBuffer(CONSOLE_LINES);
  private child: ChildProcess | null = null;
  private startedAt: Date | null = null;
  private restarts = 0;
  private lastExit: AgentInstanceStatus["lastExit"] = null;
  private stopRequested = false;
  private restartTimer: NodeJS.Timeout | null = null;
  private backoffMs: number;
  private exitWaiters: (() => void)[] = [];
  private secrets: string[] = [];

  constructor(private readonly opts: SupervisorOptions) {
    this.backoffMs = opts.backoff.initialMs;
  }

  get running(): boolean {
    return this.child !== null;
  }

  /** True while running or waiting to be restarted after a crash. */
  get active(): boolean {
    return this.child !== null || this.restartTimer !== null;
  }

  status(installed: boolean): AgentInstanceStatus {
    return {
      running: this.child !== null,
      pid: this.child?.pid ?? null,
      startedAt: this.startedAt?.toISOString() ?? null,
      restarts: this.restarts,
      installed,
      lastExit: this.lastExit,
    };
  }

  note(line: string): void {
    this.console.push(`[agent] ${line}`);
  }

  private pushLine = (line: string): void => {
    let out = line;
    for (const s of this.secrets) if (s.length >= 8) out = out.split(s).join("***");
    this.console.push(out);
  };

  /** Starts the process (cancels a pending crash restart). Throws if spawning fails synchronously. */
  start(spec: SpawnSpec): void {
    if (this.child) throw new Error("already running");
    this.clearRestartTimer();
    this.stopRequested = false;
    this.backoffMs = this.opts.backoff.initialMs;
    this.spawnChild(spec);
  }

  private spawnChild(spec: SpawnSpec): void {
    this.secrets = spec.secrets;
    const posix = this.opts.platform !== "win32";
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
      // Own process group on POSIX so stop signals reach the game binary behind hlds_run/srcds_run.
      detached: posix,
      windowsHide: true,
    });
    this.child = child;
    this.startedAt = new Date();
    this.note(`started pid ${child.pid ?? "?"}`);
    if (child.pid !== undefined) this.opts.onPid?.(child.pid);

    const out = new LineSplitter(this.pushLine);
    const err = new LineSplitter(this.pushLine);
    child.stdout?.on("data", (d: Buffer) => out.write(d));
    child.stderr?.on("data", (d: Buffer) => err.write(d));
    child.stdin?.on("error", () => undefined);

    let ended = false;
    const onEnd = (code: number | null, signal: NodeJS.Signals | null, error?: Error) => {
      if (ended) return;
      ended = true;
      out.flush();
      err.flush();
      if (error) this.note(`process error: ${error.message}`);
      this.onExit(child, code, signal);
    };
    child.once("exit", (code, signal) => onEnd(code, signal));
    child.once("error", (e) => onEnd(null, null, e));
  }

  private onExit(child: ChildProcess, code: number | null, signal: NodeJS.Signals | null): void {
    if (this.child !== child) return;
    const uptime = this.startedAt ? Date.now() - this.startedAt.getTime() : 0;
    this.child = null;
    this.opts.onPid?.(null);
    this.lastExit = { code, signal, at: new Date().toISOString() };
    this.note(`exited (code ${code ?? "null"}, signal ${signal ?? "none"})`);
    const waiters = this.exitWaiters;
    this.exitWaiters = [];
    for (const w of waiters) w();

    if (this.stopRequested || !this.opts.autoRestart()) return;
    if (uptime >= this.opts.backoff.resetAfterMs) this.backoffMs = this.opts.backoff.initialMs;
    const delay = this.backoffMs;
    this.backoffMs = Math.min(this.backoffMs * 2, this.opts.backoff.maxMs);
    this.note(`restarting in ${Math.round(delay / 1000)} s`);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.stopRequested || this.child) return;
      let spec: SpawnSpec | null = null;
      try {
        spec = this.opts.prepare();
      } catch (e) {
        this.note(`restart aborted: ${(e as Error).message}`);
      }
      if (!spec) return;
      this.restarts++;
      try {
        this.spawnChild(spec);
      } catch (e) {
        this.note(`restart failed: ${(e as Error).message}`);
      }
    }, delay);
  }

  private clearRestartTimer(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  private signal(sig: NodeJS.Signals): void {
    const child = this.child;
    if (!child) return;
    if (this.opts.platform === "win32" || child.pid === undefined) {
      child.kill(sig);
      return;
    }
    try {
      process.kill(-child.pid, sig);
    } catch {
      child.kill(sig);
    }
  }

  /** Writes "quit", then SIGTERM after graceMs, then SIGKILL after killMs. Resolves once exited. */
  async stop(): Promise<void> {
    this.stopRequested = true;
    this.clearRestartTimer();
    const child = this.child;
    if (!child) return;
    const exited = new Promise<void>((resolve) => this.exitWaiters.push(resolve));
    this.note("stopping");
    try {
      child.stdin?.write("quit\n");
    } catch {
      // stdin already closed
    }
    const { graceMs, killMs } = this.opts.stop;
    const term = setTimeout(() => {
      this.signal("SIGTERM");
    }, graceMs);
    const kill = setTimeout(() => {
      this.note("did not exit, killing");
      this.signal("SIGKILL");
    }, graceMs + killMs);
    try {
      await exited;
    } finally {
      clearTimeout(term);
      clearTimeout(kill);
    }
  }
}
