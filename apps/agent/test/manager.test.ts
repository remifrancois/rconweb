import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AgentInstanceConfig, AgentJob } from "@rcon/shared";
import { HttpError } from "../src/errors.js";
import { AgentManager, type ManagerOptions } from "../src/manager.js";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const FAKE_GAME = path.join(FIXTURES, "fake-game.mjs");
const FAKE_STEAMCMD = path.join(FIXTURES, "fake-steamcmd.mjs");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(pred: () => boolean, timeoutMs = 5000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!pred()) {
    if (Date.now() > end) throw new Error("timeout");
    await sleep(20);
  }
}

const base = (over: Partial<AgentInstanceConfig> = {}): AgentInstanceConfig => ({
  id: "box",
  name: "Box",
  game: "cs16",
  port: 27015,
  map: "de_dust2",
  maxPlayers: 16,
  extraArgs: "",
  autoRestart: false,
  ...over,
});

const statusOf = async (fn: () => unknown): Promise<number | null> => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e instanceof HttpError ? e.status : -1;
  }
};

let tmp: string;
let mgr: AgentManager;
const managers: AgentManager[] = [];
const make = (over: Partial<ManagerOptions> = {}) => {
  const m = new AgentManager({
    dataDir: path.join(tmp, "data"),
    instancesRoot: path.join(tmp, "servers"),
    steamcmdPath: null,
    platform: "linux",
    launchOverride: FAKE_GAME,
    steamcmdOverride: FAKE_STEAMCMD,
    backoff: { initialMs: 50, maxMs: 200, resetAfterMs: 60_000 },
    stop: { graceMs: 300, killMs: 1000 },
    ...over,
  });
  managers.push(m);
  return m;
};

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rcon-agent-mgr-")));
  mgr = make();
});
afterEach(async () => {
  await Promise.all(managers.splice(0).map((m) => m.shutdown()));
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("instances", () => {
  it("persists configs in instances.json with mode 0600 and hides the GSLT", () => {
    const inst = mgr.putInstance("box", base({ game: "css", gslt: "ABCDEF0123456789" }));
    expect(inst.gslt).toBe("***");
    const file = path.join(tmp, "data", "instances.json");
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(file, "utf8")).toContain("ABCDEF0123456789");
    expect(JSON.stringify(mgr.listInstances())).not.toContain("ABCDEF0123456789");
    // "***" keeps the token, "" clears it.
    mgr.putInstance("box", base({ game: "css", gslt: "***", name: "Renamed" }));
    expect(make().getInstance("box")).toMatchObject({ name: "Renamed", gslt: "***" });
    expect(fs.readFileSync(file, "utf8")).toContain("ABCDEF0123456789");
    expect(mgr.putInstance("box", base({ game: "css", gslt: "" })).gslt).toBeUndefined();
    expect(fs.readFileSync(file, "utf8")).not.toContain("ABCDEF0123456789");
  });

  it("validates bodies", async () => {
    expect(await statusOf(() => mgr.putInstance("box", base({ id: "other" })))).toBe(400);
    expect(await statusOf(() => mgr.putInstance("box", { ...base(), extraArgs: "+x `reboot`" }))).toBe(400);
    expect(await statusOf(() => mgr.putInstance("Bad!", base()))).toBe(400);
    mgr.putInstance("box", base());
    expect(await statusOf(() => mgr.putInstance("b2", base({ id: "b2" })))).toBe(409); // same port
    expect(await statusOf(() => mgr.getInstance("nope"))).toBe(404);
  });

  it("refuses to delete a running instance, deletes files only inside the root", async () => {
    mgr.putInstance("box", base());
    mgr.start("box");
    expect(await statusOf(() => mgr.deleteInstance("box", true))).toBe(409);
    await mgr.stop("box");
    const dir = path.join(tmp, "servers", "box");
    fs.writeFileSync(path.join(dir, "file.txt"), "x");
    await mgr.deleteInstance("box", true);
    expect(fs.existsSync(dir)).toBe(false);
    expect(fs.existsSync(path.join(tmp, "servers"))).toBe(true);
    expect(mgr.listInstances()).toEqual([]);
  });

  it("refuses to delete through a symlinked install folder", async () => {
    mgr.putInstance("box", base());
    const outside = path.join(tmp, "precious");
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "keep.txt"), "x");
    fs.symlinkSync(outside, path.join(tmp, "servers", "box"));
    expect(await statusOf(() => mgr.deleteInstance("box", true))).toBe(409);
    expect(fs.existsSync(path.join(outside, "keep.txt"))).toBe(true);
  });
});

