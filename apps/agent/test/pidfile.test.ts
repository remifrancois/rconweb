import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PidFile } from "../src/pidfile.js";

const sleeper = () => spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });

describe.skipIf(process.platform === "win32")("leftover game servers", () => {
  it("stops the process a previous agent recorded, and nothing else", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pids-"));
    const orphan = sleeper();
    const exited = new Promise((r) => orphan.once("exit", (_code, signal) => r(signal)));
    new PidFile(dir, true).set("cs-1", orphan.pid!);
    // A recycled pid: same number, different start time.
    const file = path.join(dir, "running.json");
    const entries = JSON.parse(fs.readFileSync(file, "utf8"));
    entries.other = { pid: process.pid, started: "Thu Jan  1 00:00:00 1970" };
    fs.writeFileSync(file, JSON.stringify(entries));

    expect(new PidFile(dir, true).reap()).toEqual(["cs-1"]);
    expect(await exited).toBe("SIGTERM");
    expect(new PidFile(dir, true).reap()).toEqual([]);
    fs.rmSync(dir, { recursive: true });
  });
});
