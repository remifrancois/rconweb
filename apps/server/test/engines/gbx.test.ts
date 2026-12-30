import { afterEach, describe, expect, it, vi } from "vitest";
import { GAMES, type GameId } from "@rcon/shared";
import { gbxDriver, GbxClient, mapSlug } from "../../src/protocols/engines/gbx.js";
import { parseConsole, printValue, stripFormat } from "../../src/protocols/engines/gbx-console.js";
import { raceTime } from "../../src/protocols/engines/gbx-events.js";
import { Double, encodeCall, parseMessage } from "../../src/protocols/engines/gbx-xml.js";
import type { StreamEvent } from "../../src/protocols/types.js";
import { redactSecrets } from "../../src/lib/redact.js";
import { restrictedCommand } from "../../src/services/console-policy.js";
import { renderPlayerAction, renderQuickAction } from "../../src/services/templates.js";
import { Fault, answerXml, fakeGbxServer, frame, greeting, type FakeGbxOptions } from "./gbx.fake.js";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function setup(o: FakeGbxOptions = {}, over: { password?: string; user?: string; timeoutMs?: number } = {}) {
  const srv = await fakeGbxServer(o);
  const client = new GbxClient({ host: "127.0.0.1", port: srv.port, password: "pw", timeoutMs: 1000, ...over });
  cleanups.push(srv.close, () => client.close());
  /** Like the hub: output goes through redactSecrets. */
  const exec = async (c: string) => redactSecrets(await client.exec(c));
  return { srv, client, exec };
}
/** The calls the fake server got, without the ones of the connection itself. */
const sent = (calls: string[]) => calls.filter((c) => !/^(GetVersion|SetApiVersion|EnableCallbacks|GetPlayerList|GetChallengeList|GetMapList)\(/.test(c));

const PLAYERS = [
  { login: "wingman_01", nick: "$f00$oWing$z man", id: 237, ip: "192.0.2.4" },
  { login: "QWxsIG1hZGUgdXAgaWQtXw", nick: "Zoé <b>&\"'", id: 238, spectator: true },
  { login: "relay", nick: "Relay", id: 239, flags: 1100000 },
];
const MAPS = [
  { name: "$f80Été$g n°1", file: "Campaigns\\My maps\\$f80Été n°1.Map.Gbx" },
  { name: "A01-Race", file: "A01-Race.Map.Gbx" },
  { name: "東京", file: "東京.Map.Gbx", uid: "tokyo_uid_1" },
];

const answer = (xml: string) => {
  const m = parseMessage(Buffer.from(xml));
  return m.type === "answer" ? m.value : m;
};

describe("XML-RPC", () => {
  it("reads every type, CDATA, entities and bare strings", () => {
    const v = answer(`<?xml version="1.0"?><methodResponse><params><param><value><struct>
      <member><name>a</name><value><i4>-5</i4></value></member>
      <member><name>b</name><value><double>0.5</double></value></member>
      <member><name>c</name><value><boolean>1</boolean></value></member>
      <member><name>d</name><value><array><data><value>bare &amp; &#233;&#x1F3C1;</value><value><string/></value><value/></data></array></value></member>
      <member><name>e</name><value><string><![CDATA[<b>&amp;]]></string></value></member>
      <member><name>__proto__</name><value><string>x</string></value></member>
    </struct></value></param></params></methodResponse>`);
    expect(JSON.parse(JSON.stringify(v))).toMatchObject({ a: -5, b: 0.5, c: true, d: ["bare & é🏁", "", ""], e: "<b>&amp;" });
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });

  it("refuses declarations, unknown entities stay text, bad code points are replaced", () => {
    const bomb = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><methodResponse><params><param><value>&a;</value></param></params></methodResponse>';
    expect(() => parseMessage(Buffer.from(bomb))).toThrow(/declarations/);
    expect(answer("<methodResponse><params><param><value>&a; &#0; &#xD800; &#x110000;</value></param></params></methodResponse>")).toBe("&a; \ufffd \ufffd \ufffd");
  });

  it("limits depth, count and size, and refuses broken documents", () => {
    const nest = (n: number) => `<methodResponse><params><param>${"<value><array><data>".repeat(n)}${"</data></array></value>".repeat(n)}</param></params></methodResponse>`;
    expect(() => answer(nest(20))).not.toThrow();
    expect(() => answer(nest(5000))).toThrow(/deeply/);
    expect(() => answer(`<methodResponse><params><param><value><array><data>${"<value/>".repeat(200_001)}</data></array></value></param></params></methodResponse>`)).toThrow(/too many/);
    expect(() => parseMessage(Buffer.alloc(4 * 1024 * 1024 + 1, 32))).toThrow(/too large/);
    for (const bad of ["", "hello", "<methodResponse>", "<methodResponse><params><param><value><int>x</int></value></param></params></methodResponse>", "<methodResponse><params><param><value><int>1</value>", "<html></html>", "<methodResponse><params><param><value><evil>1</evil></value></param></params></methodResponse>"]) {
      expect(() => parseMessage(Buffer.from(bad)), bad).toThrow(/malformed/);
    }
  });

  it("escapes what it sends, in UTF-8", () => {
    const xml = encodeCall("Echo", ["</string></value>&\"é", new Double(1), true]).toString("utf8");
    expect(xml).toContain("<string>&lt;/string&gt;&lt;/value&gt;&amp;&quot;é</string>");
    expect(xml).toContain("<double>1.000000</double>");
    // U+013C ends with the byte of "<" when it is cut to latin1.
    expect(encodeCall("Echo", ["\u013c"]).includes(Buffer.from("\u013c", "utf8"))).toBe(true);
    expect(() => encodeCall("Echo", ["\u0001"])).toThrow(/Control/);
    expect(() => encodeCall("Echo", [2 ** 31])).toThrow(/32 bits/);
  });
});

describe("console syntax", () => {
  it("reads strings, numbers, booleans and lists", () => {
    expect(parseConsole(' Kick  "a b" -3 0.5 true ["x", [1,2] ,""] ')).toEqual({ name: "Kick", args: ["a b", -3, new Double(0.5), true, ["x", [1, 2], ""]] });
    expect(parseConsole('A "say ""hi""" "C:\\maps\\"')).toEqual({ name: "A", args: ['say "hi"', "C:\\maps\\"] });
    expect(parseConsole("GetStatus")).toEqual({ name: "GetStatus", args: [] });
  });

  it("refuses everything else", () => {
    for (const bad of ["", '"Kick"', "Kick()", 'Kick "a', 'Kick "a"b', "A [1", "A [1 2]", "A [1,,2]", "A [[[[[1]]]]]", 'A "x"\nQuitGame', "A \u0000", `A ${"1 ".repeat(1001)}`]) {
      expect(() => parseConsole(bad), bad).toThrow();
    }
  });

  it("strips formatting and prints answers", () => {
    expect(stripFormat("$f00R$0f0G$z $o$iB$$5 $l[http://example.com]link$l $<a$> $F5x$")).toBe("RG B$5 link a x");
    expect(stripFormat("$l[".repeat(20_000)).length).toBe(20_000);
    expect(printValue({ Name: "$f00A", FileName: "$f00A.Gbx", List: [1, { X: true }], None: [] })).toBe("Name: A\nFileName: $f00A.Gbx\nList:\n  - 1\n  - X: true\nNone:\n  (empty list)");
    expect(raceTime(83_045)).toBe("1:23.045");
    expect(mapSlug("$f80Été$g n°1 / ../x")).toBe("Ete_n_1_x");
  });
});

describe("connection", () => {
  it("logs in, sets the API version and runs a method", async () => {
    const { srv, client } = await setup({ pieces: 3 });
    expect(await client.exec("GetStatus")).toBe("Code: 4\nName: Running - Play");
    expect(client.connected).toBe(true);
    expect(srv.calls).toEqual(["GetVersion()", 'SetApiVersion("2022-03-21")', "GetStatus()"]);
    expect(srv.logins).toBe(1);
  });

  it("does not ask Forever for an API version", async () => {
    const { srv, client } = await setup({ forever: true });
    await client.exec("GetStatus");
    expect(srv.calls).toEqual(["GetVersion()", "GetStatus()"]);
  });

  it("reports a wrong password or user once, without the password", async () => {
    for (const over of [{ password: "s3cret" }, { user: "Nobody" }]) {
      const { srv, client } = await setup({}, over);
      const e = await client.exec("GetStatus").catch((x: Error) => x.message);
      expect(e).toMatch(/authentication failed/);
      expect(e).not.toContain("s3cret");
      expect(client.connected).toBe(false);
      expect(srv.logins).toBe(1);
      expect(srv.calls).toEqual([]);
    }
    expect(() => new GbxClient({ host: "127.0.0.1", port: 1, password: "a\nb" })).toThrow(/control/);
  });

  it("refuses other protocols, and explains a server that hangs up", async () => {
    for (const hello of [greeting("GBXRemote 1"), Buffer.from("SSH-2.0-x\r\n"), Buffer.from([0xff, 0xff, 0xff, 0x7f])]) {
      const { client } = await setup({ hello });
      await expect(client.connect()).rejects.toThrow(/does not speak/);
    }
    const { client } = await setup({ hello: null });
    await expect(client.connect()).rejects.toThrow(/xmlrpc_allowremote/);
    const silent = await setup({ hello: Buffer.alloc(0) }, { timeoutMs: 50 });
    await expect(silent.client.connect()).rejects.toThrow(/timed out/);
    await expect(new GbxClient({ host: "127.0.0.1", port: 1, password: "x", timeoutMs: 500 }).connect()).rejects.toThrow();
  });

  it("matches answers to calls, whatever their order", async () => {
    const held: Buffer[] = [];
    const { client } = await setup({
      replies: {
        GetA: (_, h) => void held.push(frame(h, answerXml("A"))),
        GetB: (_, h) => Buffer.concat([frame(h, answerXml("B")), frame(0x90000000, answerXml("nobody asked")), ...held]),
      },
    });
    await client.connect();
    expect(await Promise.all([client.exec("GetA"), client.exec("GetB")])).toEqual(["A", "B"]);
  });

  it("reads a big answer in many pieces, with any text", async () => {
    const big = "é東🏁<&>".repeat(20_000);
    const { client } = await setup({ replies: { GetBig: () => big }, pieces: 60_001 });
    expect(await client.exec("GetBig")).toBe(big);
  });

  it("rejects bad sizes, broken answers, silence and a lost connection", async () => {
    const bad: [string, FakeGbxOptions["replies"], RegExp][] = [
      ["lying length", { GetX: (_, h) => frame(h, "x", 0x7fffffff) }, /bad size/],
      ["empty", { GetX: (_, h) => frame(h, "") }, /bad size/],
      ["broken XML", { GetX: (_, h) => frame(h, "<methodResponse><params>") }, /malformed/],
      ["dropped", { GetX: () => null }, /closed|ECONNRESET/],
      ["silent", { GetX: () => undefined }, /did not answer/],
      ["fault", { GetX: () => new Fault("Permission denied.") }, /refused GetX: Permission denied/],
    ];
    for (const [label, replies, error] of bad) {
      const { client } = await setup({ replies }, { timeoutMs: 100 });
      const e = await client.exec("GetX").catch((x: Error) => x);
      expect((e as Error).message, label).toMatch(error);
      expect((e as Error).message, label).not.toMatch(/authentication failed/);
    }
  });

  it("closes everything", async () => {
    const { srv, client } = await setup({ replies: { GetX: () => undefined } });
    await client.connect();
    const pending = client.exec("GetX");
    pending.catch(() => undefined);
    await vi.waitFor(() => expect(srv.calls).toContain("GetX()"));
    client.close();
    await expect(pending).rejects.toThrow(/closed/);
    await expect(client.exec("GetStatus")).rejects.toThrow(/closed/);
    await vi.waitFor(() => expect(srv.open).toBe(0));
    const other = await setup();
    const opening = other.client.connect();
    other.client.close();
    await expect(opening).rejects.toThrow(/closed/);
  });

  it("keeps its own methods and unknown words out of the console", async () => {
    const { srv, client } = await setup();
    for (const c of ['Authenticate "Admin" "x"', "EnableCallbacks false", 'SetApiVersion "x"', "system.multicall []"]) await expect(client.exec(c), c).rejects.toThrow(/managed by the panel/);
    await expect(client.exec("status")).rejects.toThrow(/Unknown command/);
    await expect(client.exec("constructor")).rejects.toThrow(/Unknown command/);
    await expect(client.exec("Kick bob")).rejects.toThrow(/double quotes/);
    expect(srv.calls).toEqual([]);
  });
});

describe.each<[GameId, boolean]>([["tmf", true], ["tm2020", false]])("%s", (game, forever) => {
  it("reads the status", async () => {
    const { exec } = await setup({ forever, players: PLAYERS, maps: MAPS, serverName: "$o$f00My$z Sërver", joinPassword: "x" });
    const r = await gbxDriver.status!(exec, GAMES[game].name);
    expect(r.info).toMatchObject({ name: "My Sërver", map: "0_Ete_n_1", players: 2, maxPlayers: 32, visibility: "private", game: GAMES[game].name });
    expect(r.info.version).toContain(forever ? "2.11.26" : "3.3.0");
    const empty = await setup({ forever });
    expect((await gbxDriver.status!(empty.exec, "x")).info).toMatchObject({ map: "", players: 0, visibility: "public" });
  });

  it("lists maps and changes map by its place and name", async () => {
    const { srv, exec } = await setup({ forever, maps: MAPS });
    const maps = await gbxDriver.maps!(exec);
    expect(maps).toEqual(["0_Ete_n_1", "1_A01-Race", "2_tokyo_uid_1"]);
    const jump = (i: number) => (forever ? ["GetCurrentChallengeIndex()", `SetNextChallengeIndex(${i})`, "NextChallenge()"] : [`JumpToMapIndex(${i})`]);
    for (const [wanted, i] of [[maps[2]!, 2], ["A01-Race", 1], ["0", 0], ["9_A01-Race", 1]] as const) {
      srv.calls.length = 0;
      const [line] = renderQuickAction("changelevel", game, { map: wanted });
      await exec(line!);
      expect(sent(srv.calls), wanted).toEqual(jump(i));
      expect(srv.state.current).toBe(i);
    }
    srv.calls.length = 0;
    await exec("map 1");
    expect(sent(srv.calls)).toEqual(forever ? ["GetCurrentChallengeIndex()", "RestartChallenge()"] : ["JumpToMapIndex(1)"]);
    await expect(exec("map 7_Gone")).rejects.toThrow(/not in the server's map list/);
    expect(await exec("maps")).toContain("FileName: Campaigns\\My maps\\$f80Été n°1.Map.Gbx");
  });

  it("reads lists longer than a page", async () => {
    const { exec } = await setup({ forever, maps: Array.from({ length: 200 }, (_, i) => ({ name: `M${i}`, file: `${i}.Gbx` })) });
    const maps = await gbxDriver.maps!(exec);
    expect(maps).toHaveLength(200);
    expect(maps[199]).toBe("199_M199");
  });

  it("refuses to guess between maps with the same name", async () => {
    const { exec } = await setup({ forever, maps: [MAPS[1]!, MAPS[1]!] });
    await expect(exec("map A01-Race")).rejects.toThrow(/Several maps/);
    await exec("map 1_A01-Race");
  });

  it("lists players", async () => {
    const { exec } = await setup({ forever, players: PLAYERS });
    expect(await gbxDriver.players!(exec)).toEqual([
      { userId: 237, name: "Wing man", steamId: "wingman_01", ip: "192.0.2.4", ping: null, time: null, score: null, bot: false, state: null },
      { userId: 238, name: "Zoé <b>&\"'", steamId: "QWxsIG1hZGUgdXAgaWQtXw", ip: null, ping: null, time: null, score: null, bot: false, state: "spectator" },
    ]);
  });

  it("survives a player named after a secret setting", async () => {
    const nick = 'rcon_password "x" rcon_password= rcon_passwordis';
    const { exec } = await setup({ forever, players: [{ login: "a", nick, id: 1 }] });
    expect((await gbxDriver.players!(exec))[0]!.name).toBe(nick);
  });

  it("kicks and bans, and values cannot escape", async () => {
    const { srv, exec } = await setup({ forever, players: PLAYERS });
    const act = (action: "kick" | "ban", reason: string, minutes?: number) => renderPlayerAction(game, "none", { action, name: "x", steamId: "wingman_01", reason, minutes });
    const evil = 'x" ; QuitGame\n"</string></value><value>\u0122\u010a\\ &amp; é';
    const [kick, ...none] = act("kick", evil);
    expect(none).toEqual([]);
    await exec(kick!);
    expect(sent(srv.calls)).toEqual([`Kick("wingman_01",${JSON.stringify("x' , QuitGame '</string></value><value>\u0122\u010a\\ &amp, é")})`]);
    srv.calls.length = 0;
    await exec(act("ban", "bad\\", 0)[0]!);
    expect(sent(srv.calls)).toEqual(['BanAndBlackList("wingman_01","bad\\\\",true)']);
    expect(srv.state.saved).toEqual(["wingman_01"]);
    // Already on the black list: still kicked.
    expect(await exec(act("ban", "again", 0)[0]!)).toContain("already");
    expect(() => renderPlayerAction(game, "none", { action: "kick", steamId: 'a" "b' })).toThrow();
  });

  it("refuses a timed ban instead of making it permanent", async () => {
    const { srv, exec } = await setup({ forever, players: PLAYERS });
    const [line] = renderPlayerAction(game, "none", { action: "ban", steamId: "wingman_01", minutes: 30 });
    await expect(exec(line!)).rejects.toThrow(/permanent/);
    await expect(exec('ban "wingman_01"')).rejects.toThrow(/Write/);
    expect(sent(srv.calls)).toEqual([]);
  });

  it("bans a player who left, lists bans and removes them", async () => {
    const { srv, exec } = await setup({ forever, players: PLAYERS });
    expect(await exec('ban "gone" 0 "r"')).toMatch(/not on the server.*Black list saved/);
    await exec('ban "wingman_01" 0 "r"');
    expect(await gbxDriver.bans!(exec)).toEqual([{ kind: "id", value: "gone", minutes: null }, { kind: "id", value: "wingman_01", minutes: null }]);
    for (const login of ["gone", "wingman_01"]) for (const c of gbxDriver.unban!("id", login)) await exec(c);
    expect(srv.state).toMatchObject({ banned: [], black: [], saved: [] });
    await expect(exec('unban "gone"')).rejects.toThrow(/not banned/);
    expect(await gbxDriver.bans!(exec)).toEqual([]);
    for (const v of ['a" "b', "a b", "", "a\n"]) expect(() => gbxDriver.unban!("id", v), v).toThrow(/Invalid/);
    expect(() => gbxDriver.unban!("ip", "192.0.2.1")).toThrow();
  });

  it("says when a ban stays or cannot be saved", async () => {
    const denied = await setup({ forever, players: PLAYERS, replies: { UnBlackList: () => new Fault("Permission denied.") } });
    await denied.exec('ban "wingman_01" 0 "r"');
    await expect(denied.exec('unban "wingman_01"')).rejects.toThrow(/Permission denied/);
    const names: unknown[] = [];
    const file = await setup({ forever, replies: { SaveBlackList: ([n]) => (names.push(n), new Fault("Unable to write the black list file.")) } });
    expect(await file.exec('ban "gone" 0 "r"')).toContain("could not be saved");
    expect(names).toEqual(["", "blacklist.txt"]);
  });

  it("finds players with a local network login", async () => {
    const login = "bob/192.0.2.7:2350";
    const { srv, exec } = await setup({ forever, players: [{ login, nick: "Bob", id: 1 }] });
    const [bob] = await gbxDriver.players!(exec);
    expect(bob!.steamId).toBe("bob-192.0.2.7-2350");
    await exec(renderPlayerAction(game, "none", { action: "kick", steamId: bob!.steamId!, reason: "r" })[0]!);
    expect(srv.calls.at(-1)).toBe(`Kick("${login}","r")`);
    await exec(renderPlayerAction(game, "none", { action: "ban", steamId: bob!.steamId!, reason: "r" })[0]!);
    expect((await gbxDriver.bans!(exec))[0]!.value).toBe(login);
    await exec(gbxDriver.unban!("id", login)[0]!);
    expect(srv.state.black).toEqual([]);
  });

  it("runs the quick actions and the chat", async () => {
    const { srv, exec } = await setup({ forever, maps: MAPS, replies: { SetServerPassword: () => true, QuitGame: () => true } });
    for (const [id, params] of [["say", { message: 'Hé "you" <3' }], ["restart", { seconds: 1 }], ["password", { password: "a b" }], ["shutdown", {}]] as const) {
      for (const c of renderQuickAction(id, game, params)) expect(await exec(c)).toBe("true");
    }
    expect(sent(srv.calls)).toEqual(['ChatSendServerMessage("Hé \'you\' <3")', forever ? "RestartChallenge()" : "RestartMap()", 'SetServerPassword("a b")', "QuitGame()"]);
  });

  it("follows chat and events until close", async () => {
    const { srv, client } = await setup({ forever, players: PLAYERS });
    const events: StreamEvent[] = [];
    await client.stream((e) => events.push(e));
    await client.stream((e) => events.push(e));
    expect(srv.calls.filter((c) => c.startsWith("EnableCallbacks"))).toHaveLength(1);
    const ns = forever ? "TrackMania" : "ManiaPlanet";
    srv.push(`${ns}.PlayerChat`, [237, "wingman_01", "$f00gg <all>\n", false]);
    srv.push(`${ns}.PlayerChat`, [0, "server", "welcome", false]);
    srv.push(`${ns}.PlayerInfoChanged`, [{ Login: "new", NickName: "$iNew", PlayerId: 240 }]);
    srv.push(`${ns}.PlayerConnect`, ["new", true]);
    srv.raw(frame(8, "<broken"));
    srv.push(`${ns}.PlayerChat`, []);
    srv.push(`${ns}.PlayerDisconnect`, ["new", "timeout"]);
    srv.push(`${ns}.${forever ? "BeginChallenge" : "BeginMap"}`, [{ Name: "$oA01" }]);
    srv.push("TrackMania.PlayerFinish", [237, "wingman_01", 0]);
    srv.push("TrackMania.PlayerFinish", [237, "wingman_01", 45_123]);
    srv.push(`${ns}.StatusChanged`, [4, "Running - Play"]);
    await vi.waitFor(() => expect(events).toHaveLength(7));
    expect(events).toEqual([
      { kind: "chat", name: "Wing man", message: "gg <all>", steamId: "wingman_01" },
      { kind: "log", text: "Server: welcome" },
      { kind: "log", text: "New (new) joined as a spectator" },
      { kind: "log", text: "New (new) left: timeout" },
      { kind: "log", text: "Map started: A01" },
      { kind: "log", text: "Wing man (wingman_01) finished: 0:45.123" },
      { kind: "log", text: "Server status: Running - Play" },
    ]);
    // A lost connection is noticed, and following goes on after the next call.
    srv.drop();
    await vi.waitFor(() => expect(client.connected).toBe(false));
    await client.exec("GetStatus");
    srv.push(`${ns}.ServerStart`, []);
    await vi.waitFor(() => expect(events).toHaveLength(8));
    client.close();
    srv.push(`${ns}.ServerStop`, []);
    await vi.waitFor(() => expect(srv.open).toBe(0));
    expect(events).toHaveLength(8);
  });

  it("keeps the dangerous methods for admins", () => {
    for (const c of ["QuitGame", "quitgame", "  StopServer", 'ChangeAuthPassword "Admin" "x"', 'Authenticate "SuperAdmin" "x"', 'CallVote "<xml>"', 'WriteFile "x" "y"', 'LoadMatchSettings "x"', 'Echo "a;QuitGame" ""']) {
      expect(restrictedCommand(c, game), c).toBeTruthy();
    }
    for (const c of ['kick "a" "b"', 'ban "a" 0 "b"', "GetStatus", 'map "1_A"', 'ChatSendServerMessage "hi"', "SetMaxPlayers 16"]) expect(restrictedCommand(c, game), c).toBeNull();
    if (!forever) expect(restrictedCommand('SetScriptName "x"', game)).toBeTruthy();
  });
});
