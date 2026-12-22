import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { A2SInfo, ScanResponse } from "@rcon/shared";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { openMemoryDb } from "../src/lib/db.js";
import { identifyA2S, identifyGameSpy, identifyQ3, isPrivateIpv4, localNetworks, parseTargets, scanServers, ScanError } from "../src/services/discovery.js";
import { fakeUdpServer } from "./fakes.js";
import { fakeGameSpyServer, fakeMinecraftServer, fakeQ3Server } from "./fakes-games.js";

const info = (o: Partial<A2SInfo>): A2SInfo => ({
  name: "x", map: "m", folder: "", game: "", players: 0, maxPlayers: 0, bots: 0, serverType: "d", environment: "l", visibility: "public", vac: false, version: "", ...o,
});

describe("targets", () => {
  it("expands private CIDRs and lists, skipping network/broadcast", () => {
    expect(parseTargets("192.168.1.0/30")).toEqual(["192.168.1.1", "192.168.1.2"]);
    expect(parseTargets("10.0.0.5, 10.0.0.9 10.0.0.5")).toEqual(["10.0.0.5", "10.0.0.9"]);
    expect(parseTargets("172.16.4.0/24")).toHaveLength(254);
    expect(parseTargets("127.0.0.1/32")).toEqual(["127.0.0.1"]);
  });
  it("refuses public addresses, big networks and junk", () => {
    expect(() => parseTargets("8.8.8.8")).toThrow(/private or loopback/);
    expect(() => parseTargets("172.32.0.1")).toThrow(/private/);
    expect(() => parseTargets("10.0.0.0/16")).toThrow(/\/24 or smaller/);
    expect(() => parseTargets("192.168.1.300")).toThrow(ScanError);
    expect(() => parseTargets("example.com")).toThrow(ScanError);
    expect(() => parseTargets("")).toThrow(ScanError);
    expect(isPrivateIpv4("192.168.0.1") && isPrivateIpv4("10.1.2.3") && isPrivateIpv4("127.0.0.1")).toBe(true);
    expect(isPrivateIpv4("100.64.0.1") || isPrivateIpv4("169.254.1.1")).toBe(false);
  });
  it("lists this machine's private networks as /24", () => {
    const nets = localNetworks({
      en0: [{ address: "192.168.1.23", family: "IPv4", internal: false, netmask: "255.255.255.0", mac: "", cidr: "192.168.1.23/24" }],
      lo0: [{ address: "127.0.0.1", family: "IPv4", internal: true, netmask: "255.0.0.0", mac: "", cidr: "127.0.0.1/8" }],
      utun: [{ address: "203.0.113.5", family: "IPv4", internal: false, netmask: "255.255.255.0", mac: "", cidr: "203.0.113.5/24" }],
    });
    expect(nets).toEqual([{ name: "en0", address: "192.168.1.23", cidr: "192.168.1.0/24" }]);
  });
});

describe("identification", () => {
  it("maps A2S app ids and folders to modules", () => {
    expect(identifyA2S(info({ appId: 730, folder: "csgo" }))).toBe("cs2");
    expect(identifyA2S(info({ appId: 240, folder: "cstrike" }))).toBe("css");
    expect(identifyA2S(info({ folder: "cstrike" }))).toBe("cs16");
    expect(identifyA2S(info({ appId: 10, folder: "cstrike" }))).toBe("cs16");
    expect(identifyA2S(info({ appId: 440, folder: "tf" }))).toBe("tf2");
    expect(identifyA2S(info({ appId: 550 }))).toBe("l4d2");
    expect(identifyA2S(info({ folder: "garrysmod" }))).toBe("gmod");
    expect(identifyA2S(info({ appId: 252490, folder: "rust" }))).toBeNull();
  });
  it("tells Quake Live from Quake III and UT2004 from UT99", () => {
    expect(identifyQ3(info({ version: "Q3 1.32c linux-i386", folder: "baseq3" }))).toBe("q3a");
    expect(identifyQ3(info({ version: "QuakeLive 1069 linux-x64", folder: "baseqz" }))).toBe("ql");
    expect(identifyGameSpy(info({ gamePort: 7777 }), 7778)).toEqual({ game: "ut99", port: 7777 });
    expect(identifyGameSpy(info({ gamePort: 7777 }), 7787)).toEqual({ game: "ut2004", port: 7777 });
    expect(identifyGameSpy(info({ version: "3369" }), 7787)).toEqual({ game: "ut2004", port: 7777 });
    expect(identifyGameSpy(info({ version: "451" }), 7778)).toEqual({ game: "ut99", port: 7777 });
  });
});

