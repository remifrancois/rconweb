/** Regression tests for the security rules that are not tied to one feature. */
import crypto from "node:crypto";
import dgram from "node:dgram";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { WsEvent } from "@rcon/shared";
import { buildApp } from "../src/app.js";
import type { AppOptions } from "../src/options.js";
import { DUMMY_HASH, hashPassword, needsRehash, SecretBox, verifyPassword } from "../src/lib/crypto.js";
import { openDb, openMemoryDb } from "../src/lib/db.js";
import { weakPassword } from "../src/lib/password-rules.js";
import { forUser, redactPasswords, redactSecrets } from "../src/lib/redact.js";
import { rateLimitKey } from "../src/plugins.js";
import { GoldSrcRconClient } from "../src/protocols/goldsrc-rcon.js";
import { slpToResult } from "../src/protocols/minecraft.js";
import { q3Packet } from "../src/protocols/q3.js";
import { GoldSrcSplitAssembler } from "../src/protocols/split.js";
import { commandLine } from "../src/routes/shared.js";
import { restrictedCommand } from "../src/services/console-policy.js";

const HOST = "127.0.0.1:8742";
const PASSWORD = "correct horse battery";
let app: FastifyInstance | undefined;

async function start(over: Partial<AppOptions> = {}) {
  const built = await buildApp({
    db: openMemoryDb(),
    box: new SecretBox(crypto.randomBytes(32)),
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    port: 8742,
    pollIntervalSec: 60,
    allowedHosts: ["127.0.0.1"],
    extraOrigins: [],
    startPoller: false,
    ...over,
  });
  app = built.app;
  await app.ready();
  return built;
}
const post = (url: string, body: unknown, headers: Record<string, string> = {}, remoteAddress = "127.0.0.1") =>
  app!.inject({ method: "POST", url, remoteAddress, headers: { host: HOST, "content-type": "application/json", ...headers }, payload: JSON.stringify(body) });
