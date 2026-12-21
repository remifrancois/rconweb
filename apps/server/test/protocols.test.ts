import { afterEach, describe, expect, it } from "vitest";
import { encodePacket, PacketDecoder, SourceRconClient } from "../src/protocols/source-rcon.js";
import { GoldSrcRconClient } from "../src/protocols/goldsrc-rcon.js";
import { queryInfo, queryPlayers } from "../src/protocols/a2s.js";
import { fakeSourceServer, fakeUdpServer } from "./fakes.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

describe("Source RCON packets", () => {
  it("round-trips through the decoder, even byte by byte", () => {
    const a = encodePacket(7, 2, "status");
    const b = encodePacket(8, 0, "");
    const dec = new PacketDecoder();
    const out = [];
    for (const byte of Buffer.concat([a, b])) out.push(...dec.push(Buffer.from([byte])));
    expect(out).toEqual([
      { id: 7, type: 2, body: "status" },
      { id: 8, type: 0, body: "" },
    ]);
  });

  it("rejects absurd packet sizes", () => {
    const bad = Buffer.alloc(12);
    bad.writeInt32LE(5, 0);
    expect(() => new PacketDecoder().push(bad)).toThrow(/Invalid RCON packet size/);
  });
});

describe("SourceRconClient", () => {
  it("authenticates and joins multi-packet responses using the mirrored terminator", async () => {
    const big = "x".repeat(9000) + "END";
    const srv = await fakeSourceServer({ password: "secret", responses: { status: big, say: "" }, chunk: 4000 });
    cleanups.push(srv.close);
    const c = new SourceRconClient({ host: "127.0.0.1", port: srv.port, password: "secret" });
    cleanups.push(() => c.close());
    const started = Date.now();
    expect(await c.exec("status")).toBe(big);
    expect(Date.now() - started).toBeLessThan(500);
    expect(await c.exec("say")).toBe("");
  });

  it("serialises concurrent commands on one connection", async () => {
    const srv = await fakeSourceServer({ password: "pw", responses: { a: "A\n", b: "B\n", c: "C\n" }, trickle: true });
    cleanups.push(srv.close);
    const c = new SourceRconClient({ host: "127.0.0.1", port: srv.port, password: "pw" });
    cleanups.push(() => c.close());
    expect(await Promise.all([c.exec("a"), c.exec("b"), c.exec("c")])).toEqual(["A\n", "B\n", "C\n"]);
    expect(srv.commands).toEqual(["a", "b", "c"]);
  });

  it("reports a bad password", async () => {
    const srv = await fakeSourceServer({ password: "right", responses: {} });
    cleanups.push(srv.close);
    const c = new SourceRconClient({ host: "127.0.0.1", port: srv.port, password: "wrong" });
    await expect(c.exec("status")).rejects.toThrow(/bad password/);
  });

  it("still resolves when the server never mirrors the terminator", async () => {
    const srv = await fakeSourceServer({ password: "pw", responses: { status: "hello" }, mirror: false });
    cleanups.push(srv.close);
    const c = new SourceRconClient({ host: "127.0.0.1", port: srv.port, password: "pw", quietMs: 300 });
    cleanups.push(() => c.close());
    expect(await c.exec("status")).toBe("hello");
  });

  it("fails fast when nothing listens", async () => {
    const c = new SourceRconClient({ host: "127.0.0.1", port: 1, password: "pw", timeoutMs: 1000 });
    await expect(c.exec("status")).rejects.toThrow();
  });
});

describe("GoldSrcRconClient (CS 1.6)", () => {
  it("does the challenge handshake and returns output", async () => {
    const srv = await fakeUdpServer({ password: "pw16", responses: { status: "hostname: test\n" } });
    cleanups.push(srv.close);
    const c = new GoldSrcRconClient({ host: "127.0.0.1", port: srv.port, password: "pw16", quietMs: 100 });
    await c.connect();
    expect(await c.exec("status")).toBe("hostname: test\n");
  });

  it("reassembles split replies sent out of order", async () => {
    const long = "y".repeat(1500);
    const srv = await fakeUdpServer({ password: "pw16", responses: { cvarlist: long }, splitRcon: true });
    cleanups.push(srv.close);
    const c = new GoldSrcRconClient({ host: "127.0.0.1", port: srv.port, password: "pw16", quietMs: 100 });
    expect(await c.exec("cvarlist")).toBe(long);
  });

  it("reports a bad password", async () => {
    const srv = await fakeUdpServer({ password: "pw16" });
    cleanups.push(srv.close);
    const c = new GoldSrcRconClient({ host: "127.0.0.1", port: srv.port, password: "nope", quietMs: 100 });
    await expect(c.exec("status")).rejects.toThrow(/bad password/);
  });

  it("refuses passwords that would break out of the quotes", () => {
    expect(() => new GoldSrcRconClient({ host: "127.0.0.1", port: 1, password: 'a" quit' })).toThrow();
  });
});

describe("A2S queries", () => {
  it("answers the challenge and parses Source A2S_INFO", async () => {
    const srv = await fakeUdpServer({ infoFormat: "source" });
    cleanups.push(srv.close);
    const { info, ping } = await queryInfo({ host: "127.0.0.1", port: srv.port, goldsrc: false });
    expect(info).toMatchObject({
      name: "LAN Party #1",
      map: "de_mirage",
      players: 3,
      maxPlayers: 10,
      bots: 1,
      vac: true,
      version: "1.40.1.2",
      gamePort: 27015,
      keywords: "secure,competitive",
    });
    expect(ping).toBeGreaterThanOrEqual(0);
  });

  it("parses the GoldSrc 'm' info format", async () => {
    const srv = await fakeUdpServer({ infoFormat: "goldsrc" });
    cleanups.push(srv.close);
    const { info } = await queryInfo({ host: "127.0.0.1", port: srv.port, goldsrc: true });
    expect(info).toMatchObject({ name: "Old School 1.6", map: "de_dust2", players: 5, maxPlayers: 32, bots: 2, vac: true });
  });

  it("parses A2S_PLAYER", async () => {
    const srv = await fakeUdpServer({});
    cleanups.push(srv.close);
    const players = await queryPlayers({ host: "127.0.0.1", port: srv.port, goldsrc: false });
    expect(players).toEqual([
      { name: "s1mple", score: 21, duration: 754 },
      { name: "ZywOo", score: 25, duration: 61 },
    ]);
  });

  it("times out on a silent port", async () => {
    await expect(queryInfo({ host: "127.0.0.1", port: 9, goldsrc: false, timeoutMs: 300 })).rejects.toThrow();
  });
});
