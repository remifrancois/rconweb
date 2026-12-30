import { afterEach, describe, expect, it, vi } from "vitest";
import { GAMES, type GameId } from "@rcon/shared";
import { FrostbiteDecoder, MAX_RECEIVED, encodeFrostbite, formatReply, parseReply, quoteWord, splitWords } from "../../src/protocols/engines/frostbite-wire.js";
import { FrostbiteClient, eventToStream, frostbiteDriver, parseBanPage, parsePlayerBlock, parseServerInfo, queryFrostbite } from "../../src/protocols/engines/frostbite.js";
import type { StreamEvent } from "../../src/protocols/types.js";
import { restrictedCommand } from "../../src/services/console-policy.js";
import { renderPlayerAction, renderQuickAction } from "../../src/services/templates.js";
import { fakeFrostbite, rawPacket, type FakeFrostbiteOptions } from "./frostbite.fake.js";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function setup(opts: FakeFrostbiteOptions = {}, password = "secret", timeoutMs = 1000) {
  const srv = await fakeFrostbite(opts);
  const client = new FrostbiteClient({ host: "127.0.0.1", port: srv.port, password, timeoutMs });
  cleanups.push(srv.close, () => client.close());
  const sent = () => srv.received.filter((w) => w[0] !== "login.hashed");
  return { srv, client, sent, exec: (c: string) => client.exec(c) };
}

const GUID = "EA_0123456789ABCDEF0123456789ABCDEF";
const GAMES3: GameId[] = ["bfbc2", "bf3", "bf4"];

describe("Frostbite packets", () => {
  // Built by hand from the "Packet format" chapter: header, then length, bytes and NUL for each word.
  it("encodes and decodes the documented layout", () => {
    const p = encodeFrostbite({ fromServer: false, response: false, sequence: 5, words: ["AB", "C"] });
    expect(p.toString("hex")).toBe("05000000" + "19000000" + "02000000" + "02000000" + "414200" + "01000000" + "4300");
    expect(new FrostbiteDecoder().push(p)).toEqual([{ fromServer: false, response: false, sequence: 5, words: ["AB", "C"] }]);
    expect(encodeFrostbite({ fromServer: true, response: true, sequence: 1, words: ["OK"] }).readUInt32LE(0)).toBe(0xc0000001);
  });

  it("joins packets cut anywhere and splits packets sent together", () => {
    const d = new FrostbiteDecoder();
    const two = Buffer.concat([rawPacket(1, ["Ünï", ""]), rawPacket(2, ["b"])]);
    const got = [...two].flatMap((_, i) => d.push(two.subarray(i, i + 1)));
    expect(got.map((p) => p.words)).toEqual([["Ünï", ""], ["b"]]);
    expect(new FrostbiteDecoder().push(two)).toHaveLength(2);
  });

  it("refuses lying lengths without waiting for the data", () => {
    const bad = (at: number, value: number) => {
      const p = rawPacket(1, ["OK", "x"]);
      p.writeUInt32LE(value, at);
      return () => new FrostbiteDecoder().push(p);
    };
    expect(bad(4, MAX_RECEIVED + 1)).toThrow(/bad size/);
    expect(bad(4, 0xffffffff)).toThrow(/bad size/);
    expect(bad(4, 3)).toThrow(/bad size/);
    expect(bad(8, 0xffffffff)).toThrow(/word count/);
    expect(bad(8, 3)).toThrow(/word count|cut word/);
    expect(bad(12, 0xffffffff)).toThrow(/word length/);
    expect(bad(12, 1)).toThrow(/word length/);
  });

  it("refuses commands that don't fit and NUL characters", () => {
    expect(() => encodeFrostbite({ fromServer: false, response: false, sequence: 0, words: ["x".repeat(17_000)] })).toThrow(/too long/);
    expect(() => encodeFrostbite({ fromServer: false, response: false, sequence: 0, words: ["a\0b"] })).toThrow(/NUL/);
  });
});

