import { afterEach, describe, expect, it } from "vitest";
import { GAMES } from "@rcon/shared";
import { IdTech4RconClient, id4Packet, idtech4Driver, parseId4Clients, parseInfoResponse, queryIdTech4 } from "../../src/protocols/engines/idtech4.js";
import { renderPlayerAction, renderQuickAction } from "../../src/services/templates.js";
import { fakeIdTech4, infoResponse, type FakeId4Options } from "./idtech4.fake.js";
import { fakeUdp } from "./quakeworld.fake.js";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

const PLAYERS = [
  { slot: 0, name: "^1Marine", ping: 35, clan: "UAC" },
  { slot: 3, name: "a, ping = 1, rate = 2", ping: 60, clan: "" },
];

async function setup(o: FakeId4Options = {}, password = "secret") {
  const srv = await fakeIdTech4({ password: "secret", ...o });
  const client = new IdTech4RconClient({ host: "127.0.0.1", port: srv.port, password, timeoutMs: 300, quietMs: 40 });
  cleanups.push(srv.close, () => client.close());
  return { srv, client, exec: (c: string) => client.exec(c) };
}

describe("id Tech 4 status", () => {
  it("reads both player layouts", async () => {
    for (const game of ["doom3", "quake4"] as const) {
      const { srv } = await setup({ game, players: PLAYERS });
      const r = await idtech4Driver.query!({ host: "127.0.0.1", port: srv.port, rconPort: srv.port, gameName: GAMES[game].name });
      expect(r.info).toMatchObject({ name: "Fake Server", map: GAMES[game].maps[0], players: 2, maxPlayers: 4, visibility: "private", game: `${GAMES[game].name} (deathmatch)` });
      expect(r.players!.map((p) => [p.name, p.ping])).toEqual([["Marine", 35], ["a, ping = 1, rate = 2", 60]]);
    }
  });

  it("reads the clan, and the other layout when the version misleads", () => {
    expect(parseInfoResponse(infoResponse({ game: "quake4", players: PLAYERS }, 5), 5)).toMatchObject({ protocol: "2.85", players: [{ client: 0, clan: "UAC" }, { client: 3, clan: "" }] });
    const modded = infoResponse({ game: "doom3", players: PLAYERS }, 5);
    modded.writeInt32LE((2 << 16) | 1, 2 + "infoResponse\0".length + 4);
    expect(parseInfoResponse(modded, 5)!.players.map((p) => p.name)).toEqual(["Marine", "a, ping = 1, rate = 2"]);
  });

  it("ignores another challenge and refuses cut or broken replies", () => {
    const whole = infoResponse({ players: PLAYERS }, 5);
    expect(parseInfoResponse(whole, 6)).toBeNull();
    expect(parseInfoResponse(Buffer.from([0xff, 0xff, 0x41]), 5)).toBeNull();
    expect(parseInfoResponse(Buffer.alloc(0), 5)).toBeNull();
    for (let n = 16; n < whole.length; n++) expect(() => parseInfoResponse(whole.subarray(0, n), 5), String(n)).toThrow(/Malformed/);
    const twice = infoResponse({ players: [PLAYERS[1]!, PLAYERS[1]!] }, 5);
    expect(() => parseInfoResponse(twice, 5)).toThrow(/Malformed/);
  });

  it("rejects a broken reply and times out on silence", async () => {
    const broken = await fakeUdp((m, reply) => reply(infoResponse({ players: PLAYERS }, m.readInt32LE(m.length - 4)).subarray(0, 60)));
    const silent = await fakeUdp(() => undefined);
    cleanups.push(broken.close, silent.close);
    await expect(queryIdTech4({ host: "127.0.0.1", port: broken.port, gameName: "Doom 3" })).rejects.toThrow(/Malformed/);
    await expect(queryIdTech4({ host: "127.0.0.1", port: silent.port, gameName: "Doom 3", timeoutMs: 60 })).rejects.toThrow(/timed out/);
  });
});