describe("supervision (RCON_AGENT_FAKE_LAUNCH)", () => {
  it("starts, captures stdout+stderr, stops cleanly via quit without restarting", async () => {
    mgr.putInstance("box", base({ autoRestart: true }));
    const started = mgr.start("box");
    expect(started.status.running).toBe(true);
    expect(started.status.pid).toBeGreaterThan(0);
    expect(await statusOf(() => mgr.start("box"))).toBe(409);
    await waitFor(() => mgr.console("box", 2000).some((l) => l === "tick"));
    const lines = mgr.console("box", 2000);
    expect(lines.some((l) => l.startsWith("fake server started: -game cstrike -console -port 27015 +maxplayers 16 +map de_dust2"))).toBe(true);
    expect(lines).toContain("fake stderr line");
    const stopped = await mgr.stop("box");
    expect(stopped.status.running).toBe(false);
    expect(stopped.status.lastExit?.code).toBe(0);
    expect(mgr.console("box", 2000)).toContain("fake quitting");
    await sleep(200);
    expect(mgr.getInstance("box").status).toMatchObject({ running: false, restarts: 0 });
  });

  it("escalates to SIGTERM when quit is ignored", async () => {
    mgr.putInstance("box", base({ extraArgs: "+fake_ignore_quit=1" }));
    mgr.start("box");
    await waitFor(() => mgr.console("box", 10).includes("tick"));
    const stopped = await mgr.stop("box");
    expect(mgr.console("box", 2000)).toContain("fake got SIGTERM");
    expect(stopped.status.lastExit?.code).toBe(143);
  });

  it("restarts a crashing server with backoff and counts restarts", async () => {
    mgr.putInstance("box", base({ autoRestart: true, extraArgs: "+fake_exit_after=100" }));
    mgr.start("box");
    await waitFor(() => mgr.getInstance("box").status.restarts >= 2, 8000);
    const st = mgr.getInstance("box").status;
    expect(st.lastExit?.code).toBe(1);
    expect(mgr.console("box", 2000).filter((l) => l.includes("restarting in")).length).toBeGreaterThanOrEqual(2);
    await mgr.stop("box");
    const after = mgr.getInstance("box").status.restarts;
    await sleep(500);
    expect(mgr.getInstance("box").status).toMatchObject({ running: false, restarts: after });
  });

  it("does not restart when autoRestart is off", async () => {
    mgr.putInstance("box", base({ autoRestart: false, extraArgs: "+fake_exit_after=50" }));
    mgr.start("box");
    await waitFor(() => !mgr.getInstance("box").status.running);
    await sleep(300);
    expect(mgr.getInstance("box").status).toMatchObject({ running: false, restarts: 0, lastExit: { code: 1 } });
  });

  it("masks the GSLT in console output", async () => {
    mgr.putInstance("box", base({ game: "css", gslt: "SECRETTOKEN12345" }));
    mgr.start("box");
    await waitFor(() => mgr.console("box", 2000).some((l) => l.startsWith("fake server started")));
    const line = mgr.console("box", 2000).find((l) => l.startsWith("fake server started"));
    expect(line).toContain("+sv_setsteamaccount ***");
    expect(mgr.console("box", 2000).join("\n")).not.toContain("SECRETTOKEN12345");
    await mgr.stop("box");
  });

  it("restart stops then starts", async () => {
    mgr.putInstance("box", base());
    const first = mgr.start("box").status.pid;
    const again = await mgr.restart("box");
    expect(again.status.running).toBe(true);
    expect(again.status.pid).not.toBe(first);
    await mgr.stop("box");
  });

  it("without the fake launcher, refuses to start an uninstalled server", async () => {
    const real = make({ launchOverride: null, dataDir: path.join(tmp, "data2") });
    real.putInstance("box", base());
    expect(await statusOf(() => real.start("box"))).toBe(409);
  });
});

