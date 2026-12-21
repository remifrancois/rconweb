import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { openMemoryDb } from "../src/lib/db.js";
import { fakeSourceServer } from "./fakes.js";

const PORT = 8742;
const HOST = `127.0.0.1:${PORT}`;
const ORIGIN = `http://${HOST}`;

let app: FastifyInstance;
let ctx: Awaited<ReturnType<typeof buildApp>>["ctx"];
let fake: Awaited<ReturnType<typeof fakeSourceServer>>;
let adminCookie = "";

const json = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown, cookie = adminCookie, extra: Record<string, string> = {}) =>
  app.inject({
    method,
    url,
    headers: { host: HOST, origin: ORIGIN, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...extra },
    payload: body === undefined ? undefined : JSON.stringify(body),
  });

const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"]).split(";")[0]!;

beforeAll(async () => {
  fake = await fakeSourceServer({ password: "rconpw", responses: { status: "hostname: Fake\n", "mp_restartgame 1": "" } });
  ({ app, ctx } = await buildApp({
    db: openMemoryDb(),
    box: new SecretBox(crypto.randomBytes(32)),
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    port: PORT,
    pollIntervalSec: 60,
    allowedHosts: ["127.0.0.1", "localhost"],
    extraOrigins: [],
    startPoller: false,
  }));
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await fake.close();
});

