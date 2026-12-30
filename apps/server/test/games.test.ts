import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import {
  AGENT_GAME_IDS,
  GAME_IDS,
  GAMES,
  PLAYER_ACTIONS,
  QUICK_ACTIONS,
  SERVER_GAME_IDS,
  actionAvailable,
  gamesByFamily,
  joinUrl,
  queryPort,
  supportedPlayerActions,
  type GameId,
} from "@rcon/shared";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { migrate, openMemoryDb } from "../src/lib/db.js";
import { MinecraftRconClient, buildSlpRequest, parseMcBanList, parseMcList, queryMinecraft, readSlpResponse } from "../src/protocols/minecraft.js";
import { Q3RconClient, parseStatusResponse, queryQ3, stripQ3Colors } from "../src/protocols/q3.js";
import { gameSpyPlayers, joinGameSpyPackets, parseGameSpy, queryGameSpy } from "../src/protocols/gamespy.js";
import { DRIVERS } from "../src/protocols/drivers.js";
import { queryServer } from "../src/protocols/query.js";
import { parseQ3Status } from "../src/games/status.js";
import { unbanCommands } from "../src/services/bans.js";
import { TemplateError, renderPlayerAction, renderQuickAction } from "../src/services/templates.js";
import { fakeGameSpyServer, fakeMinecraftServer, fakeQ3Server } from "./fakes-games.js";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

// ---------------------------------------------------------------- registry

describe("game module registry", () => {
  it("has one consistent module per game id", () => {
    expect(GAME_IDS).toEqual(["cs16", "css", "cs2", "tf2", "l4d2", "gmod", "q3a", "ql", "minecraft", "ut99", "ut2004",
      "qw", "doom3", "quake4", "mohaa", "bf1942", "bf2", "bfbc2", "bf3", "bf4", "arma3", "dayz", "hll", "rust", "punkbuster", "tmf", "tm2020",
      "wc3", "fortnite"]);
    for (const id of GAME_IDS) expect(GAMES[id].id).toBe(id);
  });

  it("keeps the Counter-Strike modules unchanged", () => {
    expect(GAMES.cs16).toMatchObject({ name: "Counter-Strike 1.6", short: "CS 1.6", protocol: "goldsrc-udp", query: "a2s-goldsrc", defaultPort: 27015, appId: 10 });
    expect(GAMES.css).toMatchObject({ short: "CSS", protocol: "source-tcp", query: "a2s", appId: 240, plugins: ["none", "sourcemod"] });
    expect(GAMES.cs2).toMatchObject({ short: "CS2", protocol: "source-tcp", appId: 730, plugins: ["none", "cssharp", "sourcemod"] });
    expect(GAMES.cs2.maps).toContain("de_mirage");
    for (const g of ["cs16", "css", "cs2"] as const) {
      const c = GAMES[g].caps;
      expect(c).toMatchObject({ rcon: true, match: true, logs: true, rank: true, presets: true, quickSettings: true, bots: true, serverManager: true, tournamentLaunch: true });
    }
  });

  it("only gives automation to the Counter-Strike games", () => {
    for (const g of GAME_IDS.filter((x) => !["cs16", "css", "cs2"].includes(x))) {
      const c = GAMES[g].caps;
      expect(c.match || c.rank || c.presets || c.quickSettings || c.bots || c.serverManager || c.tournamentLaunch, g).toBe(false);
    }
    // Other games only have live logs when their own admin connection carries them.
    for (const g of GAME_IDS.filter((x) => GAMES[x].caps.logs && !["cs16", "css", "cs2"].includes(x))) {
      const client = DRIVERS[GAMES[g].protocol]!.client({ host: "127.0.0.1", port: 1, password: "x", user: "x" });
      expect(client.stream, g).toBeTypeOf("function");
    }
    expect(AGENT_GAME_IDS).toEqual(["cs16", "css", "cs2"]);
  });

  it("keeps capabilities, protocols and moderation templates consistent", () => {
    for (const id of GAME_IDS) {
      const m = GAMES[id];
      expect(m.caps.rcon, `${id} rcon vs protocol`).toBe(m.protocol in DRIVERS);
      expect(m.caps.liveQuery, `${id} liveQuery vs query`).toBe(m.query !== "none");
      if (m.caps.server) expect(m.defaultPort, id).toBeGreaterThan(0);
      else expect(m.caps.liveQuery || m.caps.rcon || m.caps.players, `${id} manual game has no server features`).toBe(false);
      expect(!!m.moderation.kick, `${id} kick`).toBe(m.caps.kick);
      expect(!!(m.moderation.ban ?? m.moderation.banip), `${id} ban`).toBe(m.caps.ban);
      expect(m.caps.maps, `${id} maps`).toBe(m.maps.length > 0 || !!DRIVERS[m.protocol]?.maps);
      if (m.caps.changeMap) expect(m.caps.rcon).toBe(true);
      if (m.caps.console) expect(m.commands.length).toBeGreaterThan(0);
      expect(m.caps.quickActions && !m.caps.rcon, id).toBe(false);
    }
  });

  it("only offers steam:// join links for Steam games", () => {
    expect(joinUrl("cs2", "10.0.0.1", 27015)).toBe("steam://connect/10.0.0.1:27015");
    for (const g of ["tf2", "l4d2", "gmod"] as const) expect(joinUrl(g, "h", 1)).toMatch(/^steam:/);
    for (const g of ["q3a", "ql", "minecraft", "ut99", "ut2004", "wc3", "fortnite"] as const) expect(joinUrl(g, "h", 1), g).toBeNull();
  });

  it("lists manual games for tournaments but not as servers", () => {
    expect(SERVER_GAME_IDS).not.toContain("wc3");
    expect(SERVER_GAME_IDS).not.toContain("fortnite");
    expect(GAMES.wc3.maps).toContain("Echo Isles");
    expect(GAMES.wc3.maps).toHaveLength(8);
    expect(GAMES.fortnite.maps).toEqual([]);
  });

  it("groups the server games by family and computes query ports", () => {
    const groups = gamesByFamily();
    expect(groups.map((g) => g.family)).toEqual(["goldsrc", "source", "source2", "quake", "minecraft", "unreal",
      "idtech4", "moh", "refractor", "frostbite", "battleye", "hll", "rust", "punkbuster", "trackmania"]);
    expect(groups.find((g) => g.family === "source")!.games.map((g) => g.id)).toEqual(["css", "tf2", "l4d2", "gmod"]);
    expect(queryPort("ut99", 7777)).toBe(7778);
    expect(queryPort("ut2004", 7777)).toBe(7787);
    expect(queryPort("cs2", 27015)).toBe(27015);
  });

  it("has stock Quake III maps", () => {
    expect(GAMES.q3a.maps).toHaveLength(19 + 6 + 4);
    expect(GAMES.q3a.maps).toEqual(expect.arrayContaining(["q3dm1", "q3dm19", "q3tourney6", "q3ctf4"]));
    expect(GAMES.q3a.defaultPort).toBe(27960);
    expect(GAMES.ql.defaultPort).toBe(27960);
    expect(GAMES.minecraft).toMatchObject({ defaultPort: 25565, defaultRconPort: 25575 });
  });
});

