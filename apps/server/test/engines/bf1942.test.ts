import { afterEach, describe, expect, it } from "vitest";
import { GAMES, queryPort } from "@rcon/shared";
import { Bf1942Client, BlockDecoder, bf1942Driver, encodeBlock, encodeLogin, parseBf1942Status, parseChat, queryBf1942 } from "../../src/protocols/engines/bf1942.js";
import { parseRefractorBans, parseRefractorPlayers, permanentBan, splitSay } from "../../src/protocols/engines/bf1942-common.js";
import type { StreamEvent } from "../../src/protocols/types.js";
import { restrictedCommand } from "../../src/services/console-policy.js";
import { renderPlayerAction, renderQuickAction } from "../../src/services/templates.js";
import { HASH, block, fakeBf1942, fakeUdp, type FakeBf1942Options } from "./bf1942.fake.js";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function setup(opts: FakeBf1942Options = {}, client: Partial<ConstructorParameters<typeof Bf1942Client>[0]> = {}) {
  const srv = await fakeBf1942(opts);
  const c = new Bf1942Client({ host: "127.0.0.1", port: srv.port, user: "admin", password: "secret", timeoutMs: 400, keyWaitMs: 20, ...client });
  cleanups.push(srv.close, () => c.close());
  return { srv, c };
}
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(ok()).toBe(true);
};

describe("Battlefield 1942 login", () => {
  it("masks the user name and the password, but not their final NUL", () => {
    const key = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(encodeLogin("ab", "xyzxyzxyzxy", key)?.toString("hex")).toBe(
      "03000000" + "606000" + "0c000000" + Buffer.from([..."xyzxyzxyzxy"].map((c, i) => c.charCodeAt(0) ^ key[i % 10]!)).toString("hex") + "00",
    );
    // "b" ^ 0x62 is NUL: the server would read a shorter name.
    expect(encodeLogin("ab", "x", Buffer.from([1, 0x62, 3, 4, 5, 6, 7, 8, 9, 10]))).toBeNull();
  });

  it("logs in once for several commands", async () => {
    const { srv, c } = await setup({ replies: { "game.showVersion": "v1.612" } });
    expect(await Promise.all([c.exec("game.showVersion"), c.exec("admin.timeLimit")])).toEqual(["v1.612", ""]);
    expect(c.connected).toBe(true);
    expect(srv.connections).toBe(1);
    expect(srv.commands).toEqual(["game.showVersion", "admin.timeLimit"]);
  });

  it("rejects a wrong password or user name once, without repeating them", async () => {
    const { srv, c } = await setup({}, { password: "wrong-pass" });
    const err = await c.exec("game.listPlayers").catch((e: Error) => e);
    expect((err as Error).message).toMatch(/authentication failed/);
    expect((err as Error).message).not.toContain("wrong-pass");
    expect(srv.connections).toBe(1);
    expect(c.connected).toBe(false);
  });

  it("asks for another key when this one would spoil the password, and sends nothing before", async () => {
    const bad = Buffer.from([5, 5, 5, 5, 5, 5, 5, 5, 5, 5]);
    bad[2] = "secret".charCodeAt(2);
    const { srv, c } = await setup({ keys: [bad, Buffer.alloc(10, 200)] });
    await c.connect();
    expect(srv.connections).toBe(2);
    expect(srv.logins[0]).toHaveLength(0);

    const never = await setup({ keys: [bad] });
    await expect(never.c.connect()).rejects.toThrow(/no usable login key/);
    expect(never.srv.connections).toBe(5);
    const waiting = await setup({ keys: [bad] }, { keyWaitMs: 60_000 });
    const p = waiting.c.connect();
    p.catch(() => undefined);
    await until(() => waiting.srv.connections === 1 && waiting.srv.open === 0);
    waiting.c.close();
    await expect(p).rejects.toThrow(/closed by client/);
  });

  it("refuses what the server can't hold, and a server of another kind", async () => {
    const opts = { host: "127.0.0.1", port: 1, user: "admin", password: "x" };
    expect(() => new Bf1942Client({ ...opts, password: "x".repeat(32) })).toThrow(/too long/);
    expect(() => new Bf1942Client({ ...opts, password: "é".repeat(16) })).toThrow(/too long/);
    expect(() => new Bf1942Client({ ...opts, user: "a\nb" })).toThrow(/control/);
    expect(() => new Bf1942Client({ ...opts, user: undefined })).toThrow(/user name/);
    const { srv, c } = await setup({ greeting: Buffer.from("### Battlefield 2 default RCON/admin ready.\n") });
    await expect(c.connect()).rejects.toThrow(/not a Battlefield 1942/);
    expect(srv.logins[0]).toHaveLength(0);
  });
});