describe("Frostbite console line", () => {
  it("splits words with quotes", () => {
    expect(splitWords('admin.say "Hello  world" all')).toEqual(["admin.say", "Hello  world", "all"]);
    expect(splitWords('  vars.gamePassword\t"" ')).toEqual(["vars.gamePassword", ""]);
    expect(splitWords(`a"b c"d it's`)).toEqual(["ab cd", "it's"]);
    expect(() => splitWords('admin.say "oops')).toThrow(/closing/);
    for (const c of ["\n", "\r", "\0"]) expect(() => splitWords(`version${c}x`)).toThrow(/newlines/);
  });

  it("treats a backslash as text, so it can't swallow a quote", () => {
    expect(splitWords('admin.kickPlayer "a\\" "b"')).toEqual(["admin.kickPlayer", "a\\", "b"]);
  });

  it("can't be used to get around the operator rules", () => {
    for (const line of ['"admin.password" x', 'admin."password" x', "ADMIN.PASSWORD x", '"" admin.password', "admin.password\tx", "admin.shutDown", 'gameAdmin."add" x']) {
      expect(restrictedCommand(line, "bf4"), line).not.toBeNull();
    }
    expect(restrictedCommand('vars."adminPassword" x', "bfbc2")).not.toBeNull();
    expect(restrictedCommand("admin.runScript a.txt", "bfbc2")).not.toBeNull();
    expect(restrictedCommand('admin.say "hello" all', "bf4")).toBeNull();
  });

  it("prints replies so they can be read back word for word", () => {
    const words = ["", "a b", 'q"uote', "back\\slash", "new\nline", "\\u0041", "é", "plain", "x\u00a0y"];
    expect(parseReply(words.map(quoteWord).join(" "))).toEqual(words);
    expect(parseReply(formatReply("x", words))).toEqual(words);
    expect(formatReply("x", [])).toBe("OK");
    expect(formatReply("mapList.list", ["2", "3", "A", "m", "1", "B", "m", "2"])).toBe("2 3\nA m 1\nB m 2");
  });
});

describe("Frostbite login", () => {
  it("logs in with the salted hash, once, and never sends the password", async () => {
    const { srv, client, exec } = await setup();
    await expect(Promise.all([exec("version"), exec("version")])).resolves.toEqual(["BF4 926998", "BF4 926998"]);
    expect(client.connected).toBe(true);
    expect(srv.connections).toBe(1);
    expect(srv.received.filter((w) => w[0] === "login.hashed")).toHaveLength(2);
    expect(JSON.stringify(srv.received)).not.toContain("secret");
  });

  it("reports a wrong password and never tries it again", async () => {
    const { srv, client, exec } = await setup({}, "wrong-pw");
    const results = await Promise.allSettled([exec("version"), exec("version"), client.connect()]);
    for (const r of results) {
      expect(r.status).toBe("rejected");
      expect(String((r as PromiseRejectedResult).reason)).toMatch(/authentication failed/);
      expect(String((r as PromiseRejectedResult).reason)).not.toContain("wrong-pw");
    }
    expect(srv.connections).toBe(1);
    expect(srv.received).toHaveLength(2);
  });

  it("explains a server without a password, and one that can't hash", async () => {
    await expect((await setup({ password: "" })).exec("version")).rejects.toThrow(/authentication failed.*no admin password/);
    const old = await setup({ answer: (w) => (w[0] === "login.hashed" ? ["UnknownCommand"] : undefined) });
    await expect(old.exec("version")).rejects.toThrow(/hashed login/);
    expect(old.srv.received).toEqual([["login.hashed"]]);
    expect(() => new FrostbiteClient({ host: "h", port: 1, password: "a\nb" })).toThrow(/control characters/);
  });
});