// ---------------------------------------------------------------- Quake III

describe("Quake III protocol", () => {
  it("parses a statusResponse", () => {
    const r = parseStatusResponse('statusResponse\n\\sv_hostname\\^1My ^7Q3\\mapname\\q3dm6\\sv_maxclients\\8\n12 40 "Xaero"\n-3 999 "Sarge ^1Bot"\n');
    expect(r.vars).toMatchObject({ mapname: "q3dm6", sv_maxclients: "8" });
    expect(r.players).toEqual([
      { score: 12, ping: 40, name: "Xaero" },
      { score: -3, ping: 999, name: "Sarge ^1Bot" },
    ]);
    expect(stripQ3Colors("^1My ^7Q3")).toBe("My Q3");
    expect(() => parseStatusResponse("infoResponse\n")).toThrow();
  });

  it("queries a fake server", async () => {
    const srv = await fakeQ3Server({ hostname: "^2Arena", map: "q3dm17", players: [{ name: "Crash", score: 4, ping: 30 }] });
    cleanups.push(srv.close);
    const r = await queryQ3({ host: "127.0.0.1", port: srv.port, game: "Quake III Arena" });
    expect(r.info).toMatchObject({ name: "Arena", map: "q3dm17", players: 1, maxPlayers: 16 });
    expect(r.players).toEqual([{ name: "Crash", score: 4, duration: 0, ping: 30 }]);
  });

  it("joins a multi-datagram print reply and reports a bad password", async () => {
    const srv = await fakeQ3Server({ password: "pw", multiPacket: true, players: [{ name: "Crash", score: 4, ping: 30 }] });
    cleanups.push(srv.close);
    const client = new Q3RconClient({ host: "127.0.0.1", port: srv.port, password: "pw", quietMs: 80 });
    const out = await client.exec("status");
    expect(out).toContain("map: q3dm17");
    expect(out).toContain("Crash");
    expect(parseQ3Status(out).players).toHaveLength(1);
    const bad = new Q3RconClient({ host: "127.0.0.1", port: srv.port, password: "nope", quietMs: 80 });
    await expect(bad.exec("status")).rejects.toThrow(/authentication failed/);
  });

  it("reports a server without rconpassword and a silent server", async () => {
    const open = await fakeQ3Server({});
    const silent = await fakeQ3Server({ password: "pw", silentRcon: true });
    cleanups.push(open.close, silent.close);
    await expect(new Q3RconClient({ host: "127.0.0.1", port: open.port, password: "pw", quietMs: 50 }).exec("status")).rejects.toThrow(/disabled/);
    await expect(new Q3RconClient({ host: "127.0.0.1", port: silent.port, password: "pw", timeoutMs: 250 }).exec("status")).rejects.toThrow(/timed out/);
  });

  it("refuses passwords and commands with control characters", async () => {
    expect(() => new Q3RconClient({ host: "127.0.0.1", port: 1, password: "a\nb" })).toThrow();
    await expect(new Q3RconClient({ host: "127.0.0.1", port: 1, password: "pw" }).exec("map x\nquit")).rejects.toThrow(/newlines/);
  });

  it("parses the rcon status table (names with spaces, bots, colours)", () => {
    const out = [
      "map: q3dm17",
      "num score ping name            lastmsg address               qport rate",
      "--- ----- ---- --------------- ------- --------------------- ----- -----",
      "  0     5   32 ^1Red Baron^7        0 192.168.1.2:27960      1234 25000",
      "  1    -1    0 Sarge                0 bot                       0 16384",
      "  2     0 CNCT Connecting         100 10.0.0.9:27961        999 25000",
    ].join("\n");
    const { map, players } = parseQ3Status(out);
    expect(map).toBe("q3dm17");
    expect(players.map((p) => [p.userId, p.name, p.score, p.ping, p.bot, p.ip])).toEqual([
      [0, "Red Baron", 5, 32, false, "192.168.1.2"],
      [1, "Sarge", -1, null, true, null],
      [2, "Connecting", 0, null, false, "10.0.0.9"],
    ]);
  });
});

// ---------------------------------------------------------------- Minecraft

