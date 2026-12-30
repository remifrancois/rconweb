import type net from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GAMES, queryPort } from "@rcon/shared";
import { Bf2Client, bf2Driver, parseBf2Status, parseBf2ccPlayers, parseChatBuffer, queryBf2, withExec } from "../../src/protocols/engines/bf2.js";
import type { StreamEvent } from "../../src/protocols/types.js";
import { restrictedCommand } from "../../src/services/console-policy.js";
import { renderPlayerAction, renderQuickAction } from "../../src/services/templates.js";
import { HASH, fakeUdp } from "./bf1942.fake.js";
import { fakeBf2, type FakeBf2Options } from "./bf2.fake.js";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function setup(opts: FakeBf2Options = {}, client: Partial<ConstructorParameters<typeof Bf2Client>[0]> = {}) {
  const srv = await fakeBf2(opts);
  const c = new Bf2Client({ host: "127.0.0.1", port: srv.port, password: "secret", timeoutMs: 400, pollMs: 15, ...client });
  cleanups.push(srv.close, () => c.close());
  return { srv, c, exec: (x: string) => c.exec(x) };
}
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(ok()).toBe(true);
};

describe("Battlefield 2 login", () => {
  it("sends the md5 of seed and password, never the password", async () => {
    const { srv, c } = await setup({ replies: { users: "User 1\n" } });
    expect(await Promise.all([c.exec("users"), c.exec("exec sv.serverName")])).toEqual(["User 1\n", ""]);
    expect(srv.received[0]).toMatch(/^login [0-9a-f]{32}\n$/);
    expect(srv.received.join("")).not.toContain("secret");
    expect(srv.received[1]).toBe("\x02users\n");
    expect(srv.connections).toBe(1);
  });

  it("rejects a wrong password once", async () => {
    const { srv, c } = await setup({}, { password: "wrong-pass" });
    const err = (await c.exec("users").catch((e: Error) => e)) as Error;
    expect(err.message).toMatch(/authentication failed/);
    expect(err.message).not.toContain("wrong-pass");
    expect(srv.connections).toBe(1);
    expect(() => new Bf2Client({ host: "h", port: 1, password: "a\nb" })).toThrow(/control/);
  });

  it("gives up on a server that isn't one", async () => {
    const silent = await setup({ greeting: "hello\n" }, { timeoutMs: 80 });
    await expect(silent.c.connect()).rejects.toThrow(/timed out/);
    const noisy = await setup({ greeting: "x".repeat(10_000) });
    await expect(noisy.c.connect()).rejects.toThrow(/not a Battlefield 2/);
    await until(() => noisy.srv.open === 0);
  });
});