describe("Frostbite commands", () => {
  it("returns long replies that arrive in pieces", async () => {
    const players = Array.from({ length: 64 }, (_, i) => ({ name: `Soldier ${i}`, guid: GUID, score: i }));
    const { exec } = await setup({ players, chunk: 700 });
    expect(await frostbiteDriver.players!(exec)).toHaveLength(64);
    expect(await exec("admin.help")).toBe("admin.help\nadmin.say\nbanList.add\nbanList.list\nvars.serverName");
  });

  it("sends text as UTF-8 words", async () => {
    const { exec, sent } = await setup();
    // U+0122 and U+010A end in the bytes of a quote and a newline when cut to latin1.
    expect(await exec('admin.say "Été Ģ Ċ 雪" all')).toBe("OK");
    expect(sent()).toEqual([["admin.say", "Été Ģ Ċ 雪", "all"]]);
  });

  it("rejects with the server's error and keeps working", async () => {
    const { exec, srv } = await setup();
    await expect(exec("nope.nope")).rejects.toThrow(/UnknownCommand/);
    await expect(exec('admin.kickPlayer "Ghost"')).rejects.toThrow(/PlayerNotFound: no player/);
    expect(await exec("version")).toBe("BF4 926998");
    expect(srv.connections).toBe(1);
  });

  it("keeps the session commands and the admin password to itself", async () => {
    const { exec, srv } = await setup();
    for (const c of ["logout", "quit", 'login."plainText" x', "admin.eventsEnabled false", "EventsEnabled false"]) await expect(exec(c), c).rejects.toThrow(/panel handles/);
    expect(await exec("admin.password")).toMatch(/does not show/);
    await expect(exec("  ")).rejects.toThrow(/Empty/);
    expect(srv.connections).toBe(0);
  });

  it("survives a dropped connection and connects again", async () => {
    let drop = true;
    const { exec, srv, client } = await setup({ answer: (w) => (drop && w[0] === "admin.help" ? "drop" : undefined) });
    await expect(exec("admin.help")).rejects.toThrow(/closed|ECONNRESET/);
    expect(client.connected).toBe(false);
    drop = false;
    expect(await exec("version")).toContain("BF4");
    expect(srv.connections).toBe(2);
  });

  it("gives up on silence, malformed and empty replies", async () => {
    const silent = await setup({ answer: (w) => (w[0] === "admin.help" ? "silent" : undefined) }, "secret", 80);
    await expect(silent.exec("admin.help")).rejects.toThrow(/timed out/);
    const huge = Buffer.alloc(12);
    huge.writeUInt32LE(0x7fffffff, 4);
    const bad = await setup({ answer: (w) => (w[0] === "admin.help" ? huge : undefined) });
    await expect(bad.exec("admin.help")).rejects.toThrow(/Malformed/);
    const empty = await setup({ answer: (w) => (w[0] === "admin.help" ? [] : undefined) });
    await expect(empty.exec("admin.help")).rejects.toThrow(/no words/);
  });

  it("closes for good, with a command waiting", async () => {
    const { exec, srv, client } = await setup({ answer: (w) => (w[0] === "admin.help" ? "silent" : undefined) });
    await exec("version");
    const waiting = expect(exec("admin.help")).rejects.toThrow(/closed/);
    const queued = expect(exec("version")).rejects.toThrow(/closed/);
    await vi.waitFor(() => expect(srv.received.at(-1)).toEqual(["admin.help"]));
    client.close();
    await Promise.all([waiting, queued]);
    await vi.waitFor(() => expect(srv.open).toBe(0));
    expect(client.connected).toBe(false);
    expect(srv.connections).toBe(1);
  });
});

describe("Frostbite player actions", () => {
  const name = 'Evil" "x\\';
  const reason = 'bye" all; admin.password x\nquit \\';

  it("keeps a hostile name and reason inside their words", async () => {
    for (const game of GAMES3) {
      const { exec, sent } = await setup({ players: [{ name: "Evil' 'x\\", guid: GUID }] });
      for (const c of renderPlayerAction(game, "none", { action: "kick", name, reason })) await exec(c);
      for (const c of renderPlayerAction(game, "none", { action: "psay", name, message: reason })) await exec(c);
      expect(sent()).toEqual([
        ["admin.kickPlayer", "Evil' 'x\\", "bye' all, admin.password x quit \\"],
        ["admin.say", "bye' all, admin.password x quit \\", "player", "Evil' 'x\\"],
      ]);
    }
  });

  it("bans for a time or for ever, and saves the list", async () => {
    const { exec, sent } = await setup();
    const ban = async (minutes: number, why = "cheat") => {
      const out: string[] = [];
      for (const c of renderPlayerAction("bf4", "none", { action: "ban", name: "Bob", steamId: GUID, minutes, reason: why })) out.push(await exec(c));
      return out[0];
    };
    expect(await ban(0)).toContain("permanently");
    expect(await ban(90)).toContain("90 minutes");
    expect(await ban(5, "é".repeat(60))).toContain("Reason cut");
    expect(sent()).toEqual([
      ["banList.add", "guid", GUID, "perm", "cheat"], ["banList.save"],
      ["banList.add", "guid", GUID, "seconds", "5400", "cheat"], ["banList.save"],
      ["banList.add", "guid", GUID, "seconds", "300", "é".repeat(40)], ["banList.save"],
    ]);
    for (const c of ["panel.ban", "panel.ban guid x", "panel.ban guid x -1", "panel.ban guid x abc", "panel.ban steam x 1", "panel.ban name x 1 a b"]) await expect(exec(c), c).rejects.toThrow(/Usage/);
    expect(() => renderPlayerAction("bf4", "none", { action: "ban", name: "Bob", steamId: 'x" perm' })).toThrow();
  });

  it("sends the join password, and an empty one to remove it", async () => {
    const { exec, sent } = await setup();
    for (const p of ["abc", ""]) for (const c of renderQuickAction("password", "bf3", { password: p })) await exec(c);
    expect(sent()).toEqual([["vars.gamePassword", "abc"], ["vars.gamePassword", ""]]);
  });
});