describe("scanning fakes on 127.0.0.1", () => {
  const closers: (() => Promise<void>)[] = [];
  const ports = { cs2: 0, css: 0, cs16: 0, q3: 0, mc: 0, ut: 0 };
  let app: FastifyInstance;

  beforeAll(async () => {
    const cs2 = await fakeUdpServer({ infoFormat: "source" });
    const css = await fakeUdpServer({ infoFormat: "source", folder: "cstrike", appId: 240, gameName: "Counter-Strike: Source" });
    const cs16 = await fakeUdpServer({ infoFormat: "goldsrc" });
    const q3 = await fakeQ3Server({ hostname: "Arena" });
    const mc = await fakeMinecraftServer({});
    const ut = await fakeGameSpyServer({ hostname: "Deck16" });
    Object.assign(ports, { cs2: cs2.port, css: css.port, cs16: cs16.port, q3: q3.port, mc: mc.statusPort, ut: ut.port });
    closers.push(cs2.close, css.close, cs16.close, q3.close, mc.close, ut.close);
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
  });
  afterAll(async () => {
    await app.close();
    await Promise.all(closers.map((c) => c()));
  });

  it("finds and identifies every protocol, and flags servers already added (same game only)", async () => {
    const r = await scanServers({
      hosts: ["127.0.0.1"],
      ports: { a2s: [ports.cs2, ports.css, ports.cs16], q3: [ports.q3], gamespy: [ports.ut], minecraft: [ports.mc] },
      existing: [{ id: 42, game: "css", host: "localhost", port: ports.css } as never, { id: 43, game: "cs2", host: "127.0.0.1", port: ports.css } as never],
      timeoutMs: 800,
    });
    const byGame = Object.fromEntries(r.hits.map((h) => [h.game, h]));
    expect(Object.keys(byGame).sort()).toEqual(["cs16", "cs2", "css", "minecraft", "q3a", "ut99"]);
    expect(byGame.cs2).toMatchObject({ host: "127.0.0.1", port: ports.cs2, name: "LAN Party #1", map: "de_mirage", existingServerId: null });
    expect(byGame.css).toMatchObject({ port: ports.css, existingServerId: 42 });
    expect(byGame.q3a).toMatchObject({ name: "Arena" });
    expect(byGame.ut99).toMatchObject({ queryPort: ports.ut, port: 7777, name: "Deck16" });
    expect(r.probes).toBe(6);
  });

  it("POST /api/scan is admin only and validates targets", async () => {
    const H = { host: "127.0.0.1:8742", origin: "http://127.0.0.1:8742", "content-type": "application/json" };
    expect((await app.inject({ method: "POST", url: "/api/scan", headers: H, payload: { mode: "local" } })).statusCode).toBe(401);
    const setup = await app.inject({ method: "POST", url: "/api/auth/setup", headers: H, payload: { username: "admin", password: "long-enough-pass" } });
    const cookie = String(setup.headers["set-cookie"]).split(";")[0]!;
    const bad = await app.inject({ method: "POST", url: "/api/scan", headers: { ...H, cookie }, payload: { mode: "custom", target: "1.1.1.0/24" } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toMatch(/private/);
    const nets = await app.inject({ method: "GET", url: "/api/scan/networks", headers: { ...H, cookie } });
    expect(nets.statusCode).toBe(200);
    const one = await app.inject({ method: "POST", url: "/api/scan", headers: { ...H, cookie }, payload: { mode: "custom", target: "127.0.0.2" } });
    expect(one.statusCode).toBe(200);
    expect((one.json() as ScanResponse).hosts).toBe(1);
  }, 30_000);
});
