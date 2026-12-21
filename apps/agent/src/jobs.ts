import crypto from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import type { AgentJob } from "@rcon/shared";
import { LineSplitter, RingBuffer } from "./ring.js";

export const JOB_LOG_LINES = 200;
const MAX_JOBS = 50;

interface JobState {
  job: Omit<AgentJob, "log">;
  log: RingBuffer;
}

export interface JobContext {
  log: (line: string) => void;
  /** Runs a process (never through a shell), streaming its output into the job log. */
  run: (command: string, args: string[], cwd?: string) => Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
}

/** Background jobs (SteamCMD installs/updates, SteamCMD download). */
export class JobRunner {
  private jobs = new Map<string, JobState>();
  private children = new Set<ChildProcess>();

  list(): AgentJob[] {
    return [...this.jobs.values()].map((s) => this.snapshot(s)).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  get(id: string): AgentJob | undefined {
    const s = this.jobs.get(id);
    return s ? this.snapshot(s) : undefined;
  }

  /** The running job matching the predicate, if any. */
  findRunning(pred: (j: Omit<AgentJob, "log">) => boolean): AgentJob | undefined {
    for (const s of this.jobs.values()) if (s.job.status === "running" && pred(s.job)) return this.snapshot(s);
    return undefined;
  }

  private snapshot(s: JobState): AgentJob {
    return { ...s.job, log: s.log.tail() };
  }

  /** Starts `work` in the background. It resolves true for success; throwing or false marks the job failed. */
  start(kind: AgentJob["kind"], instanceId: string | null, work: (ctx: JobContext) => Promise<boolean>): AgentJob {
    const state: JobState = {
      job: { id: crypto.randomUUID(), kind, instanceId, status: "running", startedAt: new Date().toISOString(), endedAt: null },
      log: new RingBuffer(JOB_LOG_LINES),
    };
    this.jobs.set(state.job.id, state);
    this.prune();
    const ctx: JobContext = {
      log: (line) => state.log.push(line),
      run: (command, args, cwd) => this.runProcess(state.log, command, args, cwd),
    };
    void (async () => {
      let ok = false;
      try {
        ok = await work(ctx);
      } catch (e) {
        ctx.log(`error: ${(e as Error).message}`);
      }
      state.job.status = ok ? "done" : "failed";
      state.job.endedAt = new Date().toISOString();
    })();
    return this.snapshot(state);
  }

  private runProcess(log: RingBuffer, command: string, args: string[], cwd?: string): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
    return new Promise((resolve) => {
      const child = spawn(command, args, { cwd, shell: false, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      this.children.add(child);
      const push = (l: string) => log.push(l);
      const out = new LineSplitter(push);
      const err = new LineSplitter(push);
      child.stdout?.on("data", (d: Buffer) => out.write(d));
      child.stderr?.on("data", (d: Buffer) => err.write(d));
      let done = false;
      const finish = (code: number | null, signal: NodeJS.Signals | null, e?: Error) => {
        if (done) return;
        done = true;
        this.children.delete(child);
        out.flush();
        err.flush();
        if (e) log.push(`error: ${e.message}`);
        resolve({ code, signal });
      };
      child.once("close", (code, signal) => finish(code, signal));
      child.once("error", (e) => finish(null, null, e));
    });
  }

  private prune(): void {
    if (this.jobs.size <= MAX_JOBS) return;
    for (const [id, s] of this.jobs) {
      if (this.jobs.size <= MAX_JOBS) break;
      if (s.job.status !== "running") this.jobs.delete(id);
    }
  }

  /** Terminates running job processes (agent shutdown). */
  killAll(): void {
    for (const c of this.children) c.kill("SIGTERM");
  }
}
