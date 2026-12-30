import dgram from "node:dgram";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GAMES } from "@rcon/shared";
import { banCommand, parseBans, parseChat, parseLog, parsePanelBan, parsePlayerList, RustRconClient, rustDriver, webRconUrl, withTagCounts } from "../../src/protocols/engines/rust.js";
import type { StreamEvent } from "../../src/protocols/types.js";
import { restrictedCommand } from "../../src/services/console-policy.js";
import { sayCommand } from "../../src/services/scheduler.js";
import { renderPlayerAction, renderQuickAction } from "../../src/services/templates.js";
import { FakeRust, wsFrame } from "./rust.fake.js";

const PASSWORD = "p/ä?#% &+..";
const ID = "76561190000000001";
const open: { stop(): unknown }[] = [];

async function setup(opts: { password?: string; timeoutMs?: number; maxOutput?: number; prepare?: (f: FakeRust) => void } = {}) {
  const fake = new FakeRust(PASSWORD);
  opts.prepare?.(fake);
  const port = await fake.start();
  const client = new RustRconClient({ host: "127.0.0.1", port, password: opts.password ?? PASSWORD, timeoutMs: opts.timeoutMs ?? 1000, maxOutput: opts.maxOutput });
  open.push({ stop: () => client.close() }, fake);
  return { fake, client, port, exec: (c: string) => client.exec(c) };
}

afterEach(async () => {
  for (const o of open.splice(0)) await o.stop();
});

