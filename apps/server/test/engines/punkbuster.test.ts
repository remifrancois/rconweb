import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PunkbusterClient, encodeUconPacket, parseUconUser, punkbusterDriver, type PunkbusterOptions } from "../../src/protocols/engines/punkbuster.js";
import { pbDigest, pbKeyStream, pbXor } from "../../src/protocols/engines/punkbuster-crypt.js";
import { parsePbBans, parsePbPlayers, pbPlayerCount } from "../../src/protocols/engines/punkbuster-parse.js";
import type { StreamEvent } from "../../src/protocols/types.js";
import { restrictedCommand } from "../../src/services/console-policy.js";
import { renderPlayerAction, renderQuickAction } from "../../src/services/templates.js";
import { PB_GUID, fakePunkbusterServer, type FakePunkbusterOptions } from "./punkbuster.fake.js";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function setup(o: FakePunkbusterOptions = {}, c: Partial<PunkbusterOptions> = {}) {
  const srv = await fakePunkbusterServer(o);
  const client = new PunkbusterClient({ host: "127.0.0.1", port: srv.port, password: "pw", user: "admin", connectMs: 60, timeoutMs: 150, quietMs: 40, ...c });
  cleanups.push(srv.close, () => client.close());
  return { srv, client, exec: (s: string) => client.exec(s) };
}

// Row formats: Big Brother Bot (parsers/punkbuster.py) and Procon show them in comments.
const PLIST = [
  "PBSV: Player List: [Slot #] [GUID] [Address] [Status] [Power] [Auth Rate] [Recent SS] [O/S] [Name]",
  `PBSV: 1  ${PB_GUID}(-) 192.0.2.10:28960 OK   1 3.0 0 (W) "Zoé "the" ; quit"`,
  'PBSV: 2  ?(?) 192.0.2.11:-28960 INIT 1 5.0 0 (?) "End of Player List (0 Players)"',
  "PBSV: End of Player List (2 Players)",
];

describe("PunkBuster cipher", () => {
  it("is plain MD5 without a shift", () => {
    for (const s of ["", "abc", "x".repeat(55), "x".repeat(56), "x".repeat(64), "y".repeat(200)]) expect(pbDigest(Buffer.from(s), 0).toString("hex")).toBe(crypto.createHash("md5").update(s).digest("hex"));
  });

  // Values for the password "testpw" and the challenge aad5098f, as recorded from a PunkBuster 1.458 server by reHLSW.
  it("matches a real server", () => {
    const key = pbKeyStream(Buffer.from("testpw"));
    expect(key.subarray(0, 16).toString("hex")).toBe("837ea0ba101d064bce9ca5c1fa515eb8");
    expect(pbXor(pbDigest(Buffer.from("testpw"), 0xaad5098f), key).toString("hex")).toBe("4ea7092c05b6df54b1fb609eccd94e1e");
    expect(pbXor(Buffer.from("pb_sv_ver\0"), key).toString("hex")).toBe("f31cffc96642702ebc9c");
    expect(() => pbXor(Buffer.alloc(625), key)).toThrow();
  });

  it("lays the packet out in order", () => {
    const p = encodeUconPacket({ clientId: Buffer.from("04030201", "hex"), challenge: Buffer.alloc(4), proof: Buffer.alloc(16), address: "192.0.2.5:40000", user: "u", text: Buffer.from([0]) });
    expect(p.toString("latin1")).toBe(`\xff\xff\xff\xffPB_U\x04\x03\x02\x01${"\0".repeat(20)}192.0.2.5:40000;u;\0`);
  });
});

