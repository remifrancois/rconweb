import { afterEach, describe, expect, it } from "vitest";
import { GAMES } from "@rcon/shared";
import { MohRconClient, mohDriver, parseMohBans, parseMohPlayers, parseMohStatus, queryMoh } from "../../src/protocols/engines/moh.js";
import { renderPlayerAction, renderQuickAction } from "../../src/services/templates.js";
import { fakeMoh, fakeMohGameSpy, type FakeMohOptions } from "./moh.fake.js";
import { fakeUdp } from "./quakeworld.fake.js";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const PLAYERS = [
  { name: "Powell", kills: 9, ping: 40, ip: "192.0.2.5" },
  { name: "Ren\xe9 the 2nd", kills: 3, ping: 55, ip: "192.0.2.6" },
];

async function setup(o: FakeMohOptions = {}, password = "secret") {
  const srv = await fakeMoh({ password: "secret", ...o });
  const client = new MohRconClient({ host: "127.0.0.1", port: srv.port, password, timeoutMs: 300, quietMs: 40, gapMs: 0 });
  cleanups.push(srv.close, () => client.close());
  return { srv, client, exec: (c: string) => client.exec(c) };
}

describe("Medal of Honor status", () => {
  it("takes the status from the game port and the scores from GameSpy", async () => {
    const { srv } = await setup({ players: PLAYERS });
    const spy = await fakeMohGameSpy(PLAYERS, srv.port);
    cleanups.push(spy.close);
    const r = await queryMoh({ host: "127.0.0.1", port: srv.port, gameName: "MOHAA", gameSpyPort: spy.port });
    expect(r.info).toMatchObject({ name: "Fake MOH", map: "obj/obj_team2", game: "MOHAA (Objective-Match)", players: 2, maxPlayers: 24 });
    expect(r.info.version).toContain("1.11");
    expect(r.players).toEqual([
      { name: "Powell", score: 9, duration: 0, ping: 40 },
      { name: "René the 2nd", score: 3, duration: 0, ping: 55 },
    ]);
  });

  it("does without GameSpy, or with GameSpy alone", async () => {
    const { srv } = await setup({ players: PLAYERS });
    const mute = await fakeUdp(() => undefined);
    const deaf = await fakeMoh({ noStatus: true });
    cleanups.push(mute.close, deaf.close);
    const alone = await queryMoh({ host: "127.0.0.1", port: srv.port, gameName: "MOHAA", gameSpyPort: mute.port, graceMs: 20, timeoutMs: 150 });
    expect(alone.players!.map((p) => [p.name, p.score])).toEqual([["Powell", 0], ["René the 2nd", 0]]);
    const spy = await fakeMohGameSpy(PLAYERS, deaf.port);
    cleanups.push(spy.close);
    const only = await queryMoh({ host: "127.0.0.1", port: deaf.port, gameName: "MOHAA", gameSpyPort: spy.port, timeoutMs: 100 });
    expect(only.info).toMatchObject({ name: "Fake MOH", players: 2 });
    await expect(queryMoh({ host: "127.0.0.1", port: deaf.port, gameName: "MOHAA", gameSpyPort: mute.port, timeoutMs: 60 })).rejects.toThrow(/timed out/);
  });

  it("ignores the GameSpy port of another server on the same machine", async () => {
    const { srv } = await setup({ players: PLAYERS });
    const other = await fakeMohGameSpy([{ ...PLAYERS[0]!, kills: 99 }], srv.port === 1 ? 2 : 1);
    cleanups.push(other.close);
    const r = await queryMoh({ host: "127.0.0.1", port: srv.port, gameName: "MOHAA", gameSpyPort: other.port });
    expect(r.players![0]!.score).toBe(0);
  });

  it("skips broken player lines", () => {
    expect(parseMohPlayers('statusResponse\n\\a\\b\n10 "ok"\nx "bad"\n20 no quotes\n30 "a" b"\n')).toEqual([
      { name: "ok", score: 0, duration: 0, ping: 10 },
      { name: 'a" b', score: 0, duration: 0, ping: 30 },
    ]);
  });
});