describe("SteamCMD jobs (RCON_AGENT_FAKE_STEAMCMD)", () => {
  const waitJob = async (id: string): Promise<AgentJob> => {
    await waitFor(() => mgr.getJob(id).status !== "running");
    return mgr.getJob(id);
  };

  it("install succeeds and marks the instance installed", async () => {
    mgr.putInstance("box", base({ game: "css" }));
    fs.mkdirSync(path.join(tmp, "servers", "box"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "servers", "box", "fake-steamcmd.json"), JSON.stringify({ binary: "srcds_run" }));
    expect(mgr.getInstance("box").status.installed).toBe(false);
    const job = mgr.runSteamcmdJob("box", "install");
    expect(job).toMatchObject({ kind: "install", instanceId: "box", status: "running" });
    expect(await statusOf(() => mgr.runSteamcmdJob("box", "update"))).toBe(409);
    const done = await waitJob(job.id);
    expect(done.status).toBe("done");
    expect(done.log.some((l) => l.includes(`+force_install_dir ${path.join(tmp, "servers", "box")} +login anonymous +app_update 232330 +quit`))).toBe(true);
    expect(mgr.getInstance("box").status.installed).toBe(true);
    expect(mgr.listJobs().map((j) => j.id)).toContain(job.id);
  });

  it("validate passes the validate flag", async () => {
    mgr.putInstance("box", base({ game: "cs2" }));
    const done = await waitJob(mgr.runSteamcmdJob("box", "validate").id);
    expect(done.log.some((l) => l.includes("+app_update 730 validate +quit"))).toBe(true);
  });

  it("cs16 retries once (succeeds on the second attempt)", async () => {
    mgr.putInstance("box", base());
    fs.mkdirSync(path.join(tmp, "servers", "box"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "servers", "box", "fake-steamcmd.json"), JSON.stringify({ failTimes: 1 }));
    const done = await waitJob(mgr.runSteamcmdJob("box", "install").id);
    expect(done.status).toBe("done");
    expect(done.log.filter((l) => l.includes("attempt"))).toHaveLength(2);
    expect(done.log.some((l) => l.includes("+app_set_config 90 mod cstrike +app_update 90"))).toBe(true);
  });

  it("reports failure", async () => {
    mgr.putInstance("box", base());
    fs.mkdirSync(path.join(tmp, "servers", "box"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "servers", "box", "fake-steamcmd.json"), JSON.stringify({ failTimes: 5 }));
    const done = await waitJob(mgr.runSteamcmdJob("box", "update").id);
    expect(done.status).toBe("failed");
    expect(done.endedAt).not.toBeNull();
    expect(done.log.some((l) => l.includes("steamcmd failed (code 1"))).toBe(true);
  });

  it("refuses jobs while the server runs, and when SteamCMD is missing", async () => {
    mgr.putInstance("box", base());
    mgr.start("box");
    expect(await statusOf(() => mgr.runSteamcmdJob("box", "update"))).toBe(409);
    await mgr.stop("box");
    const noSteam = make({ steamcmdOverride: null, dataDir: path.join(tmp, "data3") });
    noSteam.putInstance("box", base());
    expect(await statusOf(() => noSteam.runSteamcmdJob("box", "install"))).toBe(409);
    expect(noSteam.info("x").steamcmd).toBeNull();
  });

  it("uses a configured steamcmdPath instead of downloading", async () => {
    const bin = path.join(tmp, "my-steamcmd.sh");
    fs.writeFileSync(bin, "#!/bin/sh\n", { mode: 0o755 });
    const m = make({ steamcmdOverride: null, steamcmdPath: bin, dataDir: path.join(tmp, "data4") });
    expect(m.info("x").steamcmd).toBe(bin);
    const job = m.installSteamcmd();
    await waitFor(() => m.getJob(job.id).status !== "running");
    expect(m.getJob(job.id)).toMatchObject({ kind: "steamcmd", status: "done" });
  });
});

