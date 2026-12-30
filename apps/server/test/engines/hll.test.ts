import { afterEach, describe, expect, it, vi } from "vitest";
import { GAMES } from "@rcon/shared";
import { HllFrameDecoder, HllRconClient, LogFollower, hllDriver, parseLogLine } from "../../src/protocols/engines/hll.js";
import { parseLine, splitLine } from "../../src/protocols/engines/hll-console.js";
import type { StreamEvent } from "../../src/protocols/types.js";
import { restrictedCommand } from "../../src/services/console-policy.js";
import { renderPlayerAction, renderQuickAction } from "../../src/services/templates.js";
import { FakeHll, frame } from "./hll.fake.js";

const PASSWORD = 'pä"ss wörd';
const ID = "76561190000000001";
const open: { stop(): unknown }[] = [];

async function setup(opts: { password?: string; timeoutMs?: number; pollMs?: number; prepare?: (f: FakeHll) => void } = {}) {
  const fake = new FakeHll(PASSWORD);
  opts.prepare?.(fake);
  const port = await fake.start();
  const client = new HllRconClient({ host: "127.0.0.1", port, password: opts.password ?? PASSWORD, timeoutMs: opts.timeoutMs ?? 1000, pollMs: opts.pollMs ?? 20 });
  open.push({ stop: () => client.close() }, fake);
  return { fake, client, port, exec: (c: string) => client.exec(c) };
}

afterEach(async () => {
  for (const o of open.splice(0)) await o.stop();
});

describe("Hell Let Loose connection", () => {
  it("logs in with the key and token the server gives", async () => {
    const { fake, client } = await setup();
    expect(client.connected).toBe(false);
    await client.connect();
    expect(client.connected).toBe(true);
    await client.exec("GetAdminGroups");
    expect(fake.names()).toEqual(["ServerConnect", "Login", "GetAdminGroups"]);
    expect(fake.seen.map((s) => s.token.length)).toEqual([0, 0, 32]);
    // Only ServerConnect travels as readable JSON.
    expect(fake.raw.map((b) => b[0] === 0x7b)).toEqual([true, false, false]);
  });

  it("rejects a wrong password once, without quoting it", async () => {
    const { fake, client } = await setup({ password: "wrong-secret" });
    const e = await client.exec("status").catch((x: Error) => x);
    expect((e as Error).message).toContain("authentication failed");
    expect((e as Error).message).not.toContain("wrong-secret");
    expect(fake.logins).toBe(1);
    expect(client.connected).toBe(false);
    expect(() => new HllRconClient({ host: "h", port: 1, password: "a\nb" })).toThrow(/control characters/);
  });

  it("recognises a server with the old protocol before sending the password", async () => {
    const { fake, client } = await setup({ prepare: (f) => (f.greeting = Buffer.from([0x3a, 0x58, 0x2e, 0x20])) });
    await expect(client.connect()).rejects.toThrow(/current Hell Let Loose RCON/);
    expect(fake.seen).toEqual([]);
  });

  it("reads answers cut anywhere, and several commands at once", async () => {
    const { client } = await setup({ prepare: (f) => (f.chunk = 7) });
    const [a, b] = await Promise.all([client.exec("GetServerInformation Name=session"), client.exec("players")]);
    expect(JSON.parse(a)).toMatchObject({ serverName: "Démo HLL" });
    expect(b).toContain(`${ID}  Jérôme ☂`);
  });

  it("refuses a lying length without waiting for it", async () => {
    const { client } = await setup({ prepare: (f) => (f.answers.GetAdminUsers = (_b, s, id) => (s.write(frame(id, Buffer.from("{}"), 0xffffffff)), null)) });
    await expect(client.exec("GetAdminUsers")).rejects.toThrow(/too much output/);
    expect(client.connected).toBe(false);
    const d = new HllFrameDecoder();
    expect(d.push(frame(1, Buffer.from("ab"), 5))).toEqual([]);
    expect(d.push(Buffer.from("cde")).map((f) => f.body.toString())).toEqual(["abcde"]);
  });

  it.each([
    ["not JSON", (f: FakeHll) => (f.answers.GetAdminUsers = (_b, s, id) => (s.write(frame(id, Buffer.from("garbage"))), null)), /Unexpected answer/],
    ["a bad magic", (f: FakeHll) => (f.answers.GetAdminUsers = (_b, s, id) => (s.write(frame(id, Buffer.from("{}"), 2, 1)), null)), /does not speak/],
    ["a dropped connection", (f: FakeHll) => (f.answers.GetAdminUsers = (_b, s) => (s.destroy(), null)), /closed|ECONNRESET/],
    ["silence", (f: FakeHll) => (f.answers.GetAdminUsers = () => null), /timed out/],
  ])("rejects the pending command on %s, then connects again", async (_name, prepare, error) => {
    const { client } = await setup({ timeoutMs: 150, prepare });
    await expect(client.exec("GetAdminUsers")).rejects.toThrow(error);
    expect(client.connected).toBe(false);
    expect(await client.exec("GetAdminGroups")).toBe("OK");
  });

  it("reports a refused command and keeps the connection", async () => {
    const { client } = await setup({ prepare: (f) => (f.answers.KickPlayer = () => ({ status: 400, message: "Player not found" })) });
    await expect(client.exec(`kick ${ID} "bye"`)).rejects.toThrow("KickPlayer failed: Player not found (400)");
    expect(client.connected).toBe(true);
  });

  it("says a lost session is not a wrong password", async () => {
    const { client } = await setup({ prepare: (f) => (f.answers.GetAdminUsers = () => ({ status: 401 })) });
    const e = (await client.exec("GetAdminUsers").catch((x: Error) => x)) as Error;
    expect(e.message).toMatch(/session/);
    expect(e.message).not.toContain("authentication failed");
  });

  it("closes everything", async () => {
    const { fake, client } = await setup({ prepare: (f) => (f.answers.GetAdminUsers = () => null) });
    await client.connect();
    const pending = client.exec("GetAdminUsers");
    pending.catch(() => undefined);
    await vi.waitFor(() => expect(fake.names()).toContain("GetAdminUsers"));
    client.close();
    await expect(pending).rejects.toThrow(/closed by client/);
    await vi.waitFor(() => expect(fake.sockets.size).toBe(0));
  });
});

