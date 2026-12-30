import { afterEach, describe, expect, it } from "vitest";
import { GAMES } from "@rcon/shared";
import { foldAscii } from "../../src/protocols/engines/quakeworld-udp.js";
import {
  QuakeWorldRconClient, decodeQw, hashedPassword, parseQwBans, parseQwPlayers, parseQwStatus, quakeworldDriver, queryQuakeWorld, qwWords,
} from "../../src/protocols/engines/quakeworld.js";
import { renderPlayerAction, renderQuickAction } from "../../src/services/templates.js";
import { fakeQuakeWorld, fakeUdp, type FakeQwOptions } from "./quakeworld.fake.js";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const gold = (s: string) => Array.from(s, (c) => String.fromCharCode(c.charCodeAt(0) | 0x80)).join("");
const PLAYERS = [
  { id: 7, name: gold("Ranger"), frags: 12, ping: 26, ip: "192.0.2.7" },
  { id: 11, name: "\x10qw\x11 two words 1 2 3", frags: -2, ping: 51, ip: "192.0.2.11" },
  { id: 12, name: "viewer", frags: 0, ping: 80, ip: "192.0.2.12", spectator: true },
];

async function setup(o: FakeQwOptions = {}, password = "secret") {
  const srv = await fakeQuakeWorld({ password: "secret", ...o });
  const client = new QuakeWorldRconClient({ host: "127.0.0.1", port: srv.port, password, timeoutMs: 400, quietMs: 40, gapMs: 0 });
  cleanups.push(srv.close, () => client.close());
  return { srv, client, exec: (c: string) => client.exec(c) };
}

describe("QuakeWorld text", () => {
  it("reads both halves of the Quake font", () => {
    expect(decodeQw(gold("Ranger"))).toBe("Ranger");
    expect(decodeQw("\x10\x12\x1b\x11 \x80\x81\x82 \x8d a\x1c")).toBe("[09] (=) > a.");
    expect(decodeQw("\x01\x8a")).toBe("##");
  });

  it("never turns a foreign letter into a separator", () => {
    expect(foldAscii("Élève ß 日本 😀")).toBe("Eleve ? ?? ?");
    // U+037E and U+1FEF decompose to ";" and "`". U+010A and U+0122 have the low bytes of a newline and a quote.
    expect(foldAscii("a\u037e\u1fef\u010a\u0122")).toBe("a??CG");
  });
});

describe("QuakeWorld status", () => {
  it("queries name, map, mod and players", async () => {
    const { srv } = await setup({ hostname: gold("Arena"), players: PLAYERS });
    const r = await quakeworldDriver.query!({ host: "127.0.0.1", port: srv.port, rconPort: srv.port, gameName: "QuakeWorld" });
    expect(r.info).toMatchObject({ name: "Arena", map: "dm6", game: "QuakeWorld (ktx)", folder: "ktx", players: 2, maxPlayers: 8, version: "MVDSV 0.36", visibility: "public" });
    expect(r.players).toEqual([
      { name: "Ranger", score: 12, ping: 26, duration: 720 },
      { name: "[qw] two words 1 2 3", score: -2, ping: 51, duration: 720 },
    ]);
  });

  it("keeps quotes in names and refuses other replies", () => {
    expect(parseQwStatus('\\map\\dm2\n1 5 0 20 "a" "b" "base" 0 0\n').players[0]).toMatchObject({ name: 'a" "b', score: 5 });
    expect(parseQwStatus('\\map\\dm2\n1 -9999 0 -20 "\\s\\cam" "" 0 0\ngarbage\n').players).toEqual([]);
    expect(() => parseQwStatus("hello")).toThrow(/Unexpected/);
    expect(() => parseQwStatus("\nbanned.\n")).toThrow(/banned from RCON/);
  });

  it("times out on silence and on datagrams that are not print messages", async () => {
    const junk = await fakeUdp((_m, reply) => {
      reply(Buffer.alloc(0));
      reply(Buffer.from([0xff, 0xff]));
      reply(Buffer.from("not out of band"));
    });
    cleanups.push(junk.close);
    await expect(queryQuakeWorld({ host: "127.0.0.1", port: junk.port, gameName: "QW", timeoutMs: 80 })).rejects.toThrow(/timed out/);
  });
});