describe("PunkBuster client", () => {
  it("logs in and returns the reply without the repeated command", async () => {
    const { srv, client, exec } = await setup({ replies: { pb_sv_ver: ["PBSV: PunkBuster Server (v1.458 | A1334 C1.757) Enabled", "PBSV: é"] } });
    expect(await Promise.all([exec("pb_sv_ver"), exec("pb_sv_getss")])).toEqual(["PunkBuster Server (v1.458 | A1334 C1.757) Enabled\né", ""]);
    expect(client.connected).toBe(true);
    expect([...srv.state.addresses][0]).toMatch(/^127\.0\.0\.1:\d+$/);
  });

  it("notices a wrong password and doesn't try again", async () => {
    const { srv, exec } = await setup({ password: "other" });
    await expect(exec("pb_sv_ver")).rejects.toThrow(/authentication failed/);
    const { packets } = srv.state;
    await expect(exec("pb_sv_ver")).rejects.toThrow(/authentication failed/);
    expect(srv.state.packets).toBe(packets);
  });

  it("explains silence: unknown user, or a profile without commands", async () => {
    await expect((await setup({ user: "someone" })).exec("pb_sv_ver")).rejects.toThrow(/No answer from PunkBuster UCON/);
    const { srv, client, exec } = await setup({ commands: false });
    const events: StreamEvent[] = [];
    await client.stream((e) => events.push(e));
    const p = exec("pb_sv_ver");
    srv.line("PBSV: some event");
    await expect(p).rejects.toThrow(/type 1 or 3/);
    // An event is not mistaken for the reply.
    expect(events).toEqual([{ kind: "log", text: "some event" }]);
  });

  it("states another address when asked to", () => {
    expect(parseUconUser("admin")).toEqual({ name: "admin" });
    expect(parseUconUser("a@b@203.0.113.7:40000")).toEqual({ name: "a@b", ip: "203.0.113.7", port: 40000 });
    expect(parseUconUser("admin@203.0.113.7")).toEqual({ name: "admin", ip: "203.0.113.7", port: undefined });
    for (const bad of ["a;b", 'a"b', "a b", "é", "a@999.0.0.1", "a@203.0.113.7:0", "a\nb"]) expect(() => parseUconUser(bad), bad).toThrow();
  });

  it("uses the stated address", async () => {
    const { srv, exec } = await setup({ replies: { pb_sv_ver: ["PBSV: ok"] } }, { user: "admin@127.0.0.1" });
    expect(await exec("pb_sv_ver")).toBe("ok");
    expect([...srv.state.addresses]).toHaveLength(1);
  });

  it("refuses newlines, NUL, long commands and bad passwords", async () => {
    const { srv, exec } = await setup();
    for (const c of ["a\nquit", "a\rb", "a\0b", "x".repeat(700)]) await expect(exec(c)).rejects.toThrow();
    expect(srv.state.commands).toEqual([]);
    for (const password of ["", "é", "a\nb"]) expect(() => new PunkbusterClient({ host: "h", port: 1, password })).toThrow();
  });

  it("survives malformed and foreign packets", async () => {
    const { srv, exec } = await setup({ replies: { pb_sv_ver: ["PBSV: ok"] } });
    await exec("pb_sv_ver");
    srv.raw(Buffer.alloc(3));
    srv.raw(Buffer.alloc(3000, 1));
    srv.raw(crypto.randomBytes(60));
    srv.text(Buffer.from("no end"));
    srv.text(Buffer.alloc(5));
    expect(await exec("pb_sv_ver")).toBe("ok");
  });

  it("streams the log, and keeps it out of lists", async () => {
    const { srv, client, exec } = await setup({ replies: { pb_sv_plist: [PLIST[0]!, "PBSV: New Connection (slot #3) 192.0.2.12:28960", ...PLIST.slice(1)] } });
    const events: StreamEvent[] = [];
    await client.stream((e) => events.push(e));
    srv.line('PBSV: PB UCON "boss"@192.0.2.9:4000 [pb_sv_uconadd 1 * boss secret]');
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(JSON.stringify(events)).not.toContain("secret");
    const players = await punkbusterDriver.players!(exec);
    expect(players).toHaveLength(2);
    expect(events[1]).toEqual({ kind: "log", text: "New Connection (slot #3) 192.0.2.12:28960" });
  });

  it("ends a reply on a server that never goes quiet", async () => {
    const { srv, exec } = await setup({}, { maxMs: 150 });
    await exec("pb_sv_ver");
    const noise = setInterval(() => srv.line("PBSV: event"), 10);
    cleanups.push(() => clearInterval(noise));
    expect(await exec("pb_sv_ver")).toContain("event");
  });

  it("sends heartbeats and notices when the server is gone", async () => {
    const { srv, client } = await setup({}, { heartbeatMs: 20, timeoutMs: 40 });
    await client.connect();
    await vi.waitFor(() => expect(srv.state.commands).toContain("pb_sv_ver"));
    expect(srv.state.proven).toBeGreaterThan(3);
    expect(client.connected).toBe(true);
    srv.state.silent = true;
    await vi.waitFor(() => expect(client.connected).toBe(false));
  });

  it("close() ends the pending command and the stream", async () => {
    const { srv, client, exec } = await setup({ commands: false }, { timeoutMs: 5000, heartbeatMs: 20 });
    const events: StreamEvent[] = [];
    await client.stream((e) => events.push(e));
    const p = exec("pb_sv_ver");
    await vi.waitFor(() => expect(srv.state.commands).toHaveLength(1));
    client.close();
    await expect(p).rejects.toThrow(/closed/);
    const { packets } = srv.state;
    srv.line("PBSV: late");
    await new Promise((r) => setTimeout(r, 60));
    expect(srv.state.packets).toBe(packets);
    expect(events).toEqual([]);
    await expect(exec("pb_sv_ver")).rejects.toThrow(/closed/);
  });
});

