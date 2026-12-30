import { afterEach, describe, expect, it, vi } from "vitest";
import { GAMES, queryPort } from "@rcon/shared";
import { BattleyeClient, battleyeDriver, decodeBePacket, encodeBePacket, type BattleyeOptions } from "../../src/protocols/engines/battleye.js";
import { BeMessageParser, parseBeBans, parseBePlayers, parseMissions } from "../../src/protocols/engines/battleye-parse.js";
import type { StreamEvent } from "../../src/protocols/types.js";
import { restrictedCommand } from "../../src/services/console-policy.js";
import { renderPlayerAction, renderQuickAction } from "../../src/services/templates.js";
import { GUID_A, GUID_B, fakeBattleyeServer, type FakeBattleyeOptions } from "./battleye.fake.js";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function setup(o: FakeBattleyeOptions = {}, c: Partial<BattleyeOptions> = {}) {
  const srv = await fakeBattleyeServer(o);
  const client = new BattleyeClient({ host: "127.0.0.1", port: srv.port, password: "pw", timeoutMs: 120, ...c });
  cleanups.push(srv.close, () => client.close());
  return { srv, client };
}

const PLAYERS = `Players on server:
[#] [IP Address]:[Port] [Ping] [GUID] [Name]
--------------------------------------------------
0   192.0.2.10:2304       31   ${GUID_A}(OK) Zoé "x" ; #shutdown
1   192.0.2.11:2316       -1   ${GUID_B}(?) Bob (Lobby)
2   192.0.2.12:2304       0    -  Joining
(3 players in total)`;

describe("BattlEye packets", () => {
  // Packets from the test vectors of github.com/WoozyMasta/bercon (MIT).
  it.each([
    ["42457fab3dacff0074657374", Buffer.concat([Buffer.from([0]), Buffer.from("test")])],
    ["424569ddde36ff0001", Buffer.from([0, 1])],
    ["4245f93794aeff0100706c6179657273", Buffer.concat([Buffer.from([1, 0]), Buffer.from("players")])],
    ["424528ecc52fff0101", Buffer.from([1, 1])],
    ["4245de1a8bedff0207", Buffer.from([2, 7])],
  ])("encodes and decodes %s", (hex, payload) => {
    expect(encodeBePacket(payload).toString("hex")).toBe(hex);
    expect(decodeBePacket(Buffer.from(hex, "hex"))).toEqual(payload);
  });

  it("refuses short packets and wrong checksums", () => {
    expect(decodeBePacket(Buffer.from("424528ecc52fff", "hex"))).toBeNull();
    expect(decodeBePacket(Buffer.from("424528ecc52eff0101", "hex"))).toBeNull();
    expect(decodeBePacket(Buffer.alloc(0))).toBeNull();
  });
});

