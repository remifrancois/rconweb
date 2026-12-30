import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HttpError } from "../src/errors.js";
import { checkRelativePath, instanceDir, resolveGamePath } from "../src/paths.js";
import { instanceConfigSchema, splitExtraArgs, assertId } from "../src/validation.js";

const statusOf = (fn: () => unknown): number | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof HttpError ? e.status : -1;
  }
};

describe("lexical path validation", () => {
  it("accepts cfg files and the allowed root files", () => {
    expect(checkRelativePath("cfg/server.cfg", "cs16", "file")).toEqual(["cfg", "server.cfg"]);
    expect(checkRelativePath("cfg/sub/dir/x.ini", "css", "file")).toEqual(["cfg", "sub", "dir", "x.ini"]);
    expect(checkRelativePath("mapcycle.txt", "cs16", "file")).toEqual(["mapcycle.txt"]);
    expect(checkRelativePath("motd.txt", "css", "file")).toEqual(["motd.txt"]);
    expect(checkRelativePath("gamemodes_server.txt", "cs2", "file")).toEqual(["gamemodes_server.txt"]);
    expect(checkRelativePath("./cfg//server.cfg", "cs2", "file")).toEqual(["cfg", "server.cfg"]);
  });

  it("rejects traversal", () => {
    expect(statusOf(() => checkRelativePath("../cfg/server.cfg", "cs16", "file"))).toBe(400);
    expect(statusOf(() => checkRelativePath("cfg/../../../etc/passwd.txt", "cs16", "file"))).toBe(400);
    expect(statusOf(() => checkRelativePath("cfg/..", "cs16", "dir"))).toBe(400);
    expect(statusOf(() => checkRelativePath("cfg\\..\\x.cfg", "cs16", "file"))).toBe(400);
  });

  it("rejects absolute paths and drive letters", () => {
    expect(statusOf(() => checkRelativePath("/etc/passwd", "cs16", "file"))).toBe(400);
    expect(statusOf(() => checkRelativePath("C:/Windows/win.ini", "cs16", "file"))).toBe(400);
    expect(statusOf(() => checkRelativePath("c:x.cfg", "cs16", "file"))).toBe(400);
  });

  it("rejects NUL bytes and non-strings", () => {
    expect(statusOf(() => checkRelativePath("cfg/server.cfg\0.txt", "cs16", "file"))).toBe(400);
    expect(statusOf(() => checkRelativePath(undefined, "cs16", "file"))).toBe(400);
    expect(statusOf(() => checkRelativePath(42, "cs16", "file"))).toBe(400);
  });

  it("rejects paths outside the allowlist and non-text extensions", () => {
    expect(statusOf(() => checkRelativePath("addons/amxmodx/configs/users.ini", "cs16", "file"))).toBe(403);
    expect(statusOf(() => checkRelativePath("server.cfg", "cs16", "file"))).toBe(403);
    expect(statusOf(() => checkRelativePath("gamemodes_server.txt", "cs16", "file"))).toBe(403);
    expect(statusOf(() => checkRelativePath("mapcycle.txt", "cs2", "file"))).toBe(403);
    expect(statusOf(() => checkRelativePath("cfg/evil.so", "cs16", "file"))).toBe(403);
    expect(statusOf(() => checkRelativePath("cfg/server.cfg.sh", "cs2", "file"))).toBe(403);
    expect(statusOf(() => checkRelativePath("maps", "cs16", "dir"))).toBe(403);
    expect(statusOf(() => checkRelativePath("cfg", "cs16", "file"))).toBe(403);
  });
});