describe("Hell Let Loose console", () => {
  it("parses strictly", () => {
    expect(splitLine('Name=session Reason="a b=c" x')).toEqual([{ key: "Name", text: "session" }, { key: "Reason", text: "a b=c" }, { key: null, text: "x" }]);
    expect(parseLine("SAY hello a=b all").requests).toEqual([{ name: "MessageAllPlayers", body: { Message: "hello a=b all" } }]);
    expect(parseLine("setmapshuffleenabled enable=TRUE").requests).toEqual([{ name: "SetMapShuffleEnabled", body: { Enable: true } }]);
    for (const bad of [
      "", "quit", "constructor", "__proto__", "map", "map a b", "map a;b", 'say "a" b', 'say "a', 'say a"b', 'say ""', "players x",
      `kick ${ID}`, 'kick "a b" "x"', `ban ${ID} "x"`, `ban ${ID} -1 "x"`, `ban ${ID} 1.5 "x"`, `ban ${ID} 1h "x"`,
      "KickPlayer", `KickPlayer PlayerId=${ID}`, `KickPlayer PlayerId=${ID} Reason=a Reason=b`, `KickPlayer PlayerId=${ID} Reason=a Extra=1`,
      `KickPlayer PlayerId=${ID} Reason="a"b`, "SetVipSlotCount VipSlotCount=many", "SetMapShuffleEnabled Enable=1", "GetAdminUsers now",
      "GetClientReferenceData Command=Nope", "Login password", "ServerConnect", "say a\nmap foy", "say a\u0000", `say ${"é".repeat(5000)}`,
    ]) expect(() => parseLine(bad), bad).toThrow();
  });

  it("encodes text as JSON, whatever is in it", async () => {
    const { fake, client } = await setup();
    await client.exec('say "Ça va \\ ŝŧōp {\\"Name\\" 🎖"'.replace(/\\"/g, "'"));
    expect(fake.last("MessageAllPlayers")!.body).toEqual({ Message: "Ça va \\ ŝŧōp {'Name' 🎖" });
    expect(await client.exec("help")).toContain("TemporaryBanPlayer PlayerId=... Duration=<number>");
  });

  it("runs the moderation and quick action templates", async () => {
    const { fake, client } = await setup();
    const run = async (lines: string[]) => {
      for (const l of lines) expect(await client.exec(l)).toBe("OK");
    };
    const reason = 'bye" 0 "x\nmap foy_warfare; AddAdmin \\';
    const clean = "bye' 0 'x map foy_warfare, AddAdmin \\";
    await run(renderPlayerAction("hll", "none", { action: "kick", steamId: ID, name: 'a" b', reason }));
    expect(fake.last("KickPlayer")!.body).toEqual({ PlayerId: ID, Reason: clean });
    await run(renderPlayerAction("hll", "none", { action: "ban", steamId: ID, minutes: 0, reason }));
    expect(fake.last("PermanentBanPlayer")!.body).toEqual({ PlayerId: ID, Reason: clean, AdminName: "RCON" });
    expect(fake.names()).not.toContain("TemporaryBanPlayer");
    await run(renderPlayerAction("hll", "none", { action: "ban", steamId: ID, minutes: 90, reason: "x" }));
    expect(fake.last("TemporaryBanPlayer")!.body).toEqual({ PlayerId: ID, Duration: 2, Reason: "x", AdminName: "RCON" });
    expect(fake.names().filter((n) => n === "PermanentBanPlayer")).toHaveLength(1);
    await run(renderPlayerAction("hll", "none", { action: "psay", steamId: ID, message: "Zoé" }));
    expect(fake.last("MessagePlayer")!.body).toEqual({ PlayerId: ID, Message: "Zoé" });
    await run(renderPlayerAction("hll", "none", { action: "slay", steamId: ID }));
    expect(fake.names()).toContain("PunishPlayer");
    await run(renderQuickAction("changelevel", "hll", { map: "foy_warfare" }));
    expect(fake.last("ChangeMap")!.body).toEqual({ MapName: "foy_warfare" });
    await run(renderQuickAction("say", "hll", { message: "hi" }));
    expect(() => renderPlayerAction("hll", "none", { action: "kick", steamId: `${ID} "x"` })).toThrow();
    expect(fake.names()).not.toContain("AddAdmin");
  });

  it("keeps admin changes for admins, however they are typed", () => {
    for (const l of ["AddAdmin PlayerId=1 AdminGroup=owner", " addadmin  PlayerId=1", "REMOVEADMIN PlayerId=1", '"AddAdmin" x']) expect(restrictedCommand(l, "hll"), l).toBeTruthy();
    for (const l of [...GAMES.hll.commands, `kick ${ID} "x"`]) expect(restrictedCommand(l, "hll"), l).toBeNull();
  });
});

describe("Hell Let Loose driver", () => {
  it("reads players, status, maps and bans", async () => {
    const { exec } = await setup();
    const players = await hllDriver.players!(exec);
    expect(players).toHaveLength(3);
    expect(players[0]).toMatchObject({ name: "Jérôme ☂", steamId: ID, score: 200, state: "Allies ABLE", ip: null });
    expect(players[1]).toMatchObject({ name: 'x" ; quit', steamId: "0123456789abcdef0123456789abcdef", state: "Axis" });
    expect(players[2]).toMatchObject({ score: null, state: null });
    const { info, ping } = await hllDriver.status!(exec, "Hell Let Loose");
    expect(info).toMatchObject({ name: "Démo HLL", map: "foy_warfare", game: "Hell Let Loose (Warfare)", players: 64, maxPlayers: 100, visibility: "private", version: "1128031" });
    expect(ping).toBeGreaterThanOrEqual(0);
    expect(await hllDriver.maps!(exec)).toEqual(["foy_warfare", "utahbeach_warfare", "PHL_L_1944_Warfare"]);
    const bans = await hllDriver.bans!(exec);
    expect(bans[0]).toMatchObject({ kind: "id", value: "76561190000000003" });
    expect(bans[0]!.minutes).toBeGreaterThan(118);
    expect(bans[0]!.minutes).toBeLessThanOrEqual(120);
    expect(bans[1]).toEqual({ kind: "id", value: "0123456789abcdef0123456789abcdef", minutes: null });
  });

  it("lifts a ban from whichever list has it", async () => {
    const { fake, client } = await setup();
    const [line] = hllDriver.unban!("id", ID);
    fake.answers.RemoveTemporaryBan = () => ({ status: 400, message: "Not banned" });
    expect(await client.exec(line!)).toBe("OK");
    fake.answers.RemovePermanentBan = () => ({ status: 400, message: "Not banned" });
    await expect(client.exec(line!)).rejects.toThrow(/Not banned/);
    expect(() => hllDriver.unban!("ip", "192.0.2.1")).toThrow();
    expect(() => hllDriver.unban!("id", "1 2")).toThrow();
  });

  it("fails cleanly on answers of the wrong shape", async () => {
    for (const bad of ["", "[]", "null", "{", "[".repeat(100_000)]) await expect(hllDriver.players!(async () => bad), bad.slice(0, 5)).rejects.toThrow(/Unexpected/);
    expect(await hllDriver.players!(async () => '{"players":{"length":9}}')).toEqual([]);
  });
});

describe("Hell Let Loose log", () => {
  const entry = (age: string, epoch: number, text: string) => ({ timestamp: "2025.04.06-15:24:23:369", message: `[${age} (${epoch})] ${text}` });

  it("tells chat from the other lines", () => {
    // Formats from the tests of go-hll-rcon and hllrcon.
    expect(parseLogLine(`CHAT[Unit][[TAG] Zoé (x)(Axis/${ID})]: gg: hat Spaß`)).toEqual({ kind: "chat", name: "[TAG] Zoé (x)", message: "gg: hat Spaß", steamId: ID, teamOnly: true });
    // Neither a name nor a message can speak for someone else.
    expect(parseLogLine(`CHAT[Team][Eve(Allies/${ID})]: x(Allies/76561190000000009)]: I cheat`).kind).toBe("log");
    expect(parseLogLine(`CONNECTED CHAT[Team][A(Allies/${ID})]: x (1)`).kind).toBe("log");
    const long = `CHAT[Team][${"(Allies/".repeat(20_000)}`;
    const started = performance.now();
    parseLogLine(long);
    expect(performance.now() - started).toBeLessThan(200);
  });

  it("never repeats a line, and keeps equal lines of the same second", () => {
    const got: StreamEvent[] = [];
    let now = 1_000_000;
    const f = new LogFollower((e) => got.push(e), () => now);
    const read = (entries: unknown[], silent = false) => {
      const r = f.request();
      f.read(JSON.stringify({ entries }), silent);
      return (r.body as { LogBackTrackTime: number }).LogBackTrackTime;
    };
    const old = entry("1.2 sec", 100, "CONNECTED A (1)");
    expect(read([old], true)).toBe(60);
    now += 5000;
    const gg = (age: string) => entry(age, 104, `CHAT[Team][A(Allies/${ID})]: gg`);
    expect(read([entry("6.2 sec", 100, "CONNECTED A (1)"), gg("1 ms"), "junk", { message: 5 }])).toBe(35);
    read([gg("5 sec"), gg("5 sec"), entry("1 ms", 109, "KICK: [A] has been kicked. [two\nlines]")]);
    read([gg("9 sec")]);
    read([gg("9 sec"), gg("9 sec")]);
    expect(got.map((e) => (e.kind === "chat" ? e.message : e.text))).toEqual(["gg", "gg", "KICK: [A] has been kicked. [two lines]"]);
    now += 3_600_000;
    expect(read([])).toBe(600);
  });

  it("follows the server until close()", async () => {
    const { fake, client } = await setup();
    const got: StreamEvent[] = [];
    fake.log = [entry("9 sec", 90, "CONNECTED Old (1)")];
    await client.stream!((e) => got.push(e));
    await client.stream!((e) => got.push(e));
    fake.log = [entry("10 sec", 90, "CONNECTED Old (1)"), entry("1 ms", 100, "CONNECTED New (2)")];
    await vi.waitFor(() => expect(got).toEqual([{ kind: "log", text: "CONNECTED New (2)" }]));
    // One refused read doesn't stop it.
    fake.answers.GetAdminLog = () => ({ status: 500 });
    await new Promise((r) => setTimeout(r, 60));
    delete fake.answers.GetAdminLog;
    fake.log.push(entry("1 ms", 101, `CHAT[Team][A(Allies/${ID})]: salut`));
    await vi.waitFor(() => expect(got).toHaveLength(2));
    client.close();
    const reads = fake.seen.length;
    await new Promise((r) => setTimeout(r, 80));
    expect(fake.seen.length).toBe(reads);
  });

  it("resumes on the same client after a drop, without repeating", async () => {
    const { fake, client } = await setup();
    const got: StreamEvent[] = [];
    await client.stream!((e) => got.push(e));
    fake.log = [entry("1 ms", 100, "CONNECTED A (2)")];
    await vi.waitFor(() => expect(got).toHaveLength(1));
    for (const s of fake.sockets) s.destroy();
    await vi.waitFor(() => expect(client.connected).toBe(false));
    await client.exec("GetAdminGroups");
    fake.log.push(entry("1 ms", 105, "CONNECTED B (3)"));
    await vi.waitFor(() => expect(got).toHaveLength(2));
  });
});