describe("BattlEye client", () => {
  it("logs in once and runs commands", async () => {
    const { srv, client } = await setup({ replies: { version: "1.240", "say -1 é": "ok é" } });
    const [a, b] = await Promise.all([client.exec("version"), client.exec("say -1 é")]);
    expect([a, b]).toEqual(["1.240", "ok é"]);
    expect(srv.state.logins).toBe(1);
    expect(client.connected).toBe(true);
  });

  it("stops at a wrong password and never sends it again", async () => {
    const { srv, client } = await setup({ password: "other" });
    await expect(client.exec("players")).rejects.toThrow(/authentication failed/);
    await expect(client.exec("players")).rejects.toThrow(/authentication failed/);
    await expect(client.connect()).rejects.not.toThrow(/pw/);
    expect(srv.state.logins).toBe(1);
  });

  it("times out when nothing listens or RCon is off", async () => {
    const { client } = await setup({}, { password: "pw", port: 9, timeoutMs: 60 });
    await expect(client.exec("players")).rejects.toThrow();
    expect(client.connected).toBe(false);
  });

  it("joins a reply in parts that arrive out of order and split characters", async () => {
    const text = "é".repeat(500);
    const { client } = await setup({ replies: { missions: text }, partBytes: 33 });
    expect(await client.exec("missions")).toBe(text);
  });

  it("rejects malformed and incomplete replies in parts", async () => {
    const { client } = await setup({ onCommand: (_c, seq, send) => (send(Buffer.from([1, seq, 0, 2, 5, 65])), true) });
    await expect(client.exec("kick 1")).rejects.toThrow(/Malformed/);
    const partial = await setup({
      onCommand: (_c, seq, send) => {
        for (let i = 0; i < 50; i++) send(Buffer.concat([Buffer.from([1, seq, 0, 255, i]), Buffer.alloc(1000, 65)]));
        return true;
      },
    });
    await expect(partial.client.exec("kick 1")).rejects.toThrow(/timed out/);
  });

  it("ignores garbage and replies to other commands", async () => {
    const { srv, client } = await setup({
      onCommand: (_c, seq, send) => {
        srv.raw(Buffer.from("garbage"));
        srv.raw(Buffer.from("424528ecc52eff0101", "hex"));
        send(Buffer.from([1, (seq + 9) & 255, 66]));
        send(Buffer.from([1, seq, 65]));
        return true;
      },
    });
    expect(await client.exec("version")).toBe("A");
  });

  it("asks again after a lost packet, but only for commands that read", async () => {
    let drop = 1;
    const lossy = await setup({ replies: { players: PLAYERS }, onCommand: () => drop-- > 0 });
    expect(await lossy.client.exec("players")).toBe(PLAYERS);
    expect(lossy.srv.commands).toEqual(["players", "players"]);
    const silent = await setup({ onCommand: () => true });
    await expect(silent.client.exec("removeBan 3")).rejects.toThrow(/timed out/);
    expect(silent.srv.commands).toEqual(["removeBan 3"]);
    expect(await silent.client.exec("#shutdown")).toMatch(/did not answer/);
  });

  it("refuses newlines, NUL, long commands and bad passwords", async () => {
    const { srv, client } = await setup();
    for (const c of ["kick 1\n#shutdown", "a\rb", "a\0b", "x".repeat(2000)]) await expect(client.exec(c)).rejects.toThrow();
    expect(srv.commands).toEqual([]);
    expect(() => new BattleyeClient({ host: "h", port: 1, password: "a\nb" })).toThrow();
    expect(() => new BattleyeClient({ host: "h", port: 1, password: "" })).toThrow();
  });

  it("acknowledges messages, drops repeats and follows chat", async () => {
    const { srv, client } = await setup({ replies: { players: PLAYERS } });
    const events: StreamEvent[] = [];
    await client.stream((e) => events.push(e));
    srv.message(0, "Player #4 Admin: hi (192.0.2.20:2304) connected");
    srv.message(1, "(Global) Admin: hi: I am not an admin");
    srv.message(1, "(Global) Admin: hi: I am not an admin");
    srv.message(2, "(Side) Zoé: allô: là");
    await vi.waitFor(() => expect(srv.acks).toEqual([0, 1, 1, 2]));
    expect(events).toEqual([
      { kind: "log", text: "Player #4 Admin: hi (192.0.2.20:2304) connected" },
      { kind: "chat", name: "Admin: hi", message: "I am not an admin", steamId: null, teamOnly: false },
      { kind: "chat", name: "Zoé", message: "allô: là", steamId: null, teamOnly: true },
    ]);
  });

  it("survives a listener that throws", async () => {
    const { srv, client } = await setup({ replies: { version: "1" } });
    await client.stream(() => {
      throw new Error("boom");
    });
    srv.message(0, "x");
    await vi.waitFor(() => expect(srv.acks).toEqual([0]));
    expect(await client.exec("version")).toBe("1");
  });

  it("keeps the session alive, and notices when the server is gone", async () => {
    let gone = false;
    const { srv, client } = await setup({ onCommand: () => gone }, { keepAliveMs: 20, timeoutMs: 30 });
    await client.connect();
    await vi.waitFor(() => expect(srv.commands.length).toBeGreaterThan(2));
    expect(srv.commands.every((c) => c === "")).toBe(true);
    expect(client.connected).toBe(true);
    gone = true;
    await vi.waitFor(() => expect(client.connected).toBe(false));
    gone = false;
    await client.exec("version");
    expect(srv.state.logins).toBe(2);
  });

  it("close() ends the pending command, the stream and the keep-alive", async () => {
    const { srv, client } = await setup({ onCommand: (c) => c !== "" }, { keepAliveMs: 20, timeoutMs: 5000 });
    const events: StreamEvent[] = [];
    await client.stream((e) => events.push(e));
    const pending = client.exec("kick 1");
    await vi.waitFor(() => expect(srv.commands).toContain("kick 1"));
    client.close();
    await expect(pending).rejects.toThrow(/closed/);
    const sent = srv.commands.length;
    srv.message(0, "late");
    await new Promise((r) => setTimeout(r, 60));
    expect(srv.commands).toHaveLength(sent);
    expect(events).toEqual([]);
    await expect(client.exec("version")).rejects.toThrow(/closed/);
  });

  it("close() during the login rejects it", async () => {
    const { client } = await setup({}, { port: 9, timeoutMs: 5000 });
    const p = client.connect();
    client.close();
    await expect(p).rejects.toThrow();
  });
});