describe("filesystem path resolution", () => {
  let tmp: string;
  let game: string;
  let outside: string;

  beforeAll(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "rcon-agent-paths-")));
    game = path.join(tmp, "inst", "cstrike");
    outside = path.join(tmp, "outside");
    fs.mkdirSync(path.join(game, "cfg"), { recursive: true });
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(game, "cfg", "server.cfg"), "hostname x\n");
    fs.writeFileSync(path.join(outside, "secret.cfg"), "secret\n");
    fs.writeFileSync(path.join(game, "liblist.txt"), "x\n");
    fs.symlinkSync(path.join(outside, "secret.cfg"), path.join(game, "cfg", "link.cfg"));
    fs.symlinkSync(outside, path.join(game, "cfg", "linkdir"));
    fs.symlinkSync(path.join(outside, "not-there-yet.cfg"), path.join(game, "cfg", "dangling.cfg"));
    fs.symlinkSync(path.join(game, "liblist.txt"), path.join(game, "cfg", "inside-but-not-allowed.txt"));
    fs.symlinkSync(path.join(game, "cfg", "server.cfg"), path.join(game, "cfg", "alias.cfg"));
  });
  afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it("resolves allowed files", () => {
    const r = resolveGamePath(game, "cs16", "cfg/server.cfg", "file");
    expect(r).toEqual({ rel: "cfg/server.cfg", abs: path.join(game, "cfg", "server.cfg"), exists: true });
    const n = resolveGamePath(game, "cs16", "cfg/new.cfg", "file");
    expect(n.exists).toBe(false);
  });

  it("follows symlinks that stay inside the allowed area", () => {
    expect(resolveGamePath(game, "cs16", "cfg/alias.cfg", "file").abs).toBe(path.join(game, "cfg", "server.cfg"));
  });

  it("rejects symlinks escaping the game dir or the allowlist", () => {
    expect(statusOf(() => resolveGamePath(game, "cs16", "cfg/link.cfg", "file"))).toBe(403);
    expect(statusOf(() => resolveGamePath(game, "cs16", "cfg/linkdir/secret.cfg", "file"))).toBe(403);
    expect(statusOf(() => resolveGamePath(game, "cs16", "cfg/linkdir/new.cfg", "file"))).toBe(403);
    expect(statusOf(() => resolveGamePath(game, "cs16", "cfg/linkdir", "dir"))).toBe(403);
    expect(statusOf(() => resolveGamePath(game, "cs16", "cfg/inside-but-not-allowed.txt", "file"))).toBe(403);
  });

  it("rejects a dangling symlink, which a write would follow", () => {
    expect(statusOf(() => resolveGamePath(game, "cs16", "cfg/dangling.cfg", "file"))).toBe(403);
  });

  it("404s when the parent dir doesn't exist", () => {
    expect(statusOf(() => resolveGamePath(game, "cs16", "cfg/nope/x.cfg", "file"))).toBe(404);
  });

  it("instance dirs are direct children of the root", () => {
    expect(instanceDir(tmp, "abc")).toBe(path.join(tmp, "abc"));
    expect(statusOf(() => instanceDir(tmp, ".."))).toBe(400);
  });
});

describe("ids and launch arguments", () => {
  it("validates ids", () => {
    expect(assertId("lan-box-1")).toBe("lan-box-1");
    for (const bad of ["", "A", "a/b", "a.b", "..", "x".repeat(33), "a b"]) expect(statusOf(() => assertId(bad))).toBe(400);
  });

  it("accepts ordinary extra args", () => {
    expect(splitExtraArgs("  +sv_lan 1 -tickrate 128  +exec \"server.cfg\" +host_workshop_map=123,456 -ip 10.0.0.5:27015 ")).toEqual([
      "+sv_lan",
      "1",
      "-tickrate",
      "128",
      "+exec",
      '"server.cfg"',
      "+host_workshop_map=123,456",
      "-ip",
      "10.0.0.5:27015",
    ]);
    expect(splitExtraArgs("")).toEqual([]);
  });

  it.each([";", "&&", "`id`", "$(id)", "|", ">out", "<in", "a'b", "${HOME}", "x\\y", "*", "~", "!"])("rejects %s", (bad) => {
    expect(statusOf(() => splitExtraArgs(`+sv_lan 1 ${bad}`))).toBe(400);
    expect(statusOf(() => splitExtraArgs(`+sv_lan${bad}1`))).toBe(400);
  });

  const base = { id: "a", name: "A", game: "cs16", port: 27015, map: "de_dust2", maxPlayers: 16, extraArgs: "", autoRestart: true };

  it("schema validates the instance config", () => {
    expect(instanceConfigSchema.safeParse(base).success).toBe(true);
    const bad: Record<string, unknown>[] = [
      { port: 80 },
      { port: 70000 },
      { maxPlayers: 0 },
      { maxPlayers: 65 },
      { map: "de_dust2;rm" },
      { map: "../x" },
      { name: "x".repeat(65) },
      { name: "a\nb" },
      { extraArgs: "+map de_dust2 && reboot" },
      { extraArgs: "$(reboot)" },
      { gslt: "abc;def" },
      { game: "csgo" },
      { extra: 1 },
    ];
    for (const b of bad) expect(instanceConfigSchema.safeParse({ ...base, ...b }).success, JSON.stringify(b)).toBe(false);
    expect(instanceConfigSchema.safeParse({ ...base, gslt: "***" }).success).toBe(true);
    expect(instanceConfigSchema.safeParse({ ...base, gslt: "ABCDEF0123456789ABCDEF0123456789" }).success).toBe(true);
  });
});