describe("Rust WebRCON connection", () => {
  it("logs in with a password that needs encoding", async () => {
    const { fake, client } = await setup();
    await client.connect();
    expect(client.connected).toBe(true);
    expect(fake.paths).toEqual(["/p%2F%C3%A4%3F%23%25%20%26%2B.."]);
  });

  it.each(["silent", "after-open", "401"] as const)("reports a wrong password (%s) once, without quoting it", async (refuse) => {
    const { fake, client } = await setup({ password: "wrong secret/é", prepare: (f) => (f.refuse = refuse) });
    const e = (await client.exec("status").catch((x: Error) => x)) as Error;
    expect(e.message).toContain("authentication failed");
    for (const s of ["wrong", encodeURIComponent("wrong secret/é"), "ws:"]) expect(`${e.message} ${e.stack} ${String(e.cause)}`.replaceAll("password is wrong", "").replaceAll("wrong passwords", "")).not.toContain(s);
    // Node repeats a request answered with 401 by itself. Rust doesn't answer that.
    expect(fake.attempts).toBe(refuse === "401" ? 2 : 1);
    expect(client.connected).toBe(false);
  });

  it("tells a closed port from a wrong password", async () => {
    const s = net.createServer().listen(0, "127.0.0.1");
    await new Promise((r) => s.once("listening", r));
    const { port } = s.address() as AddressInfo;
    await new Promise((r) => s.close(r));
    const client = new RustRconClient({ host: "127.0.0.1", port, password: "hidden-pw", timeoutMs: 1000 });
    const e = (await client.connect().catch((x: Error) => x)) as Error;
    expect(e.message).toMatch(/connection refused/);
    expect(e.message).not.toMatch(/authentication failed|hidden-pw/);
  });

  it("times out on a server that never answers the handshake", async () => {
    const sockets = new Set<net.Socket>();
    const s = net.createServer((c) => void sockets.add(c.resume().on("error", () => undefined).on("close", () => sockets.delete(c)))).listen(0, "127.0.0.1");
    await new Promise((r) => s.once("listening", r));
    const client = new RustRconClient({ host: "127.0.0.1", port: (s.address() as AddressInfo).port, password: "x", timeoutMs: 100 });
    await expect(client.connect()).rejects.toThrow(/timed out/);
    await vi.waitFor(() => expect(sockets.size).toBe(0));
    s.close();
  });

  it("refuses passwords a URL can't carry", () => {
    for (const bad of ["", "a\nb", "a\0", ".", "..", "\ud800"]) expect(() => webRconUrl("h", 1, bad)).toThrow(/password/);
    expect(webRconUrl("2001:db8::1", 28016, "x")).toBe("ws://[2001:db8::1]:28016/x");
  });

  it("joins the messages of a reply, and doesn't wait for unknown commands", async () => {
    const { client } = await setup({ prepare: (f) => (f.fragment = 9) });
    expect(await client.exec("server.save")).toBe("Invalidate Network Cache took 0.00 seconds\nSaved 1,047 ents\nSaving complete");
    const started = performance.now();
    expect(await client.exec("no.such.command")).toBe("");
    expect(performance.now() - started).toBeLessThan(500);
    const all = await Promise.all([client.exec("kick x"), client.exec("server.writecfg")]);
    expect(all).toEqual(["Kicked: x", "Config Saved"]);
  });

  it.each([
    ["not JSON", ["garbage"], /Unexpected data/],
    ["JSON that isn't a message", ["null"], /Unexpected data/],
    ["one huge message", [{ Identifier: 0, Message: "x".repeat(3000) }], /too much output/],
  ])("closes the connection on %s", async (_n, sent, error) => {
    const { fake, client } = await setup({ maxOutput: 1000, prepare: (f) => (f.answers.bad = (_a, s) => (sent.forEach((m) => f.send(s, m)), [])) });
    await expect(client.exec("bad")).rejects.toThrow(error);
    expect(client.connected).toBe(false);
    await vi.waitFor(() => expect(fake.sockets.size).toBe(0));
    expect(await client.exec("kick x")).toBe("Kicked: x");
  });

  it("doesn't keep an endless message in memory", async () => {
    const { fake, client } = await setup({ maxOutput: 1000, prepare: (f) => (f.answers.endless = (_a, s) => (s.write(wsFrame(Buffer.alloc(9000, 97), 1, false)), [])) });
    await expect(client.exec("endless")).rejects.toThrow(/too much output/);
    await vi.waitFor(() => expect(fake.sockets.size).toBe(0));
  });

  it("closes at once when the server ignores the closing message", async () => {
    const { fake, client } = await setup({ prepare: (f) => (f.ignoreClose = true) });
    await client.connect();
    client.close();
    await vi.waitFor(() => expect(fake.sockets.size).toBe(0));
  });

  it("limits a reply made of many small messages", async () => {
    const { client } = await setup({ maxOutput: 1000, prepare: (f) => (f.answers.flood = () => Array.from({ length: 50 }, () => "")) });
    await expect(client.exec("flood")).rejects.toThrow(/too much output/);
  });

  it("rejects the pending command when the connection drops or stays silent", async () => {
    const { client } = await setup({ timeoutMs: 150, prepare: (f) => {
      f.answers.drop = (_a, s) => (s.destroy(), []);
      f.answers.hang = () => ((f.answers["rcon.web"] = () => []), []);
    } });
    const dropped = (await client.exec("drop").catch((x: Error) => x)) as Error;
    expect(dropped.message).toMatch(/closed/);
    expect(dropped.message).not.toContain("authentication");
    await expect(client.exec("hang")).rejects.toThrow(/timed out/);
    expect(client.connected).toBe(false);
  });

  it("closes everything", async () => {
    const { fake, client } = await setup({ prepare: (f) => (f.answers.hang = () => ((f.answers["rcon.web"] = () => []), [])) });
    const pending = client.exec("hang");
    const queued = client.exec("kick x");
    for (const p of [pending, queued]) p.catch(() => undefined);
    await vi.waitFor(() => expect(fake.lines()).toEqual(["hang"]));
    client.close();
    await expect(pending).rejects.toThrow(/closed by client/);
    await expect(queued).rejects.toThrow(/closed by client/);
    expect(fake.attempts).toBe(1);
    await vi.waitFor(() => expect(fake.sockets.size).toBe(0));
    const other = await setup();
    const connecting = other.client.connect();
    other.client.close();
    await expect(connecting).rejects.not.toThrow(/authentication failed/);
  });
});