describe("API", () => {
  it("rejects unknown Host headers (DNS rebinding)", async () => {
    const res = await app.inject({ method: "GET", url: "/api/auth/state", headers: { host: "evil.example:8742" } });
    expect(res.statusCode).toBe(421);
  });

  it("has no password-less demo sign-in outside demo mode", async () => {
    expect((await json("POST", "/api/auth/demo", {}, "")).statusCode).toBe(404);
    expect((await json("GET", "/api/auth/state", undefined, "")).json().demo).toBeUndefined();
  });

  it("requires login", async () => {
    expect((await json("GET", "/api/servers", undefined, "")).statusCode).toBe(401);
  });

  it("creates the first admin once", async () => {
    const state = await json("GET", "/api/auth/state", undefined, "");
    expect(state.json()).toEqual({ setupRequired: true, user: null });
    const res = await json("POST", "/api/auth/setup", { username: "remi", password: "correct horse battery" }, "");
    expect(res.statusCode).toBe(200);
    adminCookie = cookieOf(res);
    const again = await json("POST", "/api/auth/setup", { username: "evil", password: "0123456789ab" }, "");
    expect(again.statusCode).toBe(409);
  });

  it("blocks cross-origin writes", async () => {
    const res = await json("POST", "/api/servers", { name: "x" }, adminCookie, { origin: "https://evil.example" });
    expect(res.statusCode).toBe(403);
  });

  it("logs in and rejects bad passwords", async () => {
    expect((await json("POST", "/api/auth/login", { username: "remi", password: "nope nope nope" }, "")).statusCode).toBe(401);
    const ok = await json("POST", "/api/auth/login", { username: "remi", password: "correct horse battery" }, "");
    expect(ok.statusCode).toBe(200);
    adminCookie = cookieOf(ok);
  });

  let serverId = 0;

  it("stores servers without ever returning the RCON password", async () => {
    const res = await json("POST", "/api/servers", {
      name: "Fake CS2",
      game: "cs2",
      host: "127.0.0.1",
      port: fake.port,
      rconPassword: "rconpw",
      adminPlugin: "none",
      group: "LAN",
    });
    expect(res.statusCode).toBe(201);
    serverId = res.json().id;
    expect(res.body).not.toContain("rconpw");
    const list = await json("GET", "/api/servers");
    expect(list.body).not.toContain("rconpw");
    expect(list.json()[0]).toMatchObject({ name: "Fake CS2", hasPassword: true });
  });

  it("validates server input", async () => {
    const res = await json("POST", "/api/servers", { name: "", game: "quake", host: "a b", port: 0, adminPlugin: "none" });
    expect(res.statusCode).toBe(400);
  });

  it("runs console commands and quick actions over RCON", async () => {
    const res = await json("POST", `/api/servers/${serverId}/command`, { command: "status" });
    expect(res.json()).toMatchObject({ ok: true, output: "hostname: Fake\n" });
    const action = await json("POST", `/api/servers/${serverId}/action`, { actionId: "restart", params: {} });
    expect(action.json().ok).toBe(true);
    expect(fake.commands).toEqual(["status", "mp_restartgame 1"]);
  });

  it("rejects multi-line commands", async () => {
    const res = await json("POST", `/api/servers/${serverId}/command`, { command: "status\nquit" });
    expect(res.statusCode).toBe(400);
  });

  it("enforces roles", async () => {
    const created = await json("POST", "/api/users", { username: "spectator", password: "viewer-password", role: "viewer" });
    expect(created.statusCode).toBe(201);
    const login = await json("POST", "/api/auth/login", { username: "spectator", password: "viewer-password" }, "");
    const viewerCookie = cookieOf(login);
    expect((await json("GET", "/api/servers", undefined, viewerCookie)).statusCode).toBe(200);
    expect((await json("POST", `/api/servers/${serverId}/command`, { command: "quit" }, viewerCookie)).statusCode).toBe(403);
    expect((await json("GET", "/api/audit", undefined, viewerCookie)).statusCode).toBe(403);
  });

  it("only lets admins run dangerous actions and keeps an audit trail", async () => {
    await json("POST", "/api/users", { username: "operator1", password: "operator-password", role: "operator" });
    const opCookie = cookieOf(await json("POST", "/api/auth/login", { username: "operator1", password: "operator-password" }, ""));
    const shutdown = await json("POST", `/api/servers/${serverId}/action`, { actionId: "shutdown", params: {} }, opCookie);
    expect(shutdown.statusCode).toBe(403);
    expect(fake.commands).not.toContain("quit");
    const audit = await json("GET", "/api/audit");
    const actions = audit.json().map((a: { action: string }) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["setup", "login", "login-failed", "server-create", "command", "action:restart", "user-create"]));
  });

  it("saves presets and applies them in batches", async () => {
    const created = await json("POST", "/api/presets", { name: "My scrim", game: "cs2", body: "// comment\nmp_maxrounds 24\nmp_freezetime 15" });
    expect(created.statusCode).toBe(201);
    const list = await json("GET", "/api/presets");
    expect(list.json().builtin.map((p: { id: string }) => p.id)).toContain("5v5");
    const applied = await json("POST", `/api/servers/${serverId}/preset`, { presetId: `db:${created.json().id}` });
    expect(applied.json().ok).toBe(true);
    expect(fake.commands).toContain("mp_maxrounds 24; mp_freezetime 15");
    const wrongGame = await json("POST", `/api/servers/${serverId}/preset`, { presetId: "nope" });
    expect(wrongGame.statusCode).toBe(404);
  });

  it("validates schedules and sends saved messages", async () => {
    const bad = await json("POST", "/api/schedules", { name: "x", kind: "daily", serverIds: [serverId], commands: "status" });
    expect(bad.statusCode).toBe(400);
    const ok = await json("POST", "/api/schedules", { name: "Nightly restart", kind: "daily", time: "04:00", serverIds: [serverId], commands: "mp_restartgame 1" });
    expect(ok.statusCode).toBe(201);
    const msg = await json("POST", "/api/messages", { text: 'Join our "Discord"', intervalMin: 10, serverIds: [serverId] });
    expect(msg.statusCode).toBe(201);
    const sent = await json("POST", `/api/messages/${msg.json().id}/send`, {});
    expect(sent.json().results).toEqual([{ serverId, ok: true }]);
    expect(fake.commands).toContain("say \"Join our 'Discord'\"");
  });

  it("starts a match over the API and records chat from logs", async () => {
    expect((await json("POST", `/api/servers/${serverId}/logs`, { enabled: true })).statusCode).toBe(400); // receiver disabled in tests
    const res = await json("POST", `/api/servers/${serverId}/match`, { presetId: "2v2", team1: "Blue", team2: "Red", readyNeeded: 4 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ phase: "warmup", settings: { team1: "Blue" } });
    expect((await json("POST", `/api/servers/${serverId}/match`, { presetId: "2v2", readyNeeded: 4 })).statusCode).toBe(409);
    ctx.live.ingest(serverId, '"apEX<5><[U:1:5]><CT>" say "!ready"');
    await new Promise((r) => setTimeout(r, 20));
    expect((await json("GET", `/api/servers/${serverId}/match`)).json().ready).toEqual(["[U:1:5]"]);
    const chat = await json("GET", `/api/chat?serverId=${serverId}&q=ready`);
    expect(chat.json()[0]).toMatchObject({ name: "apEX", message: "!ready", steamId: "[U:1:5]" });
    expect((await json("POST", `/api/servers/${serverId}/match/end`, {})).json().phase).toBe("ended");
  });

  it("logs out", async () => {
    await json("POST", "/api/auth/logout", {});
    expect((await json("GET", "/api/servers")).statusCode).toBe(401);
  });
});