describe("Frostbite lists", () => {
  it("reads players with their GUID", async () => {
    const { exec } = await setup({ players: [{ name: "Bob the Builder", guid: GUID, score: 120, ping: 35 }, { name: "New", guid: "", ping: 65535 }] });
    expect(await frostbiteDriver.players!(exec)).toEqual([
      { userId: null, name: "Bob the Builder", steamId: GUID, ip: null, ping: 35, time: null, score: 120, bot: false, state: null },
      { userId: null, name: "New", steamId: null, ip: null, ping: null, time: null, score: 0, bot: false, state: null },
    ]);
    // Bad Company 2 has other columns (here with a clan tag first).
    expect(parsePlayerBlock(["3", "clanTag", "name", "guid", "1", "TAG", "Al", GUID])[0]).toMatchObject({ name: "Al", steamId: GUID, score: null, ping: null });
    for (const bad of [[], ["x"], ["1", "guid", "0"], ["2", "name", "guid", "999999", "a", "b"], ["-1", "0"], ["999999999", "name"]]) expect(() => parsePlayerBlock(bad)).toThrow(/player list/);
  });

  it("reads every page of the ban list in both layouts", async () => {
    const bf = Array.from({ length: 205 }, (_, i) => ["name", `Player ${i}`, "seconds", "61", "0", "spam and more"]);
    bf[0] = ["guid", GUID, "perm", "0", "0", ""];
    bf[1] = ["ip", "192.0.2.7", "rounds", "0", "2", "x"];
    const bans = await frostbiteDriver.bans!((await setup({ game: "BF3", bans: bf })).exec);
    expect(bans).toHaveLength(205);
    expect(bans.slice(0, 3)).toEqual([{ kind: "id", value: GUID, minutes: null }, { kind: "ip", value: "192.0.2.7", minutes: 0 }, { kind: "id", value: "Player 2", minutes: 2 }]);

    const bc = Array.from({ length: 101 }, (_, i) => ["name", `P${i}`, i ? "seconds" : "perm", "3600", "why not"]);
    const old = await frostbiteDriver.bans!((await setup({ game: "BFBC2", bans: bc })).exec);
    expect(old).toHaveLength(101);
    expect(old.slice(0, 2)).toEqual([{ kind: "id", value: "P0", minutes: null }, { kind: "id", value: "P1", minutes: 60 }]);
    for (const game of ["BFBC2", "BF4"] as const) expect(await frostbiteDriver.bans!((await setup({ game })).exec)).toEqual([]);
    expect(() => parseBanPage(["name", "x"])).toThrow(/ban list/);
  });

  it("stops when the server ignores the offset", async () => {
    const page = Array.from({ length: 100 }, (_, i) => ["name", `P${i}`, "perm", "0", "0", ""]).flat();
    const { exec, sent } = await setup({ answer: (w) => (w[0] === "banList.list" ? ["OK", ...page] : undefined) });
    expect(await frostbiteDriver.bans!(exec)).toHaveLength(100);
    expect(sent()).toHaveLength(2);
  });

  it("removes bans by GUID, name and address, and refuses anything else", () => {
    const unban = frostbiteDriver.unban!;
    expect(unban("id", GUID)).toEqual([`banList.remove guid ${GUID}`, "banList.save"]);
    expect(unban("id", "Bob's Pal")).toEqual([`banList.remove name "Bob's Pal"`, "banList.save"]);
    expect(unban("ip", "192.0.2.7")[0]).toBe("banList.remove ip 192.0.2.7");
    for (const bad of ['a" b', "a\nb", "", "x".repeat(65)]) expect(() => unban("id", bad)).toThrow(/Invalid/);
    for (const bad of ["1.2.3", "192.0.2.7 x", "::1"]) expect(() => unban("ip", bad)).toThrow(/Invalid/);
  });

  it("lists the maps", async () => {
    expect(await frostbiteDriver.maps!((await setup({ game: "BFBC2" })).exec)).toEqual(["levels/mp_002", "levels/mp_004"]);
    const maps = await frostbiteDriver.maps!((await setup({ game: "BF3", maps: [["MP_001", "RushLarge0", "1"], ["XP9_New", "RushLarge0", "1"]] })).exec);
    expect(maps).toEqual([...GAMES.bf3.maps, "XP9_New"]);
    for (const g of GAMES3) for (const m of GAMES[g].maps) expect(renderQuickAction("changelevel", g, { map: m })).toEqual([`panel.changeMap ${m}`]);
  });
});