const setup = (body: object = {}, headers = {}) => post("/api/auth/setup", { username: "admin", password: PASSWORD, ...body }, headers);

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("command injection", () => {
  // In latin1, Node keeps the low byte: U+013B → ";", U+0122 → '"', U+010A → newline.
  const tricky = "\u013bquit\u0122\u010a";

  it("does not let wide characters turn into separators in Quake packets", () => {
    const sent = q3Packet(`rcon pw say ${tricky}`).subarray(4);
    expect(sent.toString("utf8")).toBe(`rcon pw say ${tricky}`);
    for (const byte of [0x3b, 0x22, 0x0a]) expect(sent.includes(byte)).toBe(false);
  });

  it("does not let wide characters turn into separators in CS 1.6 packets", async () => {
    const sock = dgram.createSocket("udp4");
    let sent = Buffer.alloc(0);
    sock.on("message", (msg, r) => {
      const challenge = msg.includes("challenge rcon");
      if (!challenge) sent = msg;
      sock.send(Buffer.concat([Buffer.from([255, 255, 255, 255]), Buffer.from(challenge ? "challenge rcon 1\n" : "lok\0")]), r.port, r.address);
    });
    await new Promise<void>((r) => sock.bind(0, "127.0.0.1", r));
    const client = new GoldSrcRconClient({ host: "127.0.0.1", port: (sock.address() as AddressInfo).port, password: "pw" });
    await client.exec(`say ${tricky}`);
    client.close();
    sock.close();
    expect(sent.includes(0x3b)).toBe(false);
    expect(sent.toString("utf8")).toContain(tricky);
  });

  it("accepts a single line only", () => {
    for (const bad of ["a\nquit", "a\rquit", "a\u0000quit", "a\u2028quit", "a\u0085quit"]) expect(commandLine.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(commandLine.safeParse('say "Rémi\tok"').success).toBe(true);
  });
});

describe("console policy", () => {
  it("blocks server control, RCON access and indirections for operators", () => {
    for (const line of ["quit", "killserver", "say hi;quit", 'say "a";"quit"', "rcon_password x", "toggle rcon_password", 'sm_cvar rcon_password "x"', "sv_rcon_whitelist_address 1.2.3.4", "alias a quit", "plugin_load x", "ulx luarun x", "amx_addadmin me abcdef"])
      expect(restrictedCommand(line, "css"), line).not.toBeNull();
    for (const line of ["stop", "/stop", "minecraft:stop", "/minecraft:op me", "execute as @a run op me"]) expect(restrictedCommand(line, "minecraft"), line).not.toBeNull();
    expect(restrictedCommand("vstr nextmap", "q3a")).toBe("vstr");
    for (const line of ["admin.password x", "vars.adminPassword x"]) expect(restrictedCommand(line, "bf4"), line).not.toBeNull();
    // id Tech 4 replaces $name by its value, even in chat.
    for (const line of ["say $net_serverRemoteConsolePassword", "say $net_clientRemoteConsolePassword"]) expect(restrictedCommand(line, "doom3"), line).not.toBeNull();
    expect(restrictedCommand("say $master_rcon_password", "qw")).not.toBeNull();
    expect(restrictedCommand("pb_sv_uconadd 1 * me x", "q3a")).not.toBeNull();
    for (const line of ["rcon.password x", "find rcon.sslpwd"]) expect(restrictedCommand(line, "rust"), line).not.toBeNull();
    for (const line of ['ChangeAuthPassword "Admin" "x"', "QuitGame", 'CallVote "<x/>"']) expect(restrictedCommand(line, "tm2020"), line).not.toBeNull();
  });

  it("leaves everyday commands alone", () => {
    for (const line of ["status", "mp_restartgame 1", "changelevel de_dust2", "sv_password lan", "say stop camping", "ulx kick bob", "sm_kick #3"]) expect(restrictedCommand(line, "css"), line).toBeNull();
    for (const line of ["say please stop", "kick Steve", "whitelist add Alex"]) expect(restrictedCommand(line, "minecraft"), line).toBeNull();
  });
});

describe("redaction", () => {
  it("blanks secrets in console text, whatever the notation", () => {
    for (const s of ["rcon_password hunter2", 'rcon_password "hunter2"', '"rcon_password" = "hunter2"', '"rcon_password" is:"hunter2"', "sv_setsteamaccount hunter2", 'exec x; sv_logsecret "hunter2"']) expect(redactSecrets(s), s).not.toContain("hunter2");
    expect(redactSecrets('logaddress_add_http "http://10.0.0.5:8743/log/3/123456789"')).toContain("/log/3/***");
    expect(redactSecrets("sv_password lan")).toBe("sv_password lan");
    for (const s of ["admin.password hunter2", "admin.enableRemoteConsole boss hunter2 4711", "mm_rcon.rconPassword hunter2", "rcon.password hunter2", 'rcon.password: "hunter2"', 'rcon.sslpwd: "hunter2"', "pb_sv_httpkey hunter2", "pb_sv_uconadd 1 10.0.0.5 boss hunter2", "net_serverRemoteConsolePassword hunter2", 'master_rcon_password "hunter2"', 'vars.adminPassword "hunter2"', 'ChangeAuthPassword "SuperAdmin" "hunter2"', "changeauthpassword Admin hunter2"]) expect(redactSecrets(s), s).not.toContain("hunter2");
    expect(redactSecrets('ChangeAuthPassword "SuperAdmin" "x"')).toContain("SuperAdmin");
    for (const s of ["vars.gamePassword hunter2", "qtv_password hunter2", "exec sv.password hunter2", 'game.serverPassword "hunter2"', 'SetServerPassword "hunter2"', 'SetServerPasswordForSpectator "hunter2"', "Name: LAN\nPassword: hunter2\nPasswordForSpectator: hunter2"]) {
      expect(redactPasswords(s), s).not.toContain("hunter2");
      expect(redactSecrets(s), s).toContain("hunter2");
    }
  });

  it("hides console output and raw logs from viewers, on copies", () => {
    const match = { type: "match", serverId: 1, match: { settings: { password: "join" } } } as unknown as WsEvent;
    expect(JSON.stringify(forUser(match, { permissions: [] }))).not.toContain("join");
    expect(JSON.stringify(match)).toContain("join");
    expect(forUser({ type: "log" } as WsEvent, { permissions: [] })).toBeNull();
    expect(forUser({ type: "console" } as WsEvent, { permissions: [] })).toBeNull();
    expect(redactPasswords({ at: new Date(0) })).toEqual({ at: new Date(0) });
  });
});

describe("passwords", () => {
  it("upgrades hashes made with weaker settings at sign-in", async () => {
    const { ctx } = await start();
    const salt = crypto.randomBytes(16);
    const old = `scrypt$16384$8$1$${salt.toString("base64")}$${crypto.scryptSync(PASSWORD, salt, 64, { N: 16384, r: 8, p: 1 }).toString("base64")}`;
    ctx.users.createFirstAdmin("admin", old);
    expect(needsRehash(old)).toBe(true);
    expect((await post("/api/auth/login", { username: "admin", password: PASSWORD })).statusCode).toBe(200);
    const { hash } = ctx.users.findForLogin("admin")!;
    expect(needsRehash(hash)).toBe(false);
    expect(await verifyPassword(PASSWORD, hash)).toBe(true);
  });

  it("never matches the hash used for unknown users or a damaged one", async () => {
    expect(await verifyPassword("", DUMMY_HASH)).toBe(false);
    for (const bad of ["", "plain", "scrypt$16384$8$5$AA==$"]) expect(await verifyPassword("", bad)).toBe(false);
    expect(await hashPassword("a")).not.toBe(await hashPassword("a"));
  });

  it("refuses passwords that are trivial to guess", () => {
    for (const p of ["aaaaaaaaaa", "password123", "1234567890", "Motdepasse2026", "remi-remi-1"]) expect(weakPassword(p, "remi-remi"), p).not.toBeNull();
    for (const p of [PASSWORD, "Tr0ub4dor&3xy", "0f9a77c1be"]) expect(weakPassword(p, "remi"), p).toBeNull();
  });
});

describe("first start", () => {
  it("asks for the setup code when strangers could reach the panel", async () => {
    await start({ setupCode: "abc123" });
    const state = await app!.inject({ url: "/api/auth/state", headers: { host: HOST } });
    expect(state.json()).toMatchObject({ setupRequired: true, setupCodeRequired: true });
    expect(state.body).not.toContain("abc123");
    expect((await setup()).statusCode).toBe(403);
    expect((await setup({ code: "abc124" })).statusCode).toBe(403);
    expect((await setup({ code: " abc123 " })).statusCode).toBe(200);
  });
});

describe("sessions and headers", () => {
  it("keeps SameSite=Strict on http and never caches API answers", async () => {
    await start();
    const res = await setup();
    expect(String(res.headers["set-cookie"])).toMatch(/HttpOnly.*SameSite=Strict/i);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["strict-transport-security"]).toBeUndefined();
  });

  it("ends a session 30 days after sign-in, even when used every day", async () => {
    const db = openMemoryDb();
    await start({ db });
    const cookie = String((await setup()).headers["set-cookie"]).split(";")[0]!;
    const me = async () => (await app!.inject({ url: "/api/auth/state", headers: { host: HOST, cookie } })).json().user;
    expect(await me()).not.toBeNull();
    const row = db.prepare("SELECT sid, data FROM sessions").get() as { sid: string; data: string };
    const data = JSON.parse(row.data) as { signedInAt: number };
    db.prepare("UPDATE sessions SET data = ? WHERE sid = ?").run(JSON.stringify({ ...data, signedInAt: Date.now() - 31 * 24 * 3600_000 }), row.sid);
    expect(await me()).toBeNull();
  });

  it("works behind an https proxy with PANEL_URL, and ignores forwarded headers from anyone else", async () => {
    await start({ panelUrl: new URL("https://rcon.example.org") });
    const proxied = { host: "rcon.example.org", origin: "https://rcon.example.org", "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.9" };
    const res = await setup({}, proxied);
    expect(res.statusCode).toBe(200);
    expect(String(res.headers["set-cookie"])).toMatch(/Secure.*SameSite=Strict|SameSite=Strict.*Secure/i);
    expect(res.headers["strict-transport-security"]).toBeDefined();
    expect((await post("/api/auth/logout", {}, { host: "rcon.example.org", origin: "https://evil.example" })).statusCode).toBe(403);
    // Not from the proxy: the forged address must not hide the caller from the rate limit.
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await post("/api/auth/login", { username: "x", password: "y" }, { host: "rcon.example.org", "x-forwarded-for": `198.51.100.${i}` }, "192.0.2.7")).statusCode);
    expect(codes.at(-1)).toBe(429);
  });

  it("counts an IPv6 /64 as one address for rate limits", () => {
    expect(rateLimitKey("2001:db8:0:1::5")).toBe(rateLimitKey("2001:db8:0:1:ffff:1:2:3"));
    expect(rateLimitKey("2001:db8:0:1::5")).not.toBe(rateLimitKey("2001:db8:0:2::5"));
    expect(rateLimitKey("10.0.0.1")).toBe("10.0.0.1");
  });
});