describe("Minecraft protocol", () => {
  it("authenticates, runs commands and reassembles replies over 4096 bytes", async () => {
    const big = "x".repeat(9000);
    const srv = await fakeMinecraftServer({ password: "pw", players: ["Steve", "Alex"], responses: { big } });
    cleanups.push(srv.close);
    const client = new MinecraftRconClient({ host: "127.0.0.1", port: srv.rconPort, password: "pw", fragmentWaitMs: 80 });
    cleanups.push(() => client.close());
    expect(parseMcList(await client.exec("list"))).toEqual({ online: 2, max: 20, names: ["Steve", "Alex"] });
    expect(await client.exec("say hello")).toBe("");
    expect((await client.exec("big")).length).toBe(9000);
    expect(srv.commands).toEqual(["list", "say hello", "big"]);
  });

  it("fails with a clear error on a bad password (id -1)", async () => {
    const srv = await fakeMinecraftServer({ password: "pw" });
    cleanups.push(srv.close);
    const client = new MinecraftRconClient({ host: "127.0.0.1", port: srv.rconPort, password: "wrong" });
    await expect(client.exec("list")).rejects.toThrow(/authentication failed/);
    expect(client.connected).toBe(false);
  });

  it("fails when nothing listens", async () => {
    const client = new MinecraftRconClient({ host: "127.0.0.1", port: 1, password: "pw", timeoutMs: 500 });
    await expect(client.exec("list")).rejects.toThrow();
  });

  it("parses `list` in the new and old formats", () => {
    expect(parseMcList("There are 0 of a max of 20 players online: ")).toEqual({ online: 0, max: 20, names: [] });
    expect(parseMcList("There are 2/20 players online:\n§aSteve, [Admin] Alex")).toEqual({ online: 2, max: 20, names: ["Steve", "Alex"] });
    expect(parseMcList("garbage")).toEqual({ online: 0, max: 0, names: [] });
  });

  it("parses ban lists", () => {
    expect(parseMcBanList("There are 2 ban(s):\nGrief was banned by Server: Banned by an operator.\n1.2.3.4 was banned by Server: x")).toEqual(["Grief", "1.2.3.4"]);
    expect(parseMcBanList("There are no bans")).toEqual([]);
  });

  it("pings a server (Server List Ping, split TCP chunks)", async () => {
    const srv = await fakeMinecraftServer({ motd: "§aHello World", players: ["Steve"], version: "1.21.4" });
    cleanups.push(srv.close);
    const r = await queryMinecraft({ host: "127.0.0.1", port: srv.statusPort });
    expect(r.info).toMatchObject({ name: "Hello World", players: 1, maxPlayers: 20, version: "1.21.4", map: "" });
    expect(r.players.map((p) => p.name)).toEqual(["Steve"]);
  });

  it("encodes the handshake and rejects truncated replies", () => {
    const req = buildSlpRequest("localhost", 25565);
    expect(req[req.length - 2]).toBe(1); // status request: length 1
    expect(req[req.length - 1]).toBe(0); // packet id 0
    expect(readSlpResponse(Buffer.from([0x20, 0x00]))).toBeNull();
  });
});

// ---------------------------------------------------------------- GameSpy

describe("GameSpy v1 query", () => {
  it("parses key/value pairs and player_N keys", () => {
    const kv = parseGameSpy("\\hostname\\My UT\\mapname\\DM-Deck16\\numplayers\\2\\maxplayers\\16\\player_0\\Xan\\frags_0\\7\\ping_0\\31\\player_1\\Gina\\frags_1\\3\\ping_1\\88\\final\\");
    expect(kv).toMatchObject({ hostname: "My UT", mapname: "DM-Deck16", numplayers: "2" });
    expect(gameSpyPlayers(kv)).toEqual([
      { name: "Xan", score: 7, duration: 0, ping: 31 },
      { name: "Gina", score: 3, duration: 0, ping: 88 },
    ]);
  });

  it("orders packets by queryid and strips the markers", () => {
    const joined = joinGameSpyPackets(["\\b\\2\\final\\\\queryid\\5.2", "\\a\\1\\queryid\\5.1"]);
    expect(parseGameSpy(joined)).toEqual({ a: "1", b: "2" });
  });

  it("queries a fake UT99 server answering in three out-of-order datagrams", async () => {
    const srv = await fakeGameSpyServer({
      hostname: "UT99 Test",
      mapname: "DM-Morpheus",
      packets: 3,
      players: [
        { name: "Xan", frags: 7, ping: 31 },
        { name: "Gina", frags: 3, ping: 88 },
      ],
    });
    cleanups.push(srv.close);
    const r = await queryGameSpy({ host: "127.0.0.1", port: srv.port, gameName: "Unreal Tournament 99" });
    expect(r.info).toMatchObject({ name: "UT99 Test", map: "DM-Morpheus", players: 2, maxPlayers: 16, version: "436" });
    expect(r.players).toHaveLength(2);
  });

  it("times out when nothing answers", async () => {
    await expect(queryGameSpy({ host: "127.0.0.1", port: 9, gameName: "UT", timeoutMs: 250 })).rejects.toThrow(/timed out/);
  });

  it("adds the module's query port offset", async () => {
    const srv = await fakeGameSpyServer({ mapname: "DM-Rankin" });
    cleanups.push(srv.close);
    const r = await queryServer({ game: "ut2004", host: "127.0.0.1", port: srv.port - 10 });
    expect(r.info.map).toBe("DM-Rankin");
  });
});

// ---------------------------------------------------------------- templates