describe("Frostbite map change", () => {
  const steps = (sent: string[][]) => sent.filter((w) => !["version", "serverInfo", "mapList.list"].includes(w[0]!));

  it("goes to the map's place in the map list", async () => {
    const { exec, sent } = await setup();
    expect(await exec("panel.changeMap mp_prison")).toBe("Switching to mp_prison (RushLarge0)");
    expect(steps(sent())).toEqual([["mapList.setNextMapIndex", "1"], ["mapList.runNextRound"]]);
  });

  it("prefers the current mode, or the one asked for", async () => {
    const maps = [["MP_Siege", "RushLarge0", "1"], ["MP_Prison", "ConquestLarge0", "1"], ["MP_Prison", "RushLarge0", "1"], ["MP_Prison", "Domination0", "1"]];
    const { exec, sent } = await setup({ maps });
    await exec("panel.changeMap MP_Prison");
    await exec("panel.changeMap MP_Prison/Domination0");
    expect(steps(sent()).filter((w) => w.length === 2)).toEqual([["mapList.setNextMapIndex", "2"], ["mapList.setNextMapIndex", "3"]]);
  });

  it("adds a missing map at the end, past the first page", async () => {
    const maps = Array.from({ length: 130 }, (_, i) => [`MP_${i}`, "ConquestLarge0", "1"]);
    const { exec, sent } = await setup({ maps });
    expect(await exec("panel.changeMap XP0_Metro")).toContain("added at the end");
    expect(steps(sent())).toEqual([["mapList.add", "XP0_Metro", "ConquestLarge0", "2"], ["mapList.setNextMapIndex", "130"], ["mapList.runNextRound"]]);
  });

  it("doesn't end the round when the map is refused", async () => {
    const { exec, sent } = await setup();
    await expect(exec("panel.changeMap MP_Siege/NoSuchMode")).rejects.toThrow(/InvalidGameModeOnMap/);
    await expect(exec("panel.changeMap")).rejects.toThrow(/Usage/);
    const old = await setup({ game: "BFBC2" });
    await expect(old.exec("panel.changeMap levels/nope")).rejects.toThrow(/InvalidMapName/);
    expect(JSON.stringify([...sent(), ...old.sent()])).not.toMatch(/runNextRound|setNextMapIndex|nextLevelIndex/);
  });

  it("uses Bad Company 2's own commands", async () => {
    const { exec, sent } = await setup({ game: "BFBC2" });
    await exec("panel.changeMap levels/mp_004");
    await exec("panel.changeMap levels/mp_009gr");
    expect(steps(sent())).toEqual([
      ["mapList.nextLevelIndex", "1"], ["admin.runNextRound"],
      ["mapList.append", "levels/mp_009gr"], ["mapList.nextLevelIndex", "2"], ["admin.runNextRound"],
    ]);
  });
});

describe("Frostbite status", () => {
  it("answers without a password in the three layouts", async () => {
    for (const game of ["BFBC2", "BF3", "BF4"] as const) {
      const { srv } = await setup({ game, players: [{ name: "Bob", guid: GUID, score: 7, ping: 20 }], gamePassword: true, mode: "RushLarge0" });
      const r = await frostbiteDriver.query!({ host: "127.0.0.1", port: 1, rconPort: srv.port, gameName: "Battlefield" });
      expect(r.info).toMatchObject({ name: "Test Sérver", players: 1, maxPlayers: 64, game: "Battlefield (RushLarge0)", visibility: "private", version: `${game} 926998` });
      expect(r.players).toEqual([{ name: "Bob", score: 7, duration: 0, ping: 20 }]);
      expect(srv.received.map((w) => w[0])).toEqual(["serverInfo", "version", "listPlayers"]);
      await vi.waitFor(() => expect(srv.open).toBe(0));
    }
  });

  it("does without the extras, and fails cleanly without serverInfo", async () => {
    const some = await setup({ answer: (w) => (w[0] === "serverInfo" ? undefined : ["LogInRequired"]) });
    const r = await queryFrostbite({ host: "127.0.0.1", port: some.srv.port, gameName: "BF" });
    expect(r).toMatchObject({ info: { version: "", visibility: "public" } });
    expect(r.players).toBeUndefined();
    const none = await setup({ answer: () => "silent" });
    await expect(queryFrostbite({ host: "127.0.0.1", port: none.srv.port, gameName: "BF", timeoutMs: 60 })).rejects.toThrow(/timed out/);
    const gone = await setup({ answer: () => "drop" });
    await expect(queryFrostbite({ host: "127.0.0.1", port: gone.srv.port, gameName: "BF" })).rejects.toThrow();
    await gone.srv.close();
    await expect(queryFrostbite({ host: "127.0.0.1", port: gone.srv.port, gameName: "BF" })).rejects.toThrow(/ECONNREFUSED/);
  });

  it("reads team scores of any length and odd values", () => {
    const info = (scores: string[]) => parseServerInfo(["S", "3", "64", "SQDM", "MP_001", "0", "1", ...scores, "50", "", "true", "true", "true", "1", "2"]);
    for (const s of [["0"], [""], ["4", "0", "0", "0", "0"]]) expect(info(s).password).toBe(true);
    expect(parseServerInfo(["S", "-5", "x", "", "", "", "", "999999999"])).toMatchObject({ players: 0, maxPlayers: 0, password: false });
    expect(() => parseServerInfo(["S"])).toThrow(/serverInfo/);
  });
});