describe("data at rest", () => {
  it.skipIf(process.platform === "win32")("keeps the database readable by its owner only", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rcon-db-"));
    openDb(dir).close();
    expect(fs.statSync(path.join(dir, "rcon.sqlite")).mode & 0o077).toBe(0);
    fs.rmSync(dir, { recursive: true });
  });
});

describe("hostile game servers", () => {
  it("limits unfinished split replies", () => {
    const part = (id: number, index: number) => {
      const b = Buffer.alloc(1400);
      b.writeInt32LE(-2, 0);
      b.writeInt32LE(id, 4);
      b.writeUInt8((index << 4) | 2, 8);
      return b;
    };
    const a = new GoldSrcSplitAssembler();
    for (let id = 1; id <= 1000; id++) expect(a.push(part(id, 0))).toBeNull();
    expect((a as unknown as { pending: Map<number, unknown> }).pending.size).toBeLessThanOrEqual(8);
    expect(a.push(part(1000, 1))).not.toBeNull();
  });

  it("survives nonsense in a Minecraft status", () => {
    expect(() => slpToResult("null", 1)).toThrow(/Unexpected/);
    const r = slpToResult(JSON.stringify({ players: { online: "x", max: {}, sample: [null, { name: 5 }] }, version: { name: ["a"] } }), 1);
    expect(r.info).toMatchObject({ players: 0, maxPlayers: 0 });
    expect(r.players.map((p) => p.name)).toEqual(["5"]);
    let deep: unknown = "x";
    for (let i = 0; i < 500; i++) deep = { extra: [deep] };
    expect(() => slpToResult(JSON.stringify({ description: deep }), 1)).not.toThrow();
  });
});