describe("QuakeWorld RCON", () => {
  it("hashes the password for MVDSV", async () => {
    // Computed separately with Python's hashlib from the format in the MVDSV and ezQuake sources.
    expect(hashedPassword("secret", 'kick 7 "too rude"', 0x04030201)).toBe("A14B73E5B833B9047DCE2ECC136C1DE87E6D7B2A0102030400000000");
    const { srv, exec } = await setup({ players: PLAYERS });
    expect(await exec("status")).toContain("Ranger");
    await exec('say "two  spaces // and a comment"');
    expect(srv.commands).toEqual(["status", "say two  spaces // and a comment"]);
    expect(srv.received.some((m) => m.includes("secret"))).toBe(false);
  });

  it("sends the plain password to the original server", async () => {
    const { srv, exec } = await setup({ software: "qwsv", players: PLAYERS });
    expect(await exec("status")).toContain("[qw]");
    expect(srv.received[1]!.subarray(0, 4)).toEqual(Buffer.from([0xff, 0xff, 0xff, 0xff]));
    expect(srv.received[1]!.toString("latin1", 4)).toBe("rcon secret status\n");
  });

  it("reports a wrong password once, without repeating it", async () => {
    for (const software of ["mvdsv", "qwsv"] as const) {
      const { srv, client } = await setup({ software }, "wrong-pw");
      const err = await client.exec("status").catch((e: Error) => e);
      expect(String(err)).toMatch(/authentication failed/);
      expect(String(err)).not.toContain("wrong-pw");
      expect(srv.received).toHaveLength(2);
    }
  });

  it("does not take a player's name for a refused password", async () => {
    const { client } = await setup({ players: [{ ...PLAYERS[0]!, name: "Bad rcon_password." }] });
    expect(await client.exec("status")).toContain("Bad rcon_password.");
  });

  it("joins long answers and accepts empty ones", async () => {
    const { exec } = await setup({ chunk: 700, responses: { cvarlist: "x".repeat(5000) } });
    expect(await exec("cvarlist")).toBe("x".repeat(5000));
    expect(await exec("map dm4")).toBe("");
  });

  it("runs one command at a time and keeps the gap", async () => {
    const srv = await fakeQuakeWorld({ password: "secret" });
    const client = new QuakeWorldRconClient({ host: "127.0.0.1", port: srv.port, password: "secret", quietMs: 5, gapMs: 60 });
    cleanups.push(srv.close, () => client.close());
    const t = performance.now();
    await Promise.all([client.exec("say 1"), client.exec("say 2"), client.exec("say 3")]);
    expect(srv.commands).toEqual(["say 1", "say 2", "say 3"]);
    expect(performance.now() - t).toBeGreaterThan(110);
  });

  it("refuses unsafe commands and passwords", async () => {
    const { srv, client } = await setup();
    await expect(client.exec("say a\nquit")).rejects.toThrow(/newlines/);
    await expect(client.exec("say a\0")).rejects.toThrow(/newlines/);
    await expect(client.exec("  ")).rejects.toThrow(/Empty/);
    await expect(client.exec("// quit")).rejects.toThrow(/Empty/);
    await expect(client.exec(`say ${"x".repeat(1000)}`)).rejects.toThrow(/too long/);
    await expect(client.exec("a ".repeat(80))).rejects.toThrow(/too many/);
    expect(srv.commands).toEqual([]);
    for (const password of ["a\nb", "é", ""]) expect(() => new QuakeWorldRconClient({ host: "h", port: 1, password })).toThrow(/ASCII/);
    const plain = await setup({ software: "qwsv" }, "two words");
    await expect(plain.client.exec("status")).rejects.toThrow(/spaces/);
  });

  it("times out, and stops at once when closed", async () => {
    const { client } = await setup({ silent: true });
    await expect(client.exec("status")).rejects.toThrow(/timed out/);
    const pending = client.exec("status");
    setTimeout(() => client.close(), 20);
    await expect(pending).rejects.toThrow(/closed/);
    expect(client.connected).toBe(false);
    await expect(client.exec("status")).rejects.toThrow(/closed/);
  });

  it("fails when the port is closed", async () => {
    const { srv, client } = await setup();
    await srv.close();
    cleanups.splice(cleanups.indexOf(srv.close), 1);
    await expect(client.exec("status")).rejects.toThrow();
  });
});