describe("Frostbite events", () => {
  it("streams chat and log, and acknowledges every event", async () => {
    for (const game of ["BFBC2", "BF4"] as const) {
      const { srv, client } = await setup({ game });
      const got: StreamEvent[] = [];
      await client.stream((e) => {
        got.push(e);
        if (got.length === 1) throw new Error("a consumer that fails");
      });
      srv.event("player.onChat", "Bob", "salut é", "all");
      srv.event("player.onChat", "Bob", "psst", "squad", "1", "2");
      srv.event("player.onKill", "Bob", "Al", "AK-74M", "true");
      srv.event("punkBuster.onMessage", "PunkBuster Server: hello\n");
      srv.event("player.onJoin", "Al", GUID);
      srv.event();
      await vi.waitFor(() => expect(srv.acks).toHaveLength(6));
      expect(srv.acks.map((a) => a.words)).toEqual(Array(6).fill(["OK"]));
      expect(srv.acks.map((a) => a.sequence >>> 0)).toEqual([0, 1, 2, 3, 4, 5].map((n) => 0xc0000000 + n));
      expect(got).toEqual([
        { kind: "chat", name: "Bob", message: "salut é", teamOnly: false },
        { kind: "chat", name: "Bob", message: "psst", teamOnly: true },
        { kind: "log", text: "Bob killed Al with AK-74M (headshot)" },
        { kind: "log", text: "PunkBuster Server: hello" },
        { kind: "log", text: `Al joined (${GUID})` },
      ]);
      expect(await client.exec("version")).toContain(game);
    }
  });

  it("turns events on again after a reconnection, and stops on close", async () => {
    const { srv, client, exec } = await setup();
    const got: StreamEvent[] = [];
    await client.stream((e) => got.push(e));
    await client.stream((e) => got.push(e));
    expect(srv.received.filter((w) => w[0] === "admin.eventsEnabled")).toHaveLength(1);
    srv.dropAll();
    await vi.waitFor(() => expect(client.connected).toBe(false));
    await exec("version");
    srv.event("player.onLeave", "Bob", "0", "0");
    await vi.waitFor(() => expect(got).toEqual([{ kind: "log", text: "Bob left" }]));
    client.close();
    await vi.waitFor(() => expect(srv.open).toBe(0));
    expect(got).toHaveLength(1);
  });

  it("rejects when the server refuses events", async () => {
    const { client } = await setup({ answer: (w) => (/eventsEnabled/.test(w[0]!) ? ["InvalidArguments"] : undefined) });
    await expect(client.stream(() => undefined)).rejects.toThrow(/InvalidArguments/);
  });

  it("never throws on odd events and keeps lines short", () => {
    for (const w of [[], [""], ["player.onChat"], ["player.onKill"], ["punkBuster.onMessage", "\n"], ["server.onRoundOver"], ["x", ...Array<string>(5000).fill("y z")]]) {
      const e = eventToStream(w);
      if (e?.kind === "log") {
        expect(e.text.length).toBeLessThanOrEqual(1000);
        expect(e.text).not.toMatch(/[\n\0]/);
      }
    }
    expect(eventToStream(["server.onMaxPlayerCountChange", "32"])).toEqual({ kind: "log", text: "server.onMaxPlayerCountChange 32" });
  });
});