describe("Rust commands", () => {
  it("refuses control characters and names Rust would read differently", async () => {
    const { fake, client } = await setup();
    for (const bad of ["say a\nquit", "say a\0", "qu\u0001it", "server.stop\u0085", "server.st\u200bop", "", "   ", `say ${"é".repeat(5000)}`]) await expect(client.exec(bad), JSON.stringify(bad)).rejects.toThrow();
    expect(fake.attempts).toBe(0);
    expect(await client.exec("say Ça va ŝŧōp 🎖")).toBe("");
    expect(fake.lines()).toEqual(["say Ça va ŝŧōp 🎖"]);
  });

  it("bans for the time asked, or for ever", async () => {
    const { fake, client } = await setup();
    const evil = 'x\\" 0 \\';
    const run = async (minutes: number) => {
      for (const l of renderPlayerAction("rust", "none", { action: "ban", steamId: ID, name: evil, minutes, reason: 'why" 1 \\' })) await client.exec(l);
      return fake.lines().at(-1)!;
    };
    expect(await run(0)).toBe(`banid ${ID} "x/' 0 /" "why' 1 /"`);
    const end = Number(/^banid \d{17} "x\/' 0 \/" "why' 1 \/" (\d+)$/.exec(await run(30))![1]);
    expect(Math.abs(end - (Date.now() / 1000 + 1800))).toBeLessThan(3);
    expect(banCommand(parsePanelBan(`panelban ${ID} 1 "" ""`)!, 5000)).toBe(`banid ${ID} "unnamed" "no reason" 65`);
    for (const bad of ["panelban", `panelban ${ID} -1 "a" "b"`, `panelban ${ID} 1h "a" "b"`, `panelban ${ID} 1 "a" "b" 5`, `panelban ${ID} 1 "a"`, 'panelban 1 1 "a" "b"']) expect(() => parsePanelBan(bad), bad).toThrow(/Usage/);
  });

  it("warns when a server ignores the ban time", async () => {
    const { client } = await setup({ prepare: (f) => (f.answers.banid = () => ['Banned User: 1 - "x" for "y"']) });
    await expect(client.exec(`panelban ${ID} 30 "a" "b"`)).rejects.toThrow(/permanent/);
    expect(await client.exec(`panelban ${ID} 0 "a" "b"`)).toContain("Banned User");
  });

  it("runs the other templates", async () => {
    const { fake, client } = await setup();
    const lines = [
      ...renderPlayerAction("rust", "none", { action: "kick", steamId: ID, reason: 'a"; quit\nquit' }),
      ...renderPlayerAction("rust", "none", { action: "slay", steamId: ID }),
      ...renderQuickAction("say", "rust", { message: "hi all" }),
      sayCommand("hello", "rust"),
      ...rustDriver.unban!("id", ID),
    ];
    for (const l of lines) await client.exec(l);
    expect(fake.lines()).toEqual([`kick ${ID} "a', quit quit"`, `killplayer ${ID}`, "say hi all", "say hello", `unban ${ID}`, "server.writecfg"]);
    expect(() => rustDriver.unban!("id", "1; quit")).toThrow();
    expect(() => rustDriver.unban!("ip", "192.0.2.1")).toThrow();
  });

  it("keeps server control for admins", () => {
    for (const l of ["quit", "global.quit", " Global.Restart 5", "server.stop", "ownerid 1", "global.ownerid 1", "oxide.reload x", "o.load x", "rcon.ip 0"]) expect(restrictedCommand(l, "rust"), l).toBeTruthy();
    for (const l of ["playerlist", `panelban ${ID} 5 "a" "b"`, "server.writecfg", "say restart soon"]) expect(restrictedCommand(l, "rust"), l).toBeNull();
    expect(GAMES.rust.caps).toMatchObject({ changeMap: false, maps: false });
  });
});

