/** Who may see and do what: roles, live feed, sessions, console restrictions. */
import crypto from "node:crypto";
import net from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { MatchState, WsEvent } from "@rcon/shared";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { openMemoryDb } from "../src/lib/db.js";
import { encodePacket, PacketDecoder, SourceRconClient } from "../src/protocols/source-rcon.js";
import { restrictedCommand } from "../src/services/console-policy.js";
import { fakeSourceServer, fakeUdpServer } from "./fakes.js";

const HOST = "127.0.0.1:8742";
let app: FastifyInstance;
let ctx: Awaited<ReturnType<typeof buildApp>>["ctx"];
let tcp: Awaited<ReturnType<typeof fakeSourceServer>>;
let udp: Awaited<ReturnType<typeof fakeUdpServer>>;
const cookies: Record<string, string> = {};

const req = (who: string, method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown) =>
  app.inject({
    method,
    url,
    headers: { host: HOST, cookie: cookies[who] ?? "", ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    payload: body === undefined ? undefined : JSON.stringify(body),
  });
const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"]).split(";")[0]!;
const addServer = async (name: string, password = "pw") =>
  (await req("admin", "POST", "/api/servers", { name, game: "cs2", host: "127.0.0.1", port: tcp.port, rconPassword: password, adminPlugin: "none" })).json().id as number;
const feed = async (who: string) => {
  const events: WsEvent[] = [];
  let closed: number | null = null;
  const ws = await app.injectWS("/api/ws", { headers: { host: HOST, cookie: cookies[who]! } });
  ws.on("message", (d) => events.push(JSON.parse(String(d)) as WsEvent));
  ws.on("close", (code) => (closed = code));
  return { events, ws, closed: () => closed };
};
const settle = () => new Promise((r) => setTimeout(r, 100));
const settings = { presetId: "5v5", map: null, team1: "A", team2: "B", readyNeeded: 2, knife: false, password: "join-secret" };

beforeAll(async () => {
  tcp = await fakeSourceServer({ password: "pw", responses: {}, onCommand: () => "ok\n" });
  udp = await fakeUdpServer({ port: tcp.port, infoFormat: "source" });
  ({ app, ctx } = await buildApp({
    db: openMemoryDb(),
    box: new SecretBox(crypto.randomBytes(32)),
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    port: 8742,
    pollIntervalSec: 60,
    allowedHosts: ["127.0.0.1"],
    extraOrigins: [],
    startPoller: false,
    feedCheckMs: 50,
  }));
  await app.ready();
  cookies.admin = cookieOf(await req("admin", "POST", "/api/auth/setup", { username: "admin", password: "admin-password-1" }));
  for (const [name, role] of [["op", "operator"], ["view", "viewer"]] as const) {
    await req("admin", "POST", "/api/users", { username: `${name}-user`, password: "first-secret-7", role });
    cookies[name] = cookieOf(await req(name, "POST", "/api/auth/login", { username: `${name}-user`, password: "first-secret-7" }));
  }
});

afterAll(async () => {
  await app.close();
  await tcp.close();
  await udp.close();
});

describe("access control", () => {
  it("never reuses a server id, and detaches a deleted server", async () => {
    const id = await addServer("old");
    const schedule = (await req("admin", "POST", "/api/schedules", { name: "nightly", kind: "daily", time: "04:00", serverIds: [id], commands: "status" })).json().id;
    await req("op", "POST", `/api/servers/${id}/match`, settings);
    await req("admin", "DELETE", `/api/servers/${id}`);
    const next = await addServer("new");
    expect(next).toBeGreaterThan(id);
    const s = (await req("admin", "GET", "/api/schedules")).json().find((x: { id: number }) => x.id === schedule);
    expect(s).toMatchObject({ serverIds: [], enabled: false });
    expect(ctx.matches.get(id)).toBeNull();
    const history = (await req("admin", "GET", "/api/matches")).json() as MatchState[];
    expect(history.find((m) => m.serverId === id)?.phase).toBe("ended");
  });

  it("viewers get no command output, raw log lines or join passwords", async () => {
    const id = await addServer("feed");
    const viewer = await feed("view");
    const operator = await feed("op");
    await req("op", "POST", `/api/servers/${id}/command`, { command: "status" });
    ctx.live.ingest(id, '"p<2><[U:1:2]><>" connected, address "10.1.2.3:27005"');
    await req("op", "POST", `/api/servers/${id}/match`, settings);
    await settle();
    expect(operator.events.map((e) => e.type)).toEqual(expect.arrayContaining(["console", "log", "match"]));
    expect(viewer.events.map((e) => e.type)).toContain("match");
    expect(viewer.events.some((e) => e.type === "console" || e.type === "log")).toBe(false);
    expect(JSON.stringify(viewer.events)).not.toContain("join-secret");
    for (const url of [`/api/servers/${id}/match`, "/api/matches"]) {
      expect((await req("view", "GET", url)).body).not.toContain("join-secret");
      expect((await req("op", "GET", url)).body).toContain("join-secret");
    }
    // Redaction works on copies: the running match keeps its password.
    expect(ctx.matches.get(id)!.settings.password).toBe("join-secret");
    viewer.ws.terminate();
    operator.ws.terminate();
  });

  it("closes the live feed when the account is deleted or signs out", async () => {
    const user = (await req("admin", "POST", "/api/users", { username: "temp-user", password: "first-secret-7", role: "operator" })).json();
    cookies.temp = cookieOf(await req("temp", "POST", "/api/auth/login", { username: "temp-user", password: "first-secret-7" }));
    const gone = await feed("temp");
    await req("admin", "DELETE", `/api/users/${user.id}`);
    await settle();
    expect(gone.closed()).toBe(4401);

    cookies.other = cookieOf(await req("other", "POST", "/api/auth/login", { username: "view-user", password: "first-secret-7" }));
    const out = await feed("other");
    await req("other", "POST", "/api/auth/logout", {});
    await settle();
    expect(out.closed()).toBe(4401);
  });

  it("keeps the feed of a valid session open across the periodic check", async () => {
    const live = await feed("op");
    await settle();
    expect(live.closed()).toBeNull();
    live.ws.terminate();
  });

  it("keeps admin-only commands away from operators", async () => {
    const id = await addServer("guarded");
    for (const command of ["quit", "status; QUIT", '"quit"', "alias x quit", "sm_rcon quit", "meta unload 1", "rcon_password new"]) {
      expect((await req("op", "POST", `/api/servers/${id}/command`, { command })).statusCode, command).toBe(403);
    }
    expect((await req("op", "POST", "/api/broadcast", { serverIds: [id], command: "exit" })).statusCode).toBe(403);
    const lan = (await req("admin", "POST", "/api/lan", { name: "L", venue: "", startsAt: null, endsAt: null, notes: "", serverIds: [id] })).json().id;
    expect((await req("op", "POST", `/api/lan/${lan}/bulk`, { action: "command", command: "quit" })).statusCode).toBe(403);
    for (const command of ['say "never quit"', "mp_restartgame 1", "meta list", "exec server.cfg"]) expect(restrictedCommand(command, "cs2"), command).toBeNull();
    expect((await req("admin", "POST", `/api/servers/${id}/command`, { command: "quit" })).statusCode).toBe(200);
  });

  it("ignores spectators' ready and pause", async () => {
    const id = await addServer("specs");
    await req("op", "POST", `/api/servers/${id}/match`, settings);
    const say = (uid: number, team: string, text: string) => ctx.live.ingest(id, `"p${uid}<${uid}><[U:1:${uid}]><${team}>" say "${text}"`);
    say(2, "Spectator", "!ready");
    say(3, "", "!ready");
    await settle();
    expect(ctx.matches.get(id)!.ready).toEqual([]);
    await req("op", "POST", `/api/servers/${id}/match/go-live`, {});
    say(2, "Spectator", "!pause");
    await new Promise((r) => setTimeout(r, 1700));
    expect(ctx.matches.get(id)!.phase).toBe("live");
  }, 10_000);

  it("does not report a match as started when RCON refuses", async () => {
    const id = await addServer("wrongpw", "nope");
    const res = await req("op", "POST", `/api/servers/${id}/match`, settings);
    expect(res.statusCode).toBe(502);
    expect(res.json().error).toContain("authentication failed");
    expect(ctx.matches.get(id)).toBeNull();
  });

  it("treats a server that stops answering as a failure", async () => {
    // Accepts the password, then never says anything again.
    const frozen = net.createServer((sock) => {
      const dec = new PacketDecoder();
      sock.on("data", (d) => {
        for (const p of dec.push(d)) if (p.type === 3) sock.write(encodePacket(p.id, 2, ""));
      });
      sock.on("error", () => undefined);
    });
    await new Promise<void>((r) => frozen.listen(0, "127.0.0.1", r));
    const client = new SourceRconClient({ host: "127.0.0.1", port: (frozen.address() as net.AddressInfo).port, password: "x", timeoutMs: 400, quietMs: 100 });
    await expect(client.exec("status")).rejects.toThrow(/No response/);
    client.close();
    frozen.close();
  });

  it("lets users change their own password, keeping only the current session", async () => {
    await req("admin", "POST", "/api/users", { username: "pw-user", password: "first-secret-7", role: "viewer" });
    const login = async (who: string) => (cookies[who] = cookieOf(await req(who, "POST", "/api/auth/login", { username: "pw-user", password: "first-secret-7" })));
    await login("here");
    await login("there");
    const here = await feed("here");
    expect((await req("here", "POST", "/api/auth/password", { currentPassword: "nope", newPassword: "second-secret-8" })).statusCode).toBe(400);
    const res = await req("here", "POST", "/api/auth/password", { currentPassword: "first-secret-7", newPassword: "second-secret-8" });
    expect(res.statusCode).toBe(200);
    await settle();
    expect(here.closed()).toBe(1012);
    expect((await req("there", "GET", "/api/servers")).statusCode).toBe(401);
    cookies.here = cookieOf(res);
    expect((await req("here", "GET", "/api/servers")).statusCode).toBe(200);
  });
});
