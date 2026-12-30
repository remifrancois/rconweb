/**
 * Remembers which game servers the agent started, so that the ones left running by a killed or
 * crashed agent can be stopped when it comes back (they would hold the port and could not be
 * controlled any more). A process is only signalled if both its pid and its start time match.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

type Entry = { pid: number; started: string };

/** When the process started, or null if there is none. POSIX only. */
function startedAt(pid: number): string | null {
  try {
    return execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } }).trim() || null;
  } catch {
    return null;
  }
}

export class PidFile {
  private readonly file: string;

  constructor(
    dataDir: string,
    private readonly enabled: boolean,
  ) {
    this.file = path.join(dataDir, "running.json");
  }

  private read(): Record<string, Entry> {
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8")) as Record<string, Entry>;
    } catch {
      return {};
    }
  }

  private write(entries: Record<string, Entry>): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
      fs.writeFileSync(this.file, JSON.stringify(entries), { mode: 0o600 });
    } catch {
      // Losing the record only costs the clean-up after a crash.
    }
  }

  set(id: string, pid: number | null): void {
    if (!this.enabled) return;
    const entries = this.read();
    const started = pid === null ? null : startedAt(pid);
    if (pid !== null && started) entries[id] = { pid, started };
    else delete entries[id];
    this.write(entries);
  }

  /** Stops leftovers of a previous run. Returns the ids that had one. */
  reap(killAfterMs = 10_000): string[] {
    if (!this.enabled) return [];
    const found: string[] = [];
    for (const [id, { pid, started }] of Object.entries(this.read())) {
      if (!Number.isInteger(pid) || pid <= 1 || startedAt(pid) !== started) continue;
      const signal = (sig: NodeJS.Signals) => {
        try {
          process.kill(-pid, sig); // the whole process group
        } catch {
          // already gone
        }
      };
      signal("SIGTERM");
      setTimeout(() => startedAt(pid) === started && signal("SIGKILL"), killAfterMs).unref();
      found.push(id);
    }
    this.write({});
    return found;
  }
}