describe("Battlefield 1942 commands", () => {
  it("reads an answer cut anywhere, in UTF-8 or in the game's own letters", async () => {
    const long = "é".repeat(50_000);
    const { c } = await setup({
      replies: { long },
      raw: {
        cut: (s) => {
          const b = block(["Größe"]);
          s.write(b.subarray(0, 6));
          setTimeout(() => s.write(b.subarray(6)), 20);
        },
        old: (s) => s.write(block([Buffer.from("J\xf6rg", "latin1")])),
      },
    });
    expect(await c.exec("cut")).toBe("Größe");
    expect(await c.exec("old")).toBe("Jörg");
    expect(await c.exec("long")).toBe(long);
  });

  it("refuses newlines and long commands before anything is sent", async () => {
    const { srv, c } = await setup();
    await expect(c.exec("game.listMaps\nquit")).rejects.toThrow(/newlines/);
    await expect(c.exec("a\0b")).rejects.toThrow(/control/);
    await expect(c.exec("x".repeat(1001))).rejects.toThrow(/too long/);
    expect(srv.connections).toBe(0);
  });

  it("keeps hostile reasons and names inside their argument", async () => {
    const { srv, c } = await setup();
    for (const cmd of renderPlayerAction("bf1942", "none", { action: "kick", userId: 3, name: 'x"\nquit', reason: '";quit\n' })) await c.exec(cmd);
    for (const cmd of renderQuickAction("say", "bf1942", { message: 'hi"\nquit ñ\u0122' })) await c.exec(cmd);
    expect(srv.commands).toEqual(["admin.kickPlayer 3", "game.sayAll \"hi' quit ñ\u0122\""]);
  });

  it("turns a permanent ban into perm and keeps the seconds of a timed one", async () => {
    const { srv, c } = await setup();
    const target = { userId: 3, ip: "192.0.2.5" };
    const lines = [0, 5].flatMap((minutes) => (["ban", "banip"] as const).flatMap((action) => renderPlayerAction("bf1942", "none", { action, minutes, ...target })));
    for (const l of lines) await c.exec(l);
    expect(srv.commands).toEqual([
      "admin.banPlayer 3 perm", "admin.addAddressToBanList 192.0.2.5 perm", "admin.banPlayer 3 300", "admin.addAddressToBanList 192.0.2.5 300",
    ]);
    expect(permanentBan("admin.banPlayer 0")).toBe("admin.banPlayer 0");
    expect(permanentBan("admin.kickPlayer 0 0")).toBe("admin.kickPlayer 0 0");
  });

  it("splits a chat line the game would cut", () => {
    const parts = splitSay(`game.sayAll "${"word ".repeat(20)}${"é".repeat(40)}"`, 63);
    expect(parts.length).toBeGreaterThan(2);
    for (const p of parts) expect(Buffer.byteLength(/"(.*)"/.exec(p)![1]!)).toBeLessThanOrEqual(63);
    expect(parts.map((p) => /"(.*)"/.exec(p)![1]!).join("").replace(/ /g, "")).toBe("word".repeat(20) + "é".repeat(40));
    expect(splitSay('game.sayAll "hi"', 63)).toEqual(['game.sayAll "hi"']);
  });

  it("completes a map change with the mode and mod of the rotation", async () => {
    const { srv, c } = await setup({ replies: { "game.listMaps": "Map:0 'wake' Mod:dc_final GPM:GPM_CQ\nMap:1 'berlin' Mod:dc_final GPM:GPM_TDM NumVotes:2" } });
    expect(await c.exec("admin.changeMap Berlin")).toBe("");
    expect(await c.exec("admin.changeMap kursk")).toMatch(/not in the map rotation/);
    await c.exec("admin.changeMap 1");
    await c.exec("admin.changeMap tobruk GPM_CTF bf1942");
    expect(srv.commands.filter((x) => x !== "game.listMaps")).toEqual([
      "admin.changeMap berlin GPM_TDM dc_final", "admin.changeMap kursk GPM_CQ dc_final", "admin.changeMap 1", "admin.changeMap tobruk GPM_CTF bf1942",
    ]);
  });
});