describe("Battlefield 2 commands", () => {
  it("adds exec to console commands only", () => {
    expect(withExec("admin.listPlayers")).toBe("exec admin.listPlayers");
    expect(withExec("exec admin.listPlayers")).toBe("exec admin.listPlayers");
    expect(withExec("pb_sv_plist")).toBe("exec pb_sv_plist");
    expect(withExec("bf2cc check")).toBe("bf2cc check");
    expect(withExec("users")).toBe("users");
  });

  it("reads long answers up to 0x04, in UTF-8 or in the game's own letters", async () => {
    const long = "é".repeat(200_000);
    const { c } = await setup({ replies: { long }, raw: { old: (s) => { s.write(Buffer.from("J\xf6", "latin1")); setTimeout(() => s.write("rg\x04"), 15); } } });
    expect(await c.exec("long")).toBe(long);
    expect(await c.exec("old")).toBe("Jörg");
  });

  it("does not take a late or extra piece for the next answer", async () => {
    const { srv, c } = await setup({ replies: { next: "right" }, raw: { twice: (s) => s.write("one\x04two\x04") } });
    expect(await c.exec("twice")).toBe("one");
    const { socket } = c as unknown as { socket: net.Socket };
    const before = socket.bytesRead;
    srv.write("status\x04");
    await vi.waitFor(() => expect(socket.bytesRead).toBe(before + 7));
    expect(await c.exec("next")).toBe("right");
  });

  it("keeps hostile names, reasons and messages inside their argument", async () => {
    const { srv, c } = await setup();
    await expect(c.exec("users\nexec quit")).rejects.toThrow(/newlines/);
    await expect(c.exec("a\x04b")).rejects.toThrow(/control/);
    await expect(c.exec("x".repeat(1001))).rejects.toThrow(/too long/);
    expect(srv.connections).toBe(0);
    for (const cmd of renderPlayerAction("bf2", "none", { action: "kick", userId: 3, name: 'x"\nquit', reason: '";\nexec quit' })) await c.exec(cmd);
    for (const cmd of renderQuickAction("say", "bf2", { message: 'hi"\nexec quit \u010a' })) await c.exec(cmd);
    expect(srv.commands).toEqual(["exec admin.kickPlayer 3", "exec game.sayAll \"hi' exec quit \u010a\""]);
    await c.exec(`exec game.sayAll "${"é".repeat(190)}"`);
    expect(srv.commands.slice(2)).toEqual([`exec game.sayAll "${"é".repeat(100)}"`, `exec game.sayAll "${"é".repeat(90)}"`]);
  });

  it("turns a permanent ban into perm and keeps the seconds of a timed one", async () => {
    const { srv, c } = await setup();
    for (const minutes of [0, 5]) {
      for (const action of ["ban", "banip"] as const) for (const l of renderPlayerAction("bf2", "none", { action, minutes, userId: 3, ip: "192.0.2.5" })) await c.exec(l);
    }
    expect(srv.commands).toEqual([
      "exec admin.banPlayer 3 perm", "exec admin.addAddressToBanList 192.0.2.5 perm", "exec admin.banPlayer 3 300", "exec admin.addAddressToBanList 192.0.2.5 300",
    ]);
  });

  const rotation = '0: "strike_at_karkand" gpm_cq 16\n1: "gulf_of_oman" gpm_cq 64\n2: "strike_at_karkand" gpm_cq 64\n';
  it("changes the map through the rotation", async () => {
    const { srv, exec } = await setup({ replies: { "exec mapList.list": rotation, "exec admin.nextLevel": "1\n" } });
    expect(await bf2Driver.maps!(exec)).toEqual(["strike_at_karkand", "gulf_of_oman"]);
    srv.commands.length = 0;
    for (const cmd of renderQuickAction("changelevel", "bf2", { map: "Gulf_of_Oman" })) await exec(cmd);
    expect(srv.commands).toEqual(["exec mapList.list", "exec admin.nextLevel 1", "exec admin.nextLevel", "exec admin.runNextLevel"]);
    // The server answers 1: the first map was not taken.
    await expect(exec("admin.runLevel strike_at_karkand")).rejects.toThrow(/did not accept/);
    await expect(exec("admin.runLevel wake_island_2007")).rejects.toThrow(/not in the server's map list/);
    expect(srv.commands.filter((x) => x === "exec admin.runNextLevel")).toHaveLength(1);
  });

  it("rejects when the connection drops, stays silent or floods, then works again", async () => {
    const { srv, c } = await setup({
      raw: {
        drop: (s) => { s.write("half"); s.destroy(); },
        silent: () => undefined,
        flood: (s) => { s.write(Buffer.alloc(5 * 1024 * 1024, 65)); },
      },
    });
    await expect(c.exec("drop")).rejects.toThrow(/closed|ECONNRESET/);
    await expect(c.exec("silent")).rejects.toThrow(/timed out/);
    await expect(c.exec("flood")).rejects.toThrow(/too much output/);
    expect(await c.exec("exec sv.serverName")).toBe("");
    const p = c.exec("silent");
    p.catch(() => undefined);
    await until(() => srv.commands.filter((x) => x === "silent").length === 2);
    c.close();
    await expect(p).rejects.toThrow(/closed by client/);
    await until(() => srv.open === 0);
  });
});

/** A row of `bf2cc pl` with the 46 fields ModManager writes. */
const row = (over: Record<number, string | number>) => Array.from({ length: 46 }, (_, i) => String(over[i] ?? 0)).join("\t");

describe("Battlefield 2 players and bans", () => {
  const rows = [
    row({ 0: 0, 1: " Bob", 3: 42, 18: "192.0.2.5", 37: 17, 42: HASH }),
    row({ 0: 1, 1: "Sgt Bot", 7: 1, 18: "127.0.0.1", 42: "Bot - No Hash" }),
    row({ 0: 2, 1: "Tab\tName" }) + "\tx\tx\tx",
  ].join("\r");

  it("uses ModManager's list when the server has it", async () => {
    const { srv, exec } = await setup({ modManager: true, replies: { "bf2cc pl": `${rows}\r\n` } });
    const list = await bf2Driver.players!(exec);
    expect(list.map((p) => [p.userId, p.name, p.ping, p.score, p.ip, p.steamId, p.bot])).toEqual([
      [0, "Bob", 42, 17, "192.0.2.5", HASH, false],
      [1, "Sgt Bot", 0, 0, "127.0.0.1", null, true],
    ]);
    expect(srv.commands).toEqual(["bf2cc pl"]);
    expect(parseBf2ccPlayers("\n")).toEqual([]);
    expect(parseBf2ccPlayers("rcon: access denied\n")).toBeNull();
  });

  it("falls back to the stock list", async () => {
    // Format of admin.listPlayers as ModManager's own parser reads it: the hash is on a second line.
    const stock = `Id:  0 - Bob is remote ip: 192.0.2.5:16567\n CD-key hash: ${HASH}\nId: 12 - A is remote ip: 1.1.1.1:1 is remote ip: 192.0.2.6:2\n`;
    const { srv, exec } = await setup({ replies: { "exec admin.listPlayers": stock } });
    const list = await bf2Driver.players!(exec);
    expect(list.map((p) => [p.userId, p.name, p.ip, p.steamId])).toEqual([[0, "Bob", "192.0.2.5", HASH], [12, "A is remote ip: 1.1.1.1:1", "192.0.2.6", null]]);
    expect(srv.commands).toEqual(["bf2cc pl", "exec admin.listPlayers"]);
  });

  it("reads and removes bans", async () => {
    const { exec } = await setup({ replies: { "exec admin.listBannedAddresses": "IP: 192.0.2.7 Perm\n", "exec admin.listBannedKeys": `Key: ${HASH} 120\n` } });
    expect(await bf2Driver.bans!(exec)).toEqual([{ kind: "ip", value: "192.0.2.7", minutes: null }, { kind: "id", value: HASH, minutes: 2 }]);
    expect(bf2Driver.unban!("ip", "192.0.2.7")).toEqual(["exec admin.removeAddressFromBanList 192.0.2.7"]);
    expect(bf2Driver.unban!("id", HASH)).toEqual([`exec admin.removeKeyFromBanList ${HASH}`]);
    expect(() => bf2Driver.unban!("id", "x\nexec quit")).toThrow(/Invalid/);
  });

  it("keeps dangerous commands for admins", () => {
    for (const c of ["quit", "exec quit", 'exec  "quit"', "login x", "mm loadModule x", "exec sv.adminScript x", "iga addAdmin x all"]) expect(restrictedCommand(c, "bf2"), c).not.toBeNull();
    for (const c of GAMES.bf2.commands) expect(restrictedCommand(c, "bf2"), c).toBeNull();
  });
});

describe("Battlefield 2 chat", () => {
  it("reads ModManager's chat buffer until the connection closes", async () => {
    const { srv, c } = await setup({
      modManager: true,
      replies: {
        "bf2cc clientchatbuffer": [
          "3\tBob\t2\tGlobal\t[21:04:05]\thello all\r\r4\tZoë\t1\tTeam\t[21:04:06]\tHUD_TEXT_CHAT_TEAM*\u00a71DEAD\u00a70*go\ta\r\n",
          "\n", "-1\tAdmin\tNone\tServerMessage\t[21:04:09]\tpanel says hi\r\n", "\n",
        ],
      },
    });
    const events: StreamEvent[] = [];
    await c.stream((e) => {
      events.push(e);
      throw new Error("listener");
    });
    await c.stream((e) => events.push(e));
    await until(() => events.length === 3);
    expect(events).toEqual([
      { kind: "chat", name: "Bob", message: "hello all", teamOnly: false },
      { kind: "chat", name: "Zoë", message: "go a", teamOnly: true },
      { kind: "chat", name: "Admin", message: "panel says hi", teamOnly: false },
    ]);
    expect(srv.commands.filter((x) => x === "bf2cc check")).toHaveLength(1);
    c.close();
    const seen = srv.commands.length;
    await new Promise((r) => setTimeout(r, 60));
    expect(srv.commands.length).toBeLessThanOrEqual(seen + 1);
    expect(srv.connections).toBe(1);
    expect(srv.open).toBe(0);
  });

  it("explains that the stock console has no chat, and skips broken entries", async () => {
    const { c } = await setup();
    await expect(c.stream(() => undefined)).rejects.toThrow(/ModManager/);
    expect(parseChatBuffer("\n")).toEqual([]);
    expect(parseChatBuffer("junk\rx\ty\tz\t\t\t\r-1\tJoe\tAdmin\tAdmin\t[12-30 21:04] psst\r\n")).toEqual([{ kind: "chat", name: "Joe", message: "psst", teamOnly: false }]);
  });
});

describe("Battlefield 2 status", () => {
  const Z = "\0";
  const info = ["hostname", "Zoë's server", "gamename", "battlefield2", "gamever", "1.5.3153-802.0", "mapname", "Gulf of Oman", "gametype", "gpm_cq", "gamevariant", "bf2",
    "numplayers", "3", "maxplayers", "64", "password", "0", "hostport", "16567"].join(Z);
  // Layout as gamedig and bfadmin read it: number, section, fields; the second datagram repeats a cut value at its offset.
  const first = Buffer.from(`\x00\x00${info}${Z}${Z}\x01player_${Z}\x00 Bob${Z}Ann${Z}Bo`, "utf8");
  const second = Buffer.concat([
    Buffer.from([0x81, 0x01]),
    Buffer.from(`player_${Z}\x02Bot3${Z}${Z}score_${Z}\x0017${Z}-2${Z}5${Z}${Z}ping_${Z}\x0040${Z}55${Z}0${Z}${Z}AIBot_${Z}\x000${Z}0${Z}1${Z}${Z}${Z}\x02team_t${Z}\x00MEC${Z}US${Z}${Z}${Z}`, "utf8"),
  ]);
  const wrap = (req: Buffer, body: Buffer) => Buffer.concat([Buffer.from([0]), req.subarray(3, 7), Buffer.from("splitnum\0"), body]);

  it("joins datagrams in any order and ignores answers to someone else", async () => {
    const srv = await fakeUdp((req) => {
      if (req.length !== 11 || req.subarray(0, 3).toString("hex") !== "fefd00" || req.subarray(7).toString("hex") !== "ffffff01") return [];
      const other = Buffer.from(req);
      other[4] = other[4]! ^ 1;
      return [wrap(other, first), Buffer.from("x"), wrap(req, second), wrap(req, first)];
    });
    cleanups.push(srv.close);
    const r = await queryBf2({ host: "127.0.0.1", port: srv.port, gameName: "Battlefield 2", timeoutMs: 500 });
    expect(r.info).toMatchObject({ name: "Zoë's server", map: "Gulf of Oman", players: 3, maxPlayers: 64, bots: 1, visibility: "public", version: "1.5.3153-802.0", gamePort: 16567, folder: "bf2" });
    expect(r.players).toEqual([
      { name: "Bob", score: 17, duration: 0, ping: 40 },
      { name: "Ann", score: -2, duration: 0, ping: 55 },
      { name: "Bot3", score: 5, duration: 0, ping: 0 },
    ]);
  });

  it("survives broken answers", async () => {
    for (const b of [Buffer.alloc(0), Buffer.from([0]), Buffer.from([0, 65]), Buffer.from("\x00a\0b\0\0\x01player_"), Buffer.from("\x00\x01player_\0\xffa\0", "latin1"), Buffer.alloc(1400, 1)]) {
      expect(parseBf2Status([b], "x").info.maxPlayers).toBe(0);
    }
    const many = await fakeUdp((req) => [wrap(req, Buffer.from([0x7f, 0, 65]))]);
    const silent = await fakeUdp(() => []);
    cleanups.push(many.close, silent.close);
    await expect(queryBf2({ host: "127.0.0.1", port: many.port, gameName: "x", timeoutMs: 300 })).rejects.toThrow(/too large/);
    await expect(queryBf2({ host: "127.0.0.1", port: silent.port, gameName: "x", timeoutMs: 80 })).rejects.toThrow(/timed out/);
    expect(queryPort("bf2", 16567)).toBe(29900);
  });
});
