import { describe, expect, it } from "vitest";
import type { AgentInstanceConfig } from "@rcon/shared";
import { buildLaunchCommand, buildSteamcmdArgs, resolveExecutable } from "../src/launch.js";
import { LineSplitter, RingBuffer } from "../src/ring.js";

const cfg = (over: Partial<AgentInstanceConfig>): AgentInstanceConfig => ({
  id: "a",
  name: "A",
  game: "cs16",
  port: 27015,
  map: "de_dust2",
  maxPlayers: 20,
  extraArgs: "",
  autoRestart: false,
  ...over,
});

describe("launch command", () => {
  it("cs16 linux / windows", () => {
    expect(buildLaunchCommand(cfg({ extraArgs: "+sv_lan 1" }), "linux")).toEqual({
      command: "./hlds_run",
      args: ["-game", "cstrike", "-console", "-port", "27015", "+maxplayers", "20", "+map", "de_dust2", "+sv_lan", "1"],
    });
    expect(buildLaunchCommand(cfg({}), "win32")).toEqual({
      command: "hlds.exe",
      args: ["-console", "-game", "cstrike", "-port", "27015", "+maxplayers", "20", "+map", "de_dust2"],
    });
  });

  it("cs16 ignores the GSLT", () => {
    expect(buildLaunchCommand(cfg({ gslt: "TOKEN1234" }), "linux").args).not.toContain("+sv_setsteamaccount");
  });

  it("css linux / windows with GSLT", () => {
    expect(buildLaunchCommand(cfg({ game: "css", gslt: "TOKEN1234", map: "de_dust2" }), "linux")).toEqual({
      command: "./srcds_run",
      args: ["-game", "cstrike", "-console", "-usercon", "-port", "27015", "+maxplayers", "20", "+map", "de_dust2", "+sv_setsteamaccount", "TOKEN1234"],
    });
    expect(buildLaunchCommand(cfg({ game: "css" }), "win32")).toEqual({
      command: "srcds.exe",
      args: ["-console", "-game", "cstrike", "-usercon", "-port", "27015", "+maxplayers", "20", "+map", "de_dust2"],
    });
  });

  it("cs2 linux / windows", () => {
    expect(buildLaunchCommand(cfg({ game: "cs2", map: "de_mirage", gslt: "TOKEN1234", extraArgs: "+game_type 0 +game_mode 1" }), "linux")).toEqual({
      command: "game/bin/linuxsteamrt64/cs2",
      args: [
        "-dedicated",
        "-usercon",
        "-port",
        "27015",
        "-maxplayers",
        "20",
        "+map",
        "de_mirage",
        "+sv_setsteamaccount",
        "TOKEN1234",
        "+game_type",
        "0",
        "+game_mode",
        "1",
      ],
    });
    expect(buildLaunchCommand(cfg({ game: "cs2" }), "win32").command).toBe("game\\bin\\win64\\cs2.exe");
  });

  it("macOS uses the linux layout", () => {
    expect(buildLaunchCommand(cfg({ game: "css" }), "darwin").command).toBe("./srcds_run");
  });

  it("rejects unsafe extra args even if the config bypassed the schema", () => {
    expect(() => buildLaunchCommand(cfg({ extraArgs: "+map x; rm -rf /" }), "linux")).toThrow(/extraArgs/);
  });

  it("resolves the executable inside the instance dir", () => {
    expect(resolveExecutable("/srv/servers/a", { command: "./hlds_run", args: [] }, "linux")).toBe("/srv/servers/a/hlds_run");
    expect(resolveExecutable("C:\\servers\\a", { command: "game\\bin\\win64\\cs2.exe", args: [] }, "win32")).toBe("C:\\servers\\a\\game\\bin\\win64\\cs2.exe");
  });
});

describe("SteamCMD args", () => {
  it("cs16 sets the mod config", () => {
    expect(buildSteamcmdArgs("cs16", "/srv/a", false)).toEqual([
      "+force_install_dir",
      "/srv/a",
      "+login",
      "anonymous",
      "+app_set_config",
      "90",
      "mod",
      "cstrike",
      "+app_update",
      "90",
      "+quit",
    ]);
  });
  it("css / cs2 with validate", () => {
    expect(buildSteamcmdArgs("css", "/srv/b", true)).toEqual(["+force_install_dir", "/srv/b", "+login", "anonymous", "+app_update", "232330", "validate", "+quit"]);
    expect(buildSteamcmdArgs("cs2", "/srv/c", false)).toEqual(["+force_install_dir", "/srv/c", "+login", "anonymous", "+app_update", "730", "+quit"]);
  });
});

describe("ring buffer", () => {
  it("keeps the last N lines in order", () => {
    const r = new RingBuffer(3);
    expect(r.tail()).toEqual([]);
    for (const l of ["1", "2", "3", "4", "5"]) r.push(l);
    expect(r.size).toBe(3);
    expect(r.tail()).toEqual(["3", "4", "5"]);
    expect(r.tail(2)).toEqual(["4", "5"]);
    expect(r.tail(0)).toEqual([]);
    expect(r.tail(10)).toEqual(["3", "4", "5"]);
  });

  it("caps at 2000 lines", () => {
    const r = new RingBuffer(2000);
    for (let i = 0; i < 5000; i++) r.push(String(i));
    const t = r.tail();
    expect(t).toHaveLength(2000);
    expect(t[0]).toBe("3000");
    expect(t[1999]).toBe("4999");
  });

  it("rejects a bad capacity", () => {
    expect(() => new RingBuffer(0)).toThrow();
  });

  it("splits lines across chunks and bounds line length", () => {
    const lines: string[] = [];
    const s = new LineSplitter((l) => lines.push(l));
    s.write("hel");
    s.write("lo\r\nwor");
    s.write("ld\nx\ry");
    s.flush();
    expect(lines).toEqual(["hello", "world", "x", "y"]);
    lines.length = 0;
    s.write("z".repeat(10_000));
    expect(lines[0]).toHaveLength(4096);
  });
});