describe("file API", () => {
  it("round-trips config files in the allowed area", () => {
    mgr.putInstance("box", base());
    fs.mkdirSync(path.join(tmp, "servers", "box", "cstrike", "cfg"), { recursive: true });
    expect(mgr.writeFile("box", "cfg/server.cfg", "hostname \"Test\"\nsv_lan 1\n")).toEqual({ path: "cfg/server.cfg", size: 25 });
    expect(mgr.readFile("box", "cfg/server.cfg")).toEqual({ path: "cfg/server.cfg", content: "hostname \"Test\"\nsv_lan 1\n" });
    mgr.writeFile("box", "mapcycle.txt", "de_dust2\nde_inferno\n");
    fs.writeFileSync(path.join(tmp, "servers", "box", "cstrike", "hlds.so.txt.bin"), "x");
    fs.mkdirSync(path.join(tmp, "servers", "box", "cstrike", "cfg", "sub"));
    fs.writeFileSync(path.join(tmp, "servers", "box", "cstrike", "cfg", "evil.so"), "x");
    expect(mgr.listFiles("box", "")).toEqual([
      { name: "cfg", size: 0, dir: true },
      { name: "mapcycle.txt", size: 20, dir: false },
    ]);
    expect(mgr.listFiles("box", "cfg")).toEqual([
      { name: "server.cfg", size: 25, dir: false },
      { name: "sub", size: 0, dir: true },
    ]);
  });

  it("cs2 uses game/csgo", () => {
    mgr.putInstance("box", base({ game: "cs2" }));
    fs.mkdirSync(path.join(tmp, "servers", "box", "game", "csgo", "cfg"), { recursive: true });
    mgr.writeFile("box", "gamemodes_server.txt", "\"GameModes_Server.txt\" {}\n");
    expect(fs.existsSync(path.join(tmp, "servers", "box", "game", "csgo", "gamemodes_server.txt"))).toBe(true);
  });

  it("enforces limits and the allowlist", async () => {
    mgr.putInstance("box", base());
    fs.mkdirSync(path.join(tmp, "servers", "box", "cstrike", "cfg"), { recursive: true });
    expect(await statusOf(() => mgr.writeFile("box", "cfg/big.cfg", "x".repeat(1024 * 1024 + 1)))).toBe(413);
    expect(await statusOf(() => mgr.writeFile("box", "../../escape.cfg", "x"))).toBe(400);
    expect(await statusOf(() => mgr.writeFile("box", "liblist.gam", "x"))).toBe(403);
    expect(await statusOf(() => mgr.writeFile("box", "cfg/x.cfg", "a\0b"))).toBe(400);
    expect(await statusOf(() => mgr.writeFile("box", "cfg/x.cfg", 5))).toBe(400);
    fs.writeFileSync(path.join(tmp, "servers", "box", "cstrike", "cfg", "huge.cfg"), Buffer.alloc(1024 * 1024 + 1, 0x61));
    expect(await statusOf(() => mgr.readFile("box", "cfg/huge.cfg"))).toBe(413);
    fs.writeFileSync(path.join(tmp, "servers", "box", "cstrike", "cfg", "bin.cfg"), Buffer.from([0x61, 0, 0x62]));
    expect(await statusOf(() => mgr.readFile("box", "cfg/bin.cfg"))).toBe(415);
    expect(await statusOf(() => mgr.readFile("box", "cfg/missing.cfg"))).toBe(404);
    fs.writeFileSync(path.join(tmp, "outside.cfg"), "secret");
    fs.symlinkSync(path.join(tmp, "outside.cfg"), path.join(tmp, "servers", "box", "cstrike", "cfg", "link.cfg"));
    expect(await statusOf(() => mgr.readFile("box", "cfg/link.cfg"))).toBe(403);
    expect(await statusOf(() => mgr.writeFile("box", "cfg/link.cfg", "pwned"))).toBe(403);
    expect(fs.readFileSync(path.join(tmp, "outside.cfg"), "utf8")).toBe("secret");
    expect(mgr.listFiles("box", "cfg").map((e) => e.name)).not.toContain("link.cfg");
  });

  it("404s when the game files are not installed", async () => {
    mgr.putInstance("box", base());
    expect(await statusOf(() => mgr.readFile("box", "cfg/server.cfg"))).toBe(404);
  });
});