describe("Medal of Honor RCON", () => {
  it("sends the direction byte and strips the server's", async () => {
    const { srv, exec } = await setup({ responses: { sv_fps: "20\n" } });
    expect(await exec("sv_fps")).toBe("20\n");
    expect(srv.received[0]).toEqual(Buffer.from("\xff\xff\xff\xff\x02rcon secret sv_fps\n", "latin1"));
  });

  it("joins long answers and folds letters the game can't read", async () => {
    const { srv, exec } = await setup({ chunk: 600, responses: { cvarlist: "z".repeat(3000) } });
    expect(await exec("cvarlist")).toBe("z".repeat(3000));
    await exec('say "Ça va \u0122"');
    expect(srv.commands.at(-1)).toBe('say "Ca va G"');
  });

  it("reports a wrong password, a disabled console and silence", async () => {
    const wrong = await setup({}, "wrong-pw");
    const err = await wrong.client.exec("status").catch((e: Error) => e);
    expect(String(err)).toMatch(/authentication failed/);
    expect(String(err)).not.toContain("wrong-pw");
    expect(wrong.srv.received).toHaveLength(1);
    await expect((await setup({ password: "" })).client.exec("status")).rejects.toThrow(/disabled/);
    await expect((await setup({ silent: true })).client.exec("status")).rejects.toThrow(/timed out/);
    const named = await setup({ players: [{ ...PLAYERS[0]!, name: "Bad rconpassword." }] });
    expect(await named.client.exec("status")).toContain("Bad rconpassword.");
  });

  it("refuses unsafe commands and passwords, and closes", async () => {
    const { srv, client } = await setup({ silent: true });
    await expect(client.exec("say a\nquit")).rejects.toThrow(/newlines/);
    await expect(client.exec(`say ${"x".repeat(1000)}`)).rejects.toThrow(/too long/);
    expect(srv.received).toHaveLength(0);
    for (const password of ['a"b', "a b", "a//b"]) expect(() => new MohRconClient({ host: "h", port: 1, password })).toThrow(/spaces/);
    const pending = client.exec("status");
    client.close();
    await expect(pending).rejects.toThrow(/closed/);
  });
});

describe("Medal of Honor administration", () => {
  it("lists and kicks players", async () => {
    const { srv, exec } = await setup({ players: PLAYERS });
    const players = await mohDriver.players!(exec);
    expect(players.map((p) => [p.userId, p.name, p.score, p.ping, p.ip])).toEqual([
      [0, "Powell", 9, 40, "192.0.2.5"],
      [1, "René the 2nd", 3, 55, "192.0.2.6"],
    ]);
    for (const c of renderPlayerAction("mohaa", "none", { action: "kick", userId: 1, name: '"; quit' })) await exec(c);
    expect(srv.commands.at(-1)).toBe("clientkick 1");
  });

  it("reads bots, connecting clients and names full of numbers", () => {
    const out = "map: dm/mohdm1\nnum score ping name\n--- ----- ---- ----\n  0     1    0 bot1                  0 bot                       0 16384\n  1     0 CNCT 1 2 3                 5 192.0.2.9:12203        999 25000\n";
    expect(parseMohStatus(out).map((p) => [p.userId, p.name, p.bot, p.ping, p.state, p.ip])).toEqual([
      [0, "bot1", true, null, null, null],
      [1, "1 2 3", false, null, "connecting", "192.0.2.9"],
    ]);
  });

  it("stays fast on hostile status output", () => {
    const line = `  1 1 1 ${" ".repeat(280)}x`;
    const t = performance.now();
    expect(parseMohStatus(`${`${line}\n`.repeat(12_000)}${" ".repeat(1_000_000)}`)).toEqual([]);
    expect(performance.now() - t).toBeLessThan(2000);
  });

  it("bans permanently, lists and unbans on OpenMoHAA", async () => {
    const { srv, exec } = await setup();
    const input = { action: "banip" as const, ip: "192.0.2.5", reason: 'spam"; quit' };
    const [forever] = renderPlayerAction("mohaa", "none", { ...input, minutes: 0 });
    await exec(forever!);
    expect(srv.commands).toEqual([`banaddr 192.0.2.5 "spam', quit"`]);
    expect(await mohDriver.bans!(exec)).toEqual([{ kind: "ip", value: "192.0.2.5", minutes: null }]);
    await expect(exec(forever!)).rejects.toThrow(/refused the ban/);
    for (const c of mohDriver.unban!("ip", "192.0.2.5")) await exec(c);
    expect(srv.bans).toEqual([]);
    expect(() => mohDriver.unban!("ip", "all")).toThrow(/IPv4/);
  });

  it("never makes a timed ban permanent, nor pretends on the original server", async () => {
    const input = { action: "banip" as const, ip: "192.0.2.5" };
    const { srv, exec } = await setup();
    await expect(exec(renderPlayerAction("mohaa", "none", { ...input, minutes: 30 })[0]!)).rejects.toThrow(/permanent bans/);
    expect(srv.received).toHaveLength(0);
    const old = await setup({ openMohaa: false });
    await expect(old.exec(renderPlayerAction("mohaa", "none", { ...input, minutes: 0 })[0]!)).rejects.toThrow(/no ban command/);
  });

  it("reads ban ranges and leaves exceptions out", () => {
    expect(parseMohBans("Ban #1: 192.0.2.0/24 - Reason: Ban #9: 192.0.2.1/32\nExcept #1: 192.0.2.9/32\n")).toEqual([{ kind: "ip", value: "192.0.2.0/24", minutes: null }]);
  });

  it("changes maps kept in folders", () => {
    expect(renderQuickAction("changelevel", "mohaa", { map: GAMES.mohaa.maps[0] })).toEqual(["map dm/mohdm1"]);
    expect(GAMES.mohaa.caps.logs).toBe(false);
  });
});