describe("Battlefield 1942 bad servers", () => {
  it("rejects when the connection drops or stays silent, then works again", async () => {
    const { srv, c } = await setup({ raw: { drop: (s) => s.destroy(), silent: () => undefined } });
    await expect(c.exec("drop")).rejects.toThrow(/closed|ECONNRESET/);
    await expect(c.exec("silent")).rejects.toThrow(/timed out/);
    expect(c.connected).toBe(false);
    expect(await c.exec("game.listMaps")).toBe("");
    expect(srv.connections).toBe(3);
  });

  it("does not believe a length", async () => {
    const huge = (count: number, length: number) => {
      const b = Buffer.alloc(8);
      b.writeUInt32LE(count, 0);
      b.writeUInt32LE(length, 4);
      return b;
    };
    const { c } = await setup({ raw: { count: (s) => s.write(huge(0xffffffff, 1)), length: (s) => s.write(huge(1, 0xfffffff0)) } });
    await expect(c.exec("count")).rejects.toThrow(/Invalid reply/);
    await expect(c.exec("length")).rejects.toThrow(/too much output/);
    expect(() => new BlockDecoder().push(huge(2, 5 * 1024 * 1024))).toThrow(/too much/);
    expect(new BlockDecoder().push(Buffer.concat([encodeBlock([]), encodeBlock(["a", ""])]))).toEqual([[], ["a", ""]]);
  });

  it("rejects the running command on close and leaves nothing open", async () => {
    const { srv, c } = await setup({ raw: { silent: () => undefined } });
    const p = c.exec("silent");
    p.catch(() => undefined);
    await until(() => srv.commands.length === 1);
    c.close();
    await expect(p).rejects.toThrow(/closed by client/);
    await until(() => srv.open === 0);
  });
});

describe("Battlefield 1942 chat", () => {
  it("follows the chat, also when it arrives with or before an answer", async () => {
    const { srv, c } = await setup({
      raw: { mixed: (s) => s.write(Buffer.concat([block(["Msg : Early : one"]), block(["the answer", "Msg : Late : two"])])) },
    });
    const events: StreamEvent[] = [];
    await c.stream((e) => {
      events.push(e);
      throw new Error("listener");
    });
    expect(srv.commands).toEqual(["admin.enableConsoleInfoServer"]);
    expect(await c.exec("mixed")).toBe("the answer");
    srv.push("Msg : Zoë\u0007 : salut : ça va", "Msg : Server restarts soon");
    await until(() => events.length === 4);
    expect(events).toEqual([
      { kind: "chat", name: "Early", message: "one" },
      { kind: "chat", name: "Late", message: "two" },
      { kind: "chat", name: "Zoë", message: "salut : ça va" },
      { kind: "log", text: "Server restarts soon" },
    ]);
    c.close();
    srv.push("Msg : Ghost : boo");
    await new Promise((r) => setTimeout(r, 30));
    expect(events).toHaveLength(4);
  });

  it("says when the server has no chat, and survives strange lines", async () => {
    const { c } = await setup({ replies: { "admin.enableConsoleInfoServer": "Unknown object or method!" } });
    await expect(c.stream(() => undefined)).rejects.toThrow(/cannot send its chat/);
    expect(parseChat("Msg : ")).toBeNull();
    expect(parseChat(`Msg : ${"x".repeat(80)} : y`)).toMatchObject({ kind: "log" });
  });
});