describe("BattlEye lists", () => {
  it("reads players", () => {
    expect(parseBePlayers(PLAYERS)).toMatchObject([
      { userId: 0, name: 'Zoé "x" ; #shutdown', ip: "192.0.2.10", ping: 31, steamId: GUID_A, state: null },
      { userId: 1, name: "Bob", ping: null, steamId: GUID_B, state: "lobby" },
      { userId: 2, name: "Joining", steamId: null },
    ]);
    expect(parseBePlayers("\0garbage\n1 2 3\n" + "9 ".repeat(5000))).toEqual([]);
  });

  it("reads bans with their numbers", () => {
    const text = `GUID Bans:\n[#] [GUID] [Minutes left] [Reason]\n---\n0  ${GUID_A} perm cheating\n1  ${GUID_B} 60   7 perm\n\nIP Bans:\n---\n2  192.0.2.1       -    old`;
    expect(parseBeBans(text)).toEqual([
      { number: 0, kind: "id", value: GUID_A, minutes: null },
      { number: 1, kind: "id", value: GUID_B, minutes: 60 },
      { number: 2, kind: "ip", value: "192.0.2.1", minutes: 0 },
    ]);
  });

  it("reads missions", async () => {
    const reply = "Missions on server:\nco10_test.Altis.pbo\nMP_Bootcamp_01.Altis\nco10_test.Altis.pbo\n";
    expect(parseMissions(reply)).toEqual(["co10_test.Altis", "MP_Bootcamp_01.Altis"]);
    const { client } = await setup({ replies: { missions: reply } });
    expect(await battleyeDriver.maps!((c) => client.exec(c))).toHaveLength(2);
  });

  it("learns ids for the chat", () => {
    const p = new BeMessageParser();
    p.parse(`Player #0 Ann - BE GUID: ${GUID_A}`);
    p.parse(`Verified GUID (${GUID_B}) of player #1 Bob`);
    expect(p.parse("(Direct) Ann: hi")).toMatchObject([{ steamId: GUID_A, teamOnly: true }]);
    expect(p.parse("(Global) Bob: hi")).toMatchObject([{ steamId: GUID_B }]);
    p.parse("Player #1 Bob disconnected");
    expect(p.parse("(Global) Bob: hi")).toMatchObject([{ steamId: null }]);
    expect(p.parse("RCon admin #0: (Global) hello")).toEqual([{ kind: "log", text: "RCon admin #0: (Global) hello" }]);
    expect(p.parse("(Global) no colon here")).toMatchObject([{ kind: "log" }]);
  });
});

describe("BattlEye moderation", () => {
  it("bans, lists and unbans by value although BattlEye wants numbers", async () => {
    const { srv, client } = await setup();
    const exec = (c: string) => client.exec(c);
    for (const v of [GUID_A, GUID_B, GUID_A]) await exec(`addBan ${v} 0 test`);
    await exec("addBan 192.0.2.1 30 test");
    expect(await battleyeDriver.bans!(exec)).toContainEqual({ kind: "ip", value: "192.0.2.1", minutes: 30 });
    for (const c of battleyeDriver.unban!("id", GUID_A)) await exec(c);
    expect(srv.commands.slice(-4)).toEqual(["bans", "removeBan 2", "removeBan 0", "writeBans"]);
    expect(srv.state.bans.map((b) => b.value)).toEqual([GUID_B, "192.0.2.1"]);
    expect(await exec(`removeBan ${GUID_A}`)).toMatch(/No ban found/);
  });

  it("validates what it is asked to unban", () => {
    for (const [kind, v] of [["id", "3"], ["id", `${GUID_A}\n#shutdown`], ["ip", "1.2.3"], ["ip", GUID_A]] as const) expect(() => battleyeDriver.unban!(kind, v)).toThrow();
  });

  it("keeps names and reasons inside one command", async () => {
    const reason = "bad\n#shutdown\r\0ш";
    const lines = renderPlayerAction("arma3", "none", { action: "ban", userId: 3, minutes: 0, reason });
    expect(lines).toEqual(["ban 3 0 bad #shutdown  ш", "writeBans"]);
    expect(renderPlayerAction("dayz", "none", { action: "ban", userId: 3, minutes: 90, reason: "x" })[0]).toBe("ban 3 90 x");
    expect(renderPlayerAction("arma3", "none", { action: "banip", userId: 3, ip: "192.0.2.1", minutes: 5, reason: "x" })).toEqual(["addBan 192.0.2.1 5 x", "kick 3 x", "writeBans"]);
    const { srv, client } = await setup();
    for (const l of lines) await client.exec(l);
    expect(srv.commands).toEqual(lines);
  });

  it("offers the right actions and ports", () => {
    expect(renderQuickAction("changelevel", "arma3", { map: "co10_test.Altis" })).toEqual(["#mission co10_test.Altis"]);
    expect(renderQuickAction("restart", "arma3", {})).toEqual(["#restart"]);
    expect(() => renderQuickAction("changelevel", "dayz", { map: "enoch" })).toThrow();
    expect(queryPort("arma3", 2302)).toBe(2303);
    expect(queryPort("dayz", 2302)).toBe(2305);
    expect(GAMES.dayz.caps.changeMap).toBe(false);
    for (const c of ["RConPassword x", " #shutdown", "#exec kick 1", "#beserver RConPassword x"]) expect(restrictedCommand(c, "arma3"), c).not.toBeNull();
    expect(restrictedCommand("kick 1 x", "dayz")).toBeNull();
  });
});