describe("Rust players, bans and status", () => {
  it("reads players and exact ban ids", async () => {
    const { exec } = await setup();
    const players = await rustDriver.players!(exec);
    expect(players).toHaveLength(2);
    expect(players[0]).toMatchObject({ name: "Jérôme ☂", steamId: ID, ip: "192.0.2.10", ping: 31, time: "1:02:05", userId: null });
    expect(players[1]).toMatchObject({ name: 'x" 0 \\', ip: null, ping: 5, time: "00:59" });
    expect(await rustDriver.bans!(exec)).toEqual([{ kind: "id", value: ID, minutes: null }, { kind: "id", value: "76561190000000003", minutes: 60 }]);
  });

  it("fails cleanly on answers of the wrong shape", () => {
    for (const bad of ["", "{}", "null", "[", "[".repeat(100_000)]) {
      expect(() => parsePlayerList(bad)).toThrow(/Unexpected/);
      expect(() => parseBans(bad)).toThrow(/Unexpected/);
    }
  });

  it("queries the port after the higher of the game and RCON ports, then the port typed", async () => {
    const info = Buffer.concat([Buffer.from([255, 255, 255, 255, 0x49, 17]), Buffer.from("Démo\0Procedural Map\0rust\0Rust\0"), Buffer.from([0, 0, 44, 255, 0, 0x64, 0x6c, 0, 1]), Buffer.from("2637\0"), Buffer.from([0x20]), Buffer.from("mp400,cp300,pt,qp0,v2637\0")]);
    const s = dgram.createSocket("udp4");
    s.on("message", (_m, r) => s.send(info, r.port, r.address));
    await new Promise<void>((r) => s.bind(0, "127.0.0.1", r));
    const { port } = s.address();
    try {
      const usual = await rustDriver.query!({ host: "127.0.0.1", port: port - 5, rconPort: port - 1, gameName: "Rust" });
      expect(usual.info).toMatchObject({ name: "Démo", map: "Procedural Map", players: 300, maxPlayers: 400 });
      expect((await rustDriver.query!({ host: "127.0.0.1", port, rconPort: 65_535, gameName: "Rust" })).info.name).toBe("Démo");
    } finally {
      s.close();
    }
    expect(withTagCounts({ players: 3, maxPlayers: 50, keywords: "xcp9,mpx" })).toMatchObject({ players: 3, maxPlayers: 50 });
  });
});

describe("Rust log and chat", () => {
  it("parses chat and log messages", () => {
    const chat = (o: object) => parseChat(JSON.stringify(o));
    expect(chat({ Channel: 0, Message: "salut\nça", UserId: ID, Username: "Zoé" })).toEqual([{ kind: "chat", name: "Zoé", message: "salut ça", steamId: ID, teamOnly: false }]);
    expect(chat({ Channel: 1, Message: "x", UserId: 5 })).toEqual([{ kind: "chat", name: "SERVER", message: "x", steamId: null, teamOnly: true }]);
    for (const bad of ["", "null", "[]", "{", '{"Message":5}']) expect(parseChat(bad)).toEqual([]);
    expect(parseLog(`a\n\n[CHAT] Zoé[${ID}] : salut\n[TEAM CHAT] Zoé[12/${ID}] : x\n[CHAT] Eve[${ID}] was killed`, "Generic").map((e) => e.kind === "log" && e.text)).toEqual(["a", `[CHAT] Eve[${ID}] was killed`]);
    expect(parseLog('{\n  "PlayerId": "1"\n}', "Report")).toEqual([{ kind: "log", text: 'Report: { "PlayerId": "1" }' }]);
  });

  it("follows the server until close(), also after a drop on the same client", async () => {
    const { fake, client } = await setup();
    const got: StreamEvent[] = [];
    await client.stream!((e) => got.push(e));
    fake.broadcast({ Identifier: 0, Type: "Warning", Message: "Saving", Stacktrace: "" });
    expect(await client.exec("say hello")).toBe("");
    await vi.waitFor(() => expect(got).toEqual([{ kind: "log", text: "Saving" }, { kind: "chat", name: "SERVER", message: "hello", steamId: null, teamOnly: false }]));
    for (const s of fake.sockets) s.destroy();
    await vi.waitFor(() => expect(client.connected).toBe(false));
    await client.exec("kick x");
    fake.broadcast({ Identifier: -1, Type: "Generic", Message: "back" });
    await vi.waitFor(() => expect(got).toHaveLength(3));
    client.close();
    fake.broadcast({ Identifier: -1, Type: "Generic", Message: "late" });
    await vi.waitFor(() => expect(fake.sockets.size).toBe(0));
    expect(got).toHaveLength(3);
  });
});