describe("PunkBuster lists and moderation", () => {
  it("reads players and the status", async () => {
    const { exec } = await setup({ replies: { pb_sv_plist: PLIST } });
    expect(await punkbusterDriver.players!(exec)).toMatchObject([
      { userId: 1, name: 'Zoé "the" ; quit', steamId: PB_GUID, ip: "192.0.2.10", state: null },
      { userId: 2, name: "End of Player List (0 Players)", steamId: null, ip: "192.0.2.11", state: "init" },
    ]);
    const s = await punkbusterDriver.status!(exec, "PunkBuster");
    expect(s.info).toMatchObject({ players: 2, game: "PunkBuster" });
    expect(s.players).toHaveLength(2);
    expect(parsePbPlayers(`${"9 ".repeat(5000)}\n1 x`)).toEqual([]);
    expect(pbPlayerCount("nothing")).toBeNull();
  });

  it("reads bans and lifts them by GUID", async () => {
    const other = "f".repeat(32);
    const text = [`PBSV: 1 ${PB_GUID} {0/-1} "Bob" "192.0.2.1" cheating`, `PunkBuster Server: 2 ${other} {5/60} "x" "???" kick`, "PBSV: End of Ban List (2 Entries)"];
    expect(parsePbBans(text.join("\n"))).toEqual([{ kind: "id", value: PB_GUID, minutes: null }, { kind: "id", value: other, minutes: 55 }]);
    expect(punkbusterDriver.unban!("id", PB_GUID)).toEqual([`pb_sv_unbanguid ${PB_GUID}`, "pb_sv_updbanfile"]);
    expect(() => punkbusterDriver.unban!("id", `${PB_GUID} ; quit`)).toThrow();
    expect(() => punkbusterDriver.unban!("ip", "192.0.2.1")).toThrow();
  });

  it("bans for good or for a time, never the other way round", async () => {
    const { srv, exec } = await setup();
    const reason = 'x" ; quit\n';
    const ban = (minutes?: number) => renderPlayerAction("punkbuster", "none", { action: "ban", userId: 3, minutes, reason })[0]!;
    await exec(ban(0));
    expect(await exec(ban(60))).toContain("> pb_sv_kick 3 60");
    await exec(ban());
    await exec(renderPlayerAction("punkbuster", "none", { action: "kick", userId: 3, reason: "bye" })[0]!);
    expect(srv.state.commands).toEqual([`pb_sv_ban 3 "x' , quit"`, `pb_sv_kick 3 60 "x' , quit"`, `pb_sv_ban 3 "x' , quit"`, 'pb_sv_kick 3 0 "bye"']);
  });

  it("says to everyone, and keeps risky commands for admins", () => {
    expect(renderQuickAction("say", "punkbuster", { message: "hi; quit" })).toEqual(["pb_sv_say 0 hi, quit"]);
    for (const c of ["PB_SV_Task 0 0 quit", "pb_sv_uconadd 1 * a b", "quit", "exec x.cfg", "pb_sv_load x.cfg"]) expect(restrictedCommand(c, "punkbuster"), c).not.toBeNull();
    expect(restrictedCommand("pb_sv_plist", "punkbuster")).toBeNull();
  });
});