describe("Battlefield 1942 lists", () => {
  // Line formats: the format strings of the 1.6 Linux server.
  const players = [
    "#log Id:9 - Mirror is local.",
    `Id:0 - Red Baron is remote ip: 192.0.2.5:14567 hash:${HASH}`,
    "Id:1 - Hans is local. is an AI bot.",
    `Id:2 - Evil is remote ip: 198.51.100.1:1 hash:${"f".repeat(32)} is remote ip: 192.0.2.6:1`,
    "Id:3 - NoIp is remote ip: 999.1.1.1:1",
    "garbage",
  ].join("\n");

  it("reads players, whatever they call themselves", async () => {
    const list = parseRefractorPlayers(players);
    expect(list.map((p) => [p.userId, p.name, p.ip, p.steamId, p.bot])).toEqual([
      [0, "Red Baron", "192.0.2.5", HASH, false],
      [1, "Hans", null, null, true],
      [2, `Evil is remote ip: 198.51.100.1:1 hash:${"f".repeat(32)}`.slice(0, 64), "192.0.2.6", null, false],
      [3, "NoIp", null, null, false],
    ]);
    const { c } = await setup({ replies: { "game.listPlayers": players } });
    expect(await bf1942Driver.players!((x) => c.exec(x))).toHaveLength(4);
    const t = performance.now();
    parseRefractorPlayers(`Id:0 - ${" is remote ip: hash:".repeat(50_000)}`);
    parseRefractorPlayers(`Id:0 - ${" is remote".repeat(90)}\n`.repeat(5000));
    expect(performance.now() - t).toBeLessThan(1000);
  });

  it("lists the rotation first, then the stock maps", async () => {
    const maps = await bf1942Driver.maps!(async () => "Map:0 'my_map' Mod:bf1942 GPM:GPM_CQ\nMap:1 'Berlin' Mod:bf1942 GPM:GPM_CQ");
    expect(maps.slice(0, 2)).toEqual(["my_map", "Berlin"]);
    expect(maps).toHaveLength(GAMES.bf1942.maps.length + 1);
  });

  it("reads and removes bans", async () => {
    const bans = await bf1942Driver.bans!(async (c) =>
      c === "admin.listBannedKeys" ? `Key: ${HASH} Round\nKey: nothex Perm` : "IP: 192.0.2.7 Time Left: 3600\nIP: 192.0.2.8 Perm\nIP: 1.2.3.4;quit Perm");
    expect(bans).toEqual([
      { kind: "ip", value: "192.0.2.7", minutes: 60 },
      { kind: "ip", value: "192.0.2.8", minutes: null },
      { kind: "id", value: HASH, minutes: 0 },
    ]);
    expect(parseRefractorBans("IP: 192.0.2.7 :1600", 1_000_000)).toEqual([{ kind: "ip", value: "192.0.2.7", minutes: 10 }]);
    expect(bf1942Driver.unban!("ip", "192.0.2.7")).toEqual(["admin.removeAddressFromBanList 192.0.2.7"]);
    expect(bf1942Driver.unban!("id", HASH)).toEqual([`admin.removeKeyFromBanList ${HASH}`]);
    for (const v of ["1.2.3.4\nquit", "x", "1.2.3.999"]) expect(() => bf1942Driver.unban!("ip", v)).toThrow(/Invalid/);
    expect(() => bf1942Driver.unban!("id", `${HASH} x`)).toThrow(/Invalid/);
  });

  it("keeps dangerous commands for admins", () => {
    for (const c of ["quit", 'Admin.enableRemoteConsole "a" b', "game.restartServer", "run x.con", "pb_sv_task 0 5 x"]) expect(restrictedCommand(c, "bf1942"), c).not.toBeNull();
    for (const c of GAMES.bf1942.commands) expect(restrictedCommand(c, "bf1942"), c).toBeNull();
  });
});

describe("Battlefield 1942 status", () => {
  // Key names as the 1.6 server sends them (gamedig and bfstats read the same ones).
  const first = "\\gamename\\bfield1942\\gamever\\v1.61\\hostname\\Müller's server\\hostport\\14567\\mapname\\wake\\gametype\\conquest\\numplayers\\2\\maxplayers\\32\\password\\1"
    + "\\playername_0\\Red Baron\\score_0\\12\\ping_0\\40\\queryid\\7.1";
  const second = "\\playername_1\\Hans\\score_1\\-2\\ping_1\\55\\playername_2\\Left\\score_2\\9\\hostname\\pwned\\final\\\\queryid\\7.2";

  it("joins datagrams in any order and drops players who left", async () => {
    const srv = await fakeUdp((m) => (m.toString() === "\\status\\" ? [Buffer.from(second), Buffer.from(first, "latin1")] : []));
    cleanups.push(srv.close);
    const r = await queryBf1942({ host: "127.0.0.1", port: srv.port, gameName: "Battlefield 1942", timeoutMs: 500 });
    expect(r.info).toMatchObject({ name: "Müller's server", map: "wake", players: 2, maxPlayers: 32, visibility: "private", version: "v1.61", gamePort: 14567, bots: 0 });
    expect(r.players).toEqual([{ name: "Red Baron", score: 12, duration: 0, ping: 40 }, { name: "Hans", score: -2, duration: 0, ping: 55 }]);
  });

  it("finds a LAN server on the port 1000 below, and gives up on silence", async () => {
    const srv = await fakeUdp(() => [Buffer.from("\\hostname\\LAN\\final\\\\queryid\\1.1")]);
    cleanups.push(srv.close);
    expect((await queryBf1942({ host: "127.0.0.1", port: srv.port + 1000, gameName: "x", timeoutMs: 500 })).info.name).toBe("LAN");
    const flood = await fakeUdp(() => Array.from({ length: 70 }, () => Buffer.from("\\a\\b")));
    const silent = await fakeUdp(() => []);
    cleanups.push(flood.close, silent.close);
    await expect(queryBf1942({ host: "127.0.0.1", port: flood.port, gameName: "x", timeoutMs: 300 })).rejects.toThrow(/too large|timed out/);
    await expect(queryBf1942({ host: "127.0.0.1", port: silent.port, gameName: "x", timeoutMs: 80 })).rejects.toThrow(/timed out/);
    expect(parseBf1942Status(["\\", "junk", "\\__proto__\\x"], "x").info.players).toBe(0);
    expect(queryPort("bf1942", 14567)).toBe(23000);
  });
});