describe("moderation templates per game", () => {
  const input = { userId: 4, name: "Steve", ip: "1.2.3.4", reason: "griefing", minutes: 30 };

  it("Source games use the vanilla kickid / banid commands", () => {
    for (const g of ["tf2", "l4d2", "gmod"] as const) {
      expect(renderPlayerAction(g, "none", { ...input, action: "kick" })).toEqual(['kickid 4 "griefing"']);
      expect(renderPlayerAction(g, "none", { ...input, action: "ban" })).toEqual(["banid 30 4 kick", "writeid"]);
      expect(renderPlayerAction(g, "none", { ...input, action: "banip" })).toEqual(["addip 30 1.2.3.4", "writeip"]);
      expect(renderPlayerAction(g, "sourcemod", { ...input, action: "kick" })).toEqual(['sm_kick #4 "griefing"']);
    }
  });

  it("Quake III kicks by slot and has no ban", () => {
    expect(renderPlayerAction("q3a", "none", { action: "kick", userId: 3 })).toEqual(["clientkick 3"]);
    expect(() => renderPlayerAction("q3a", "none", { action: "ban", userId: 3 })).toThrow(TemplateError);
    expect(supportedPlayerActions("q3a", "none")).toEqual(["kick"]);
  });

  it("Minecraft uses names, validated strictly", () => {
    expect(renderPlayerAction("minecraft", "none", { action: "kick", name: "Steve", reason: "afk" })).toEqual(["kick Steve afk"]);
    expect(renderPlayerAction("minecraft", "none", { action: "ban", name: "Steve", reason: "x" })).toEqual(["ban Steve x"]);
    expect(renderPlayerAction("minecraft", "none", { action: "banip", name: ".Bedrock_1", reason: "x" })).toEqual(["ban-ip .Bedrock_1 x"]);
    for (const bad of ["Steve; op Alex", "Steve Alex", 'a"b', "x\nstop", "", "a".repeat(40)]) {
      expect(() => renderPlayerAction("minecraft", "none", { action: "kick", name: bad }), bad).toThrow(TemplateError);
    }
  });

  it("strips injection characters from reasons", () => {
    const [cmd] = renderPlayerAction("minecraft", "none", { action: "kick", name: "Steve", reason: 'bye; stop\n"quit"' });
    expect(cmd).toBe("kick Steve bye, stop 'quit'");
    expect(cmd).not.toMatch(/[;"\n]/);
    const [src] = renderPlayerAction("tf2", "none", { action: "kick", userId: 2, reason: 'x"; quit' });
    expect(src).toBe("kickid 2 \"x', quit\"");
  });

  it("refuses player actions on games without RCON", () => {
    for (const g of ["ql", "ut99", "ut2004", "wc3", "fortnite"] as const) {
      expect(supportedPlayerActions(g, "none"), g).toEqual([]);
      expect(() => renderPlayerAction(g, "none", { action: "kick", userId: 1 })).toThrow(TemplateError);
    }
  });

  it("rejects admin plugins of other games", () => {
    expect(GAMES.minecraft.plugins).toEqual(["none"]);
    expect(GAMES.tf2.plugins).toEqual(["none", "sourcemod"]);
    expect(supportedPlayerActions("tf2", "sourcemod")).toContain("slay");
  });
});

describe("quick actions per game", () => {
  it("gates CS actions on other games", () => {
    expect(() => renderQuickAction("warmup-start", "minecraft", {})).toThrow(TemplateError);
    expect(() => renderQuickAction("bot-add", "tf2", { count: 1 })).toThrow(TemplateError);
    expect(() => renderQuickAction("changelevel", "minecraft", { map: "x" })).toThrow(TemplateError);
    expect(() => renderQuickAction("say", "ql", { message: "hi" })).toThrow(TemplateError);
    expect(() => renderQuickAction("say", "ut99", { message: "hi" })).toThrow(TemplateError);
  });

  it("renders map change and chat for each game", () => {
    expect(renderQuickAction("changelevel", "tf2", { map: "cp_badlands" })).toEqual(["changelevel cp_badlands"]);
    expect(renderQuickAction("changelevel", "q3a", { map: "q3dm17" })).toEqual(["map q3dm17"]);
    expect(renderQuickAction("restart", "q3a", { seconds: 1 })).toEqual(["map_restart"]);
    expect(renderQuickAction("say", "q3a", { message: "hi; quit" })).toEqual(['say "hi, quit"']);
    expect(renderQuickAction("say", "minecraft", { message: "hello" })).toEqual(["say hello"]);
    expect(() => renderQuickAction("changelevel", "q3a", { map: "q3dm17; quit" })).toThrow(TemplateError);
  });

  it("renders Minecraft administration", () => {
    expect(renderQuickAction("mc-time", "minecraft", { time: "night" })).toEqual(["time set night"]);
    expect(renderQuickAction("mc-weather", "minecraft", { weather: "clear" })).toEqual(["weather clear"]);
    expect(renderQuickAction("mc-difficulty", "minecraft", { level: "hard" })).toEqual(["difficulty hard"]);
    expect(renderQuickAction("mc-gamemode", "minecraft", { mode: "creative", player: "Steve" })).toEqual(["gamemode creative Steve"]);
    expect(renderQuickAction("mc-whitelist-add", "minecraft", { player: "Steve" })).toEqual(["whitelist add Steve"]);
    expect(renderQuickAction("mc-whitelist-switch", "minecraft", { state: "off" })).toEqual(["whitelist off"]);
    expect(renderQuickAction("mc-pardon-ip", "minecraft", { ip: "10.0.0.1" })).toEqual(["pardon-ip 10.0.0.1"]);
    expect(renderQuickAction("mc-save", "minecraft", {})).toEqual(["save-all"]);
    expect(() => renderQuickAction("mc-whitelist-add", "minecraft", { player: "Steve; stop" })).toThrow(TemplateError);
    expect(() => renderQuickAction("mc-pardon-ip", "minecraft", { ip: "10.0.0.1 x" })).toThrow(TemplateError);
    expect(() => renderQuickAction("mc-pardon-ip", "minecraft", { ip: "999.1.1.1" })).toThrow(TemplateError);
    expect(() => renderQuickAction("mc-time", "minecraft", { time: "noon; stop" })).toThrow(TemplateError);
    expect(() => renderQuickAction("mc-time", "cs2", { time: "day" })).toThrow(TemplateError);
  });

  it("only offers the matching SourceMod group targets", () => {
    const slay = (game: GameId, target: string) => renderQuickAction("sm-group", game, { target, op: "slay" }, "sourcemod");
    expect(QUICK_ACTIONS.some((a) => a.id === "sm-group")).toBe(true);
    expect(slay("cs2", "@ct")).toEqual(["sm_slay @ct"]);
    expect(slay("css", "@t")).toEqual(["sm_slay @t"]);
    expect(slay("tf2", "@red")).toEqual(["sm_slay @red"]);
    expect(slay("l4d2", "@survivors")).toEqual(["sm_slay @survivors"]);
    expect(slay("gmod", "@alive")).toEqual(["sm_slay @alive"]);
    for (const [g, bad] of [["tf2", "@ct"], ["tf2", "@t"], ["l4d2", "@red"], ["gmod", "@ct"], ["gmod", "@red"], ["gmod", "@survivors"], ["cs2", "@red"]] as const) {
      expect(() => slay(g, bad), `${g} ${bad}`).toThrow(TemplateError);
    }
  });

  it("offers SourceMod actions on every Source game, and none elsewhere", () => {
    const sm = QUICK_ACTIONS.filter((a) => a.plugins?.length === 1 && a.plugins[0] === "sourcemod");
    expect(sm.length).toBeGreaterThan(20);
    for (const g of ["css", "cs2", "tf2", "l4d2", "gmod"] as const) expect(sm.every((a) => actionAvailable(a, g, "sourcemod")), g).toBe(true);
    for (const g of ["q3a", "minecraft", "cs16"] as const) expect(sm.some((a) => actionAvailable(a, g, "sourcemod")), g).toBe(false);
  });
});

describe("unban commands", () => {
  it("builds Minecraft pardons and validates the value", () => {
    expect(unbanCommands("minecraft", "none", "id", "Steve")).toEqual(["pardon Steve"]);
    expect(unbanCommands("minecraft", "none", "ip", "1.2.3.4")).toEqual(["pardon-ip 1.2.3.4"]);
    expect(() => unbanCommands("minecraft", "none", "id", "Steve; stop")).toThrow();
    expect(() => unbanCommands("minecraft", "none", "ip", "1.2.3.4; stop")).toThrow();
    expect(() => unbanCommands("q3a", "none", "id", "STEAM_0:1:2")).toThrow(/no ban list/);
    expect(unbanCommands("tf2", "none", "id", "[U:1:1234]")).toEqual(["removeid [U:1:1234]", "writeid"]);
  });
});

// ---------------------------------------------------------------- API

describe("game modules through the API", () => {
  const HOST = "127.0.0.1:8742";
  const ORIGIN = `http://${HOST}`;
  let app: FastifyInstance;
  let ctx: Awaited<ReturnType<typeof buildApp>>["ctx"];
  let cookie = "";
  const stop: (() => Promise<unknown>)[] = [];

  const req = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown) =>
    app.inject({
      method,
      url,
      headers: { host: HOST, origin: ORIGIN, cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      payload: body === undefined ? undefined : JSON.stringify(body),
    });
  const add = async (body: Record<string, unknown>) => {
    const res = await req("POST", "/api/servers", { host: "127.0.0.1", adminPlugin: "none", ...body });
    expect(res.statusCode, res.body).toBe(201);
    return res.json().id as number;
  };

  let q3: Awaited<ReturnType<typeof fakeQ3Server>>;
  let mc: Awaited<ReturnType<typeof fakeMinecraftServer>>;
  let ut: Awaited<ReturnType<typeof fakeGameSpyServer>>;
  let ids: Record<string, number> = {};

  beforeAll(async () => {
    q3 = await fakeQ3Server({ password: "pw", hostname: "Q3 Arena", players: [{ name: "Crash", score: 4, ping: 30 }, { name: "Sarge", score: 1, ping: 0, bot: true }] });
    mc = await fakeMinecraftServer({ password: "pw", players: ["Steve", "Alex"], motd: "Survival" });
    ut = await fakeGameSpyServer({ hostname: "UT Arena", mapname: "DM-Morpheus", players: [{ name: "Xan", frags: 7, ping: 31 }] });
    stop.push(q3.close, mc.close, ut.close);
    ({ app, ctx } = await buildApp({
      db: openMemoryDb(),
      box: new SecretBox(crypto.randomBytes(32)),
      sessionSecret: crypto.randomBytes(32).toString("hex"),
      port: 8742,
      pollIntervalSec: 60,
      allowedHosts: ["127.0.0.1"],
      extraOrigins: [],
      startPoller: false,
    }));
    await app.ready();
    const setup = await req("POST", "/api/auth/setup", { username: "admin", password: "admin-password-1" });
    cookie = String(setup.headers["set-cookie"]).split(";")[0]!;
    ids = {
      q3a: await add({ name: "Q3", game: "q3a", port: q3.port, rconPassword: "pw" }),
      ql: await add({ name: "QL", game: "ql", port: q3.port }),
      minecraft: await add({ name: "MC", game: "minecraft", port: mc.statusPort, rconPort: mc.rconPort, rconPassword: "pw" }),
      ut99: await add({ name: "UT99", game: "ut99", port: ut.port - 1 }),
      ut2004: await add({ name: "UT2004", game: "ut2004", port: ut.port - 10 }),
      tf2: await add({ name: "TF2", game: "tf2", port: 1 }),
    };
    for (const id of Object.values(ids)) await ctx.hub.refresh(ctx.servers.get(id)!);
  });

  afterAll(async () => {
    await app.close();
    for (const s of stop) await s();
  });

  it("polls the status of every protocol", () => {
    const s = (k: string) => ctx.hub.getStatus(ids[k]!)!;
    expect(s("q3a")).toMatchObject({ online: true, info: { name: "Q3 Arena", map: "q3dm17", players: 2 } });
    expect(s("ql")).toMatchObject({ online: true, info: { map: "q3dm17" } });
    expect(s("minecraft")).toMatchObject({ online: true, info: { name: "Survival", players: 2, maxPlayers: 20 } });
    expect(s("ut99")).toMatchObject({ online: true, info: { name: "UT Arena", map: "DM-Morpheus" } });
    expect(s("ut2004")).toMatchObject({ online: true, info: { map: "DM-Morpheus" } });
    expect(s("tf2").online).toBe(false); // nothing listens on port 1
  });

  it("returns an offline status instead of throwing for an unreachable server", () => {
    expect(ctx.hub.getStatus(ids.tf2!)!.error).toBeTruthy();
  });

  it("lists players per protocol", async () => {
    const q = (await req("GET", `/api/servers/${ids.q3a}/players`)).json();
    expect(q.source).toBe("rcon");
    expect(q.players.map((p: { userId: number; name: string; bot: boolean }) => [p.userId, p.name, p.bot])).toEqual([[0, "Crash", false], [1, "Sarge", true]]);
    const ql = (await req("GET", `/api/servers/${ids.ql}/players`)).json();
    expect(ql.source).toBe("query");
    expect(ql.players.map((p: { name: string; ping: number }) => [p.name, p.ping])).toEqual([["Crash", 30], ["Sarge", 0]]);
    const m = (await req("GET", `/api/servers/${ids.minecraft}/players`)).json();
    expect(m.source).toBe("rcon");
    expect(m.players.map((p: { name: string }) => p.name)).toEqual(["Steve", "Alex"]);
    const u = (await req("GET", `/api/servers/${ids.ut99}/players`)).json();
    expect(u).toMatchObject({ source: "query", players: [{ name: "Xan", score: 7, ping: 31 }] });
  });

  it("serves the module table to the web app", async () => {
    const meta = (await req("GET", "/api/meta")).json();
    expect(Object.keys(meta.games)).toEqual(GAME_IDS);
    expect(meta.games.minecraft.caps.rcon).toBe(true);
    expect(meta.games.ql.caps.rcon).toBe(false);
  });

  it("runs a vanilla kick on Quake III and Minecraft through the player-action route", async () => {
    const k = await req("POST", `/api/servers/${ids.q3a}/player-action`, { action: "kick", userId: 0 });
    expect(k.json()).toMatchObject({ ok: true, results: [{ command: "clientkick 0" }] });
    expect(q3.commands).toContain("clientkick 0");
    const mk = await req("POST", `/api/servers/${ids.minecraft}/player-action`, { action: "kick", name: "Alex", reason: "afk" });
    expect(mk.json().ok).toBe(true);
    expect(mc.commands).toContain("kick Alex afk");
    const bad = await req("POST", `/api/servers/${ids.minecraft}/player-action`, { action: "kick", name: "Alex; stop" });
    expect(bad.statusCode).toBe(400);
    expect(mc.commands.some((c) => /stop/.test(c))).toBe(false);
  });

  it("lists, bans and pardons on Minecraft", async () => {
    expect((await req("POST", `/api/servers/${ids.minecraft}/player-action`, { action: "ban", name: "Steve", reason: "grief" })).json().ok).toBe(true);
    const list = (await req("GET", `/api/servers/${ids.minecraft}/bans`)).json();
    expect(list).toEqual([{ kind: "id", value: "Steve", minutes: null }]);
    expect((await req("POST", `/api/servers/${ids.minecraft}/unban`, { kind: "id", value: "Steve" })).json().ok).toBe(true);
    expect((await req("GET", `/api/servers/${ids.minecraft}/bans`)).json()).toEqual([]);
    expect((await req("POST", `/api/servers/${ids.minecraft}/unban`, { kind: "id", value: "Steve; stop" })).statusCode).toBe(400);
  });

  it("changes the Quake III map by quick action", async () => {
    const r = await req("POST", `/api/servers/${ids.q3a}/action`, { actionId: "changelevel", params: { map: "q3dm6" } });
    expect(r.json().ok).toBe(true);
    expect(q3.state.map).toBe("q3dm6");
  });

  it("tells Quake Live apart: no RCON, a clear error", async () => {
    const r = await req("POST", `/api/servers/${ids.ql}/command`, { command: "status" });
    expect(r.json()).toMatchObject({ ok: false });
    expect(r.json().error).toMatch(/no RCON/);
    expect((await req("POST", `/api/servers/${ids.ql}/action`, { actionId: "say", params: { message: "x" } })).statusCode).toBe(400);
  });

  it("rejects CS-only features on other games", async () => {
    for (const k of ["tf2", "minecraft", "q3a", "ut99"]) {
      expect((await req("POST", `/api/servers/${ids[k]}/match`, { presetId: "x", team1: "A", team2: "B" })).statusCode, `match ${k}`).toBe(400);
      expect((await req("POST", `/api/servers/${ids[k]}/logs`, { enabled: true })).statusCode, `logs ${k}`).toBe(400);
      expect((await req("POST", `/api/servers/${ids[k]}/preset`, { presetId: "scrim" })).statusCode, `preset ${k}`).toBe(400);
      expect((await req("GET", `/api/servers/${ids[k]}/cvars`)).statusCode, `cvars ${k}`).toBe(400);
    }
  });

  it("validates games and admin plugins when saving a server", async () => {
    const make = (extra: Record<string, unknown>) => req("POST", "/api/servers", { name: "x", host: "127.0.0.1", port: 27015, adminPlugin: "none", ...extra });
    expect((await make({ game: "wc3" })).statusCode).toBe(400);
    expect((await make({ game: "fortnite" })).statusCode).toBe(400);
    expect((await make({ game: "nope" })).statusCode).toBe(400);
    expect((await make({ game: "minecraft", adminPlugin: "sourcemod" })).statusCode).toBe(400);
    expect((await make({ game: "tf2", adminPlugin: "amxmodx" })).statusCode).toBe(400);
    const ok = await make({ game: "tf2", adminPlugin: "sourcemod" });
    expect(ok.statusCode).toBe(201);
    // Games without RCON never keep a password or an RCON port.
    const ut = await make({ game: "ut99", rconPassword: "secret", rconPort: 1234 });
    expect(ut.json()).toMatchObject({ hasPassword: false, rconPort: null });
  });

  it("uses the module's RCON port for Minecraft when none is given", async () => {
    expect(GAMES.minecraft.defaultRconPort).toBe(25575);
    const id = await add({ name: "MC2", game: "minecraft", port: mc.statusPort, rconPassword: "pw" });
    const res = await ctx.hub.exec(ctx.servers.get(id)!, "list");
    expect(res.ok).toBe(false); // 25575 is not where the fake listens
  });

  it("returns module map lists for games that cannot list maps over RCON", async () => {
    const maps = (await req("GET", `/api/servers/${ids.q3a}/maps`)).json().maps as string[];
    expect(maps).toContain("q3dm17");
  });

  it("wipes nothing: presets are only for games with presets", async () => {
    const make = (game: string) => req("POST", "/api/presets", { name: "p", description: "", game, body: "x" });
    expect((await make("minecraft")).statusCode).toBe(400);
    expect((await make("cs2")).statusCode).toBe(201);
  });
});

// ---------------------------------------------------------------- manual tournaments

describe("tournaments for manual games", () => {
  const HOST = "127.0.0.1:8742";
  const ORIGIN = `http://${HOST}`;
  let app: FastifyInstance;
  let cookie = "";
  const req = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown) =>
    app.inject({
      method,
      url,
      headers: { host: HOST, origin: ORIGIN, cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      payload: body === undefined ? undefined : JSON.stringify(body),
    });
  const teams = ["Grubby", "Moon", "Happy", "Lyn"].map((name, i) => ({ id: `t${i + 1}`, name, seed: i + 1, players: [] }));
  const input = (game: string, over: Record<string, unknown> = {}, mapPool: string[] = []) => ({
    name: `${game} cup`,
    game,
    format: "single-elim",
    teams,
    options: { bestOf: 3, mapPool },
    settings: { presetId: "", knife: true, serverIds: [1, 2], password: "x", record: true, autoAdvance: true, playersPerTeam: 1 },
    lanEventId: null,
    ...over,
  });

  beforeAll(async () => {
    ({ app } = await buildApp({
      db: openMemoryDb(),
      box: new SecretBox(crypto.randomBytes(32)),
      sessionSecret: crypto.randomBytes(32).toString("hex"),
      port: 8742,
      pollIntervalSec: 60,
      allowedHosts: ["127.0.0.1"],
      extraOrigins: [],
      startPoller: false,
    }));
    await app.ready();
    const setup = await req("POST", "/api/auth/setup", { username: "admin", password: "admin-password-1" });
    cookie = String(setup.headers["set-cookie"]).split(";")[0]!;
  });
  afterAll(() => app.close());

  it("plays a Fortnite cup with manual results only", async () => {
    const created = await req("POST", "/api/tournaments", input("fortnite", {}, ["ignored"]));
    expect(created.statusCode).toBe(201);
    const t = created.json();
    // The server drops what the game cannot use.
    expect(t.options.mapPool).toEqual([]);
    expect(t.settings).toMatchObject({ knife: false, record: false, autoAdvance: false, serverIds: [], password: "" });

    const started = (await req("POST", `/api/tournaments/${t.id}/start`)).json();
    expect(started.status).toBe("running");
    const semis = started.data.matches.filter((m: { round: number; bracket: string }) => m.round === 1 && m.bracket === "winners");
    expect(semis).toHaveLength(2);

    // No launch workflow, no veto.
    expect((await req("GET", `/api/tournaments/${t.id}/matches/${semis[0].id}/plan`)).json().error).toMatch(/outside the panel/);
    expect((await req("POST", `/api/tournaments/${t.id}/matches/${semis[0].id}/launch`, {})).statusCode).toBe(400);
    expect((await req("POST", `/api/tournaments/${t.id}/matches/${semis[0].id}/veto/start`)).json().error).toMatch(/no maps/);

    const result = (match: { id: string; slots: { teamId: string }[] }, w: 0 | 1) =>
      req("POST", `/api/tournaments/${t.id}/matches/${match.id}/result`, {
        maps: [1, 2].map((n) => ({ map: `Game ${n}`, score1: w === 0 ? 10 : 3, score2: w === 0 ? 3 : 10, winnerId: match.slots[w]!.teamId })),
      });
    for (const [i, m] of semis.entries()) expect((await result(m, i === 0 ? 0 : 1)).statusCode).toBe(200);
    const after = (await req("GET", `/api/tournaments/${t.id}`)).json();
    const final = after.data.matches.find((m: { label: string }) => m.label === "Final");
    expect(final.status).toBe("ready");
    expect(final.slots.map((s: { teamId: string }) => s.teamId)).toEqual([semis[0].slots[0].teamId, semis[1].slots[1].teamId]);
    expect((await result(final, 1)).statusCode).toBe(200);
    const done = (await req("GET", `/api/tournaments/${t.id}`)).json();
    expect(done.status).toBe("finished");
  });

  it("records a map result one game at a time", async () => {
    const t = (await req("POST", "/api/tournaments", input("fortnite"))).json();
    const started = (await req("POST", `/api/tournaments/${t.id}/start`)).json();
    const m = started.data.matches.find((x: { status: string }) => x.status === "ready");
    const r1 = await req("POST", `/api/tournaments/${t.id}/matches/${m.id}/map-result`, { map: "Game 1", score1: 5, score2: 2 });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().data.matches.find((x: { id: string }) => x.id === m.id).maps).toHaveLength(1);
  });

  it("lets Warcraft III use its map pool with a veto, and map names with spaces", async () => {
    const pool = GAMES.wc3.maps;
    const t = (await req("POST", "/api/tournaments", input("wc3", {}, pool))).json();
    expect(t.options.mapPool).toEqual(pool);
    expect(t.settings.knife).toBe(false);
    const started = (await req("POST", `/api/tournaments/${t.id}/start`)).json();
    const m = started.data.matches.find((x: { status: string }) => x.status === "ready");
    const v = await req("POST", `/api/tournaments/${t.id}/matches/${m.id}/veto/start`);
    expect(v.statusCode).toBe(200);
    const veto = v.json().data.matches.find((x: { id: string }) => x.id === m.id).veto;
    expect(veto.pool).toEqual(pool);
    const step = await req("POST", `/api/tournaments/${t.id}/matches/${m.id}/veto`, { team: 0, map: "Echo Isles" });
    expect(step.statusCode).toBe(200);
    expect((await req("POST", `/api/tournaments/${t.id}/matches/${m.id}/map-result`, { map: "Last Refuge", score1: 1, score2: 0 })).statusCode).toBe(200);
    // Still no server workflow.
    expect((await req("GET", `/api/tournaments/${t.id}/matches/${m.id}/plan`)).statusCode).toBe(400);
  });

  it("needs a map pool only when the game has maps", async () => {
    const wc3 = (await req("POST", "/api/tournaments", input("wc3", {}, ["Echo Isles"]))).json();
    expect((await req("POST", `/api/tournaments/${wc3.id}/start`)).statusCode).toBe(400);
    const fn = (await req("POST", "/api/tournaments", input("fortnite"))).json();
    expect((await req("POST", `/api/tournaments/${fn.id}/start`)).statusCode).toBe(200);
  });

  it("still validates map names", async () => {
    expect((await req("POST", "/api/tournaments", input("wc3", {}, ["Echo; quit"]))).statusCode).toBe(400);
    expect((await req("POST", "/api/tournaments", input("wc3", {}, [" lead"]))).statusCode).toBe(400);
  });

  it("keeps launching available for Counter-Strike", async () => {
    const t = (await req("POST", "/api/tournaments", input("cs2", {}, ["de_dust2", "de_mirage", "de_inferno"]))).json();
    expect(t.settings).toMatchObject({ knife: true, record: true, autoAdvance: true, serverIds: [1, 2], password: "x" });
  });

  it("does not launch Source games without a workflow (TF2)", async () => {
    const t = (await req("POST", "/api/tournaments", input("tf2", {}, ["cp_badlands", "koth_viaduct", "pl_badwater"]))).json();
    const started = (await req("POST", `/api/tournaments/${t.id}/start`)).json();
    const m = started.data.matches.find((x: { status: string }) => x.status === "ready");
    expect((await req("GET", `/api/tournaments/${t.id}/matches/${m.id}/plan`)).json().error).toMatch(/outside the panel/);
  });
});

// ---------------------------------------------------------------- database

describe("database migration", () => {
  it("keeps existing servers, presets and tournaments when the game CHECK is dropped", () => {
    const db = new DatabaseSync(":memory:");
    migrate(db, 4); // schema before game modules
    expect(() => db.exec("INSERT INTO servers (name, game, host, port) VALUES ('x','minecraft','h',1)")).toThrow(/CHECK/);
    db.exec("INSERT INTO servers (name, game, host, port, rank_chat, log_enabled) VALUES ('old','cs2','127.0.0.1',27015,0,1)");
    db.exec("INSERT INTO presets (name, game, body) VALUES ('p','css','mp_x 1')");
    db.exec("INSERT INTO tournaments (name, game, format, options, settings) VALUES ('t','cs16','single-elim','{}','{}')");
    migrate(db);
    expect(db.prepare("SELECT name, game, rank_chat, log_enabled FROM servers").all()).toEqual([{ name: "old", game: "cs2", rank_chat: 0, log_enabled: 1 }]);
    db.exec("INSERT INTO servers (name, game, host, port) VALUES ('mc','minecraft','h',1)");
    db.exec("INSERT INTO presets (name, game, body) VALUES ('p2','tf2','x')");
    db.exec("INSERT INTO tournaments (name, game, format, options, settings) VALUES ('t2','wc3','single-elim','{}','{}')");
    expect(db.prepare("SELECT COUNT(*) AS n FROM tournaments").get()).toEqual({ n: 2 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM presets").get()).toEqual({ n: 2 });
    db.close();
  });
});

void PLAYER_ACTIONS;