describe("QuakeWorld administration", () => {
  it("lists the players of both status layouts", async () => {
    for (const software of ["mvdsv", "qwsv"] as const) {
      const { exec } = await setup({ software, players: PLAYERS });
      const players = await quakeworldDriver.players!(exec);
      expect(players.map((p) => [p.userId, p.ip, p.ping, p.score, p.state])).toEqual([
        [7, "192.0.2.7", 26, 12, null],
        [11, "192.0.2.11", 51, -2, null],
        [12, "192.0.2.12", 80, null, "spectator"],
      ]);
      expect(players[0]!.name).toBe("Ranger");
    }
  });

  it("reads connecting clients, real addresses and host names", () => {
    const head = "name               ping frags   id\n  address\n  real ip\n------------------ ---- ----- ------\n";
    const row = (name: string, id: number) => `${name.padEnd(18)}    0     0 ${String(id).padStart(6)} \n`;
    const out = `${head}${row("one", 1)}192.0.2.1\n192.0.2.99\nCONNECTING\n${row("CONNECTING", 2)}host.example\n${row("three", 3)}192.0.2.3\nZOMBIE\n\n`;
    expect(parseQwPlayers(out).map((p) => [p.name, p.userId, p.ip, p.state])).toEqual([
      ["one", 1, "192.0.2.1", "connecting"],
      ["CONNECTING", 2, null, null],
      ["three", 3, "192.0.2.3", "zombie"],
    ]);
    expect(parseQwPlayers("nothing here")).toEqual([]);
  });

  it("kicks and bans without letting a name or a reason add a command", async () => {
    const { srv, exec } = await setup({ players: PLAYERS });
    const input = { userId: 7, name: '"; quit; "', ip: "192.0.2.7", reason: 'rude"; quit\n\u010aquit' };
    for (const c of renderPlayerAction("qw", "none", { ...input, action: "banip", minutes: 9 })) await exec(c);
    expect(srv.commands).toEqual(["addip 192.0.2.7 ban +540", "writeip", "kick 7"]);
    for (const c of renderPlayerAction("qw", "none", { ...input, action: "kick" })) await exec(c);
    expect(srv.commands.at(-1)).toBe("kick 7 rude', quit Cquit");
    expect(await quakeworldDriver.bans!(exec)).toEqual([{ kind: "ip", value: "192.0.2.7", minutes: 9 }]);
    for (const c of quakeworldDriver.unban!("ip", "192.0.2.7")) await exec(c);
    expect(srv.bans.size).toBe(0);
    expect(() => quakeworldDriver.unban!("ip", "192.0.2.7; quit")).toThrow(/IPv4/);
  });

  it("keeps a permanent ban permanent and a timed ban timed", async () => {
    const input = { action: "banip" as const, userId: 7, name: "x", ip: "192.0.2.7" };
    const [forever] = renderPlayerAction("qw", "none", { ...input, minutes: 0 });
    const [timed] = renderPlayerAction("qw", "none", { ...input, minutes: 5 });
    const modern = await setup();
    await modern.exec(forever!);
    expect(modern.srv.commands).toEqual(["addip 192.0.2.7"]);
    expect(await quakeworldDriver.bans!(modern.exec)).toEqual([{ kind: "ip", value: "192.0.2.7", minutes: null }]);
    const old = await setup({ software: "qwsv" });
    await expect(old.exec(timed!)).rejects.toThrow(/permanent bans/);
    await old.exec(forever!);
    expect(old.srv.commands).toEqual(["addip 192.0.2.7"]);
  });

  it("reads the ban lists of the three servers", () => {
    expect(parseQwBans("Filter list:\n192.  0.  2.  7 |  ban | 61 s\n192.  0.  2.  8 | safe\n192.  0.  2.  9 |  ban\n192.  0.  2. 10 |  ban | -5 s\n")).toEqual([
      { kind: "ip", value: "192.0.2.7", minutes: 2 },
      { kind: "ip", value: "192.0.2.9", minutes: null },
    ]);
    expect(parseQwBans("192.0.2.7 ban +9:30\n192.0.2.0/24 ban\n192.0.2.8 mute\n3 total entries in filter list\n")).toEqual([
      { kind: "ip", value: "192.0.2.7", minutes: 10 },
      { kind: "ip", value: "192.0.2.0/24", minutes: null },
    ]);
  });

  it("stays fast on hostile output", () => {
    const t = performance.now();
    const rows = ["1 1 1", "1", "x", `${"1 ".repeat(60)}`].map((l) => `${`${l}${" ".repeat(290 - l.length)}x\n`.repeat(3000)}`);
    for (const head of ["name               ping frags   id\n------\n", "name   userid frags\n------\n"]) for (const r of rows) parseQwPlayers(head + r);
    for (const r of rows) parseQwBans(r);
    parseQwBans(`${`1.1.1.1${" ".repeat(290)}|\n`.repeat(3000)}`);
    expect(performance.now() - t).toBeLessThan(2000);
  });

  it("splits words like the server", () => {
    expect(qwWords('say "a  b"c d"e // no')).toEqual(["say", "a  b", 'c', 'd"e']);
    expect(qwWords('say "open')).toEqual(["say", "open"]);
  });

  it("has a consistent game module", () => {
    expect(renderQuickAction("changelevel", "qw", { map: "e1m1" })).toEqual(["map e1m1"]);
    expect(GAMES.qw.adminCommands).toContain("restart");
    expect(GAMES.qw.caps.logs).toBe(false);
  });
});