describe("id Tech 4 RCON", () => {
  it("sends NUL-terminated strings and hides the 'no output' text", async () => {
    const { srv, exec } = await setup();
    expect(await exec('say "Élan"')).toBe("");
    expect(srv.received[0]).toEqual(Buffer.from('\xff\xffrcon\0secret\0say "Elan"\0', "latin1"));
    expect(id4Packet("getInfo", -2)).toEqual(Buffer.from("\xff\xffgetInfo\0\xfe\xff\xff\xff", "latin1"));
  });

  it("joins the datagrams of a long answer", async () => {
    const { exec } = await setup({ responses: { listCmds: "y".repeat(4000) } });
    expect(await exec("listCmds")).toBe("y".repeat(4000));
  });

  it("reports a wrong password and a disabled console, in both numberings", async () => {
    for (const game of ["doom3", "quake4"] as const) {
      const wrong = await setup({ game }, "wrong-pw");
      const err = await wrong.client.exec("serverInfo").catch((e: Error) => e);
      expect(String(err)).toMatch(/authentication failed/);
      expect(String(err)).not.toContain("wrong-pw");
      expect(wrong.srv.received).toHaveLength(1);
      const off = await setup({ game, password: "" });
      await expect(off.client.exec("serverInfo")).rejects.toThrow(/disabled/);
    }
  });

  it("refuses unsafe commands and passwords", async () => {
    const { srv, client } = await setup();
    await expect(client.exec("say a\0quit")).rejects.toThrow(/newlines/);
    await expect(client.exec("say a\nquit")).rejects.toThrow(/newlines/);
    await expect(client.exec("x".repeat(1100))).rejects.toThrow(/too long/);
    expect(srv.received).toHaveLength(0);
    expect(() => new IdTech4RconClient({ host: "h", port: 1, password: "50%" })).toThrow(/%/);
    expect(() => new IdTech4RconClient({ host: "h", port: 1, password: "a\0b" })).toThrow(/ASCII/);
  });

  it("rejects a cut print message, times out and closes", async () => {
    const cut = await fakeUdp((_m, reply) => reply(Buffer.from("\xff\xffprint\0\x02\0\0\0no end", "latin1")));
    cleanups.push(cut.close);
    await expect(new IdTech4RconClient({ host: "127.0.0.1", port: cut.port, password: "x" }).exec("a")).rejects.toThrow(/Malformed/);
    const { client } = await setup({ silent: true });
    await expect(client.exec("a")).rejects.toThrow(/timed out/);
    const pending = client.exec("a");
    client.close();
    await expect(pending).rejects.toThrow(/closed/);
  });
});

describe("id Tech 4 administration", () => {
  it("lists clients with the number kick takes, then kicks", async () => {
    const { srv, exec } = await setup({ players: PLAYERS });
    const players = await idtech4Driver.players!(exec);
    expect(players.map((p) => [p.userId, p.name, p.ping])).toEqual([[0, "Marine", 35], [3, "a, ping = 1, rate = 2", 60]]);
    for (const c of renderPlayerAction("doom3", "none", { action: "kick", userId: 3, name: '"; quit', reason: "x\nquit" })) await exec(c);
    expect(srv.commands.at(-1)).toBe("kick 3");
    expect(srv.players).toHaveLength(1);
  });

  it("refuses output it does not know instead of showing an empty server", () => {
    expect(parseId4Clients("server 'x' IP = 192.0.2.1:27666\n")).toEqual([]);
    expect(() => parseId4Clients("Unknown command 'serverInfo'")).toThrow(/Unexpected/);
    expect(() => parseId4Clients("client 1: other layout")).toThrow(/Unexpected/);
  });

  it("changes the map in two steps and has no ban", () => {
    expect(renderQuickAction("changelevel", "quake4", { map: "mp/q4dm3" })).toEqual(["si_map mp/q4dm3", "serverMapRestart"]);
    expect(() => renderPlayerAction("quake4", "none", { action: "banip", ip: "192.0.2.1" })).toThrow(/not supported/);
    for (const g of ["doom3", "quake4"] as const) expect(GAMES[g].caps).toMatchObject({ ban: false, logs: false });
  });
});
