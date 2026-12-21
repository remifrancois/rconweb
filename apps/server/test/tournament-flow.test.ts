import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import type { LaunchPlan, TournamentRecord } from "@rcon/shared";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { openMemoryDb } from "../src/lib/db.js";
import { fakeSourceServer, fakeUdpServer } from "./fakes.js";

const HOST = "127.0.0.1:8742";
const ORIGIN = `http://${HOST}`;
let app: FastifyInstance;
let ctx: Awaited<ReturnType<typeof buildApp>>["ctx"];
let cookie = "";
let tcp: Awaited<ReturnType<typeof fakeSourceServer>>;
let udp: Awaited<ReturnType<typeof fakeUdpServer>>;
let serverId = 0;

const req = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown, headers: Record<string, string> = {}) =>
  app.inject({
    method,
    url,
    headers: { host: HOST, origin: ORIGIN, cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    payload: body === undefined ? undefined : JSON.stringify(body),
  });

beforeAll(async () => {
  tcp = await fakeSourceServer({ password: "pw", responses: {}, onCommand: () => "" });
  // The fake A2S answers "de_mirage" as the current map, so launching on de_mirage skips the map change wait.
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
    metricsToken: "s3cret-metrics-token",
  }));
  await app.ready();
  const setup = await req("POST", "/api/auth/setup", { username: "admin", password: "admin-password-1" });
  cookie = String(setup.headers["set-cookie"]).split(";")[0]!;
  serverId = (await req("POST", "/api/servers", { name: "LAN-1", game: "cs2", host: "127.0.0.1", port: tcp.port, rconPassword: "pw", adminPlugin: "none" })).json().id;
  await ctx.hub.refresh(ctx.servers.get(serverId)!);
});

afterAll(async () => {
  await app.close();
  await tcp.close();
  await udp.close();
});

const teams = ["Vitality", "NaVi", "FaZe", "G2"].map((name, i) => ({ id: `t${i + 1}`, name, seed: i + 1, players: [] }));
const POOL = ["de_mirage", "de_dust2", "de_inferno", "de_nuke", "de_ancient", "de_anubis", "de_train"];

describe("tournament workflow", () => {
  let id = 0;

  it("creates and starts a single elimination bracket", async () => {
    const res = await req("POST", "/api/tournaments", {
      name: "LAN Cup",
      game: "cs2",
      format: "single-elim",
      teams,
      options: { bestOf: 1, mapPool: POOL },
      settings: { presetId: "5v5", knife: false, serverIds: [serverId], password: "lan", record: true, autoAdvance: true, playersPerTeam: 5 },
      lanEventId: null,
    });
    expect(res.statusCode).toBe(201);
    id = res.json().id;
    const started = (await req("POST", `/api/tournaments/${id}/start`, {})).json() as TournamentRecord;
    expect(started.status).toBe("running");
    expect(started.data!.matches.find((m) => m.id === "W1-1")).toMatchObject({ status: "ready" });
  });

  it("refuses to plan before the veto, then runs a BO1 veto down to the decider", async () => {
    expect((await req("GET", `/api/tournaments/${id}/matches/W1-1/plan`)).statusCode).toBe(400);
    await req("POST", `/api/tournaments/${id}/matches/W1-1/veto/start`, {});
    const bans = POOL.filter((m) => m !== "de_mirage");
    let team: 0 | 1 = 0;
    let last: TournamentRecord | null = null;
    for (const map of bans) {
      const r = await req("POST", `/api/tournaments/${id}/matches/W1-1/veto`, { team, map });
      expect(r.statusCode).toBe(200);
      last = r.json();
      team = team === 0 ? 1 : 0;
    }
    const veto = last!.data!.matches.find((m) => m.id === "W1-1")!.veto!;
    expect(veto.done.at(-1)).toEqual({ action: "decider", team: null, map: "de_mirage" });
    expect((await req("POST", `/api/tournaments/${id}/matches/W1-1/veto`, { team: 1, map: "de_dust2" })).statusCode).toBe(400);
  });

  it("previews the exact RCON workflow to start the game", async () => {
    const plan = (await req("GET", `/api/tournaments/${id}/matches/W1-1/plan`)).json() as LaunchPlan;
    expect(plan).toMatchObject({ serverId, map: "de_mirage", mapIndex: 0 });
    const all = plan.steps.flatMap((s) => s.commands);
    expect(all).toEqual(expect.arrayContaining(["changelevel de_mirage", 'mp_teamname_1 "Vitality"', 'mp_teamname_2 "G2"', "tv_enable 1", 'sv_password "lan"', "mp_warmup_start"]));
    expect(all.some((c) => c.startsWith("tv_record t"))).toBe(true);
    expect(plan.warnings.join(" ")).toMatch(/log receiver is off/);
  });

  it("starts the game, follows it to game over and advances the bracket", async () => {
    const res = await req("POST", `/api/tournaments/${id}/matches/W1-1/launch`, {});
    expect(res.statusCode).toBe(200);
    expect(res.json().match).toMatchObject({ phase: "warmup", settings: { team1: "Vitality", team2: "G2", tournament: { matchId: "W1-1", mapIndex: 0 } } });
    expect(tcp.commands).toEqual(expect.arrayContaining(["tv_enable 1", 'mp_teamname_1 "Vitality"', 'hostname "LAN Cup | Semifinal 1 | Map 1"']));

    // Second launch on the same busy server is refused.
    await req("POST", `/api/tournaments/${id}/matches/W1-2/veto/start`, {});
    expect((await req("GET", `/api/tournaments/${id}/matches/W1-2/plan?map=de_dust2`)).statusCode).toBe(400);

    await req("POST", `/api/servers/${serverId}/match/force-start`, {});
    ctx.live.ingest(serverId, "Game Over: competitive mg_active de_mirage score 13:9 after 30 min");
    await new Promise((r) => setTimeout(r, 100));
    const t = (await req("GET", `/api/tournaments/${id}`)).json() as TournamentRecord;
    const sf = t.data!.matches.find((m) => m.id === "W1-1")!;
    expect(sf).toMatchObject({ status: "done", winnerId: "t1", maps: [{ map: "de_mirage", score1: 13, score2: 9, winnerId: "t1" }] });
    const final = t.data!.matches.find((m) => m.bracket === "winners" && m.round === 2)!;
    expect(final.slots.map((s) => s.teamId)).toContain("t1");
    expect(tcp.commands).toContain("tv_stoprecord");
  });

  it("records results by hand and crowns a champion", async () => {
    const r1 = await req("POST", `/api/tournaments/${id}/matches/W1-2/map-result`, { map: "de_dust2", score1: 13, score2: 4 });
    expect(r1.statusCode).toBe(200);
    const t = r1.json() as TournamentRecord;
    const final = t.data!.matches.find((m) => m.bracket === "winners" && m.round === 2)!;
    expect(final.status).toBe("ready");
    const done = (await req("POST", `/api/tournaments/${id}/matches/${final.id}/map-result`, { map: "de_nuke", score1: 16, score2: 14 })).json() as TournamentRecord;
    expect(done.status).toBe("finished");
  });
});

describe("LAN, webhooks and metrics", () => {
  it("runs a LAN event with check-in, bulk say and a wall view", async () => {
    const e = (await req("POST", "/api/lan", { name: "Gamers Assembly", venue: "Poitiers", serverIds: [serverId] })).json();
    expect((await req("POST", `/api/lan/${e.id}/players`, { players: [{ name: "ZywOo", team: "Vitality", seat: "A1" }, { name: "apEX", team: "Vitality" }] })).json()).toEqual({ added: 2 });
    const players = (await req("GET", `/api/lan/${e.id}/players`)).json();
    await req("POST", `/api/lan/players/${players[0].id}/checkin`, { checkedIn: true });
    const bulk = (await req("POST", `/api/lan/${e.id}/bulk`, { action: "say", command: 'Doors open; "welcome"' })).json();
    expect(bulk.results).toEqual([expect.objectContaining({ serverId, ok: true })]);
    expect(tcp.commands).toContain(`say "Doors open, 'welcome'"`);
    const wall = (await req("GET", `/api/lan/${e.id}/wall`)).json();
    expect(wall).toMatchObject({ checkedIn: 1, players: 2, servers: [{ id: serverId, name: "LAN-1" }] });
  });

  it("only accepts Discord URLs for Discord webhooks and never returns the token", async () => {
    expect((await req("POST", "/api/webhooks", { name: "x", kind: "discord", url: "https://evil.example/api/webhooks/1/abc", events: ["ban"] })).statusCode).toBe(400);
    expect((await req("POST", "/api/webhooks", { name: "x", kind: "json", url: "http://plain.example/hook", events: ["ban"] })).statusCode).toBe(400);
    const ok = await req("POST", "/api/webhooks", { name: "Discord", kind: "discord", url: "https://discord.com/api/webhooks/123/SECRET-TOKEN", events: ["ban", "match-end"] });
    expect(ok.statusCode).toBe(201);
    expect(ok.body).not.toContain("SECRET-TOKEN");
    expect((await req("GET", "/api/webhooks")).body).not.toContain("SECRET-TOKEN");
  });

  it("protects /metrics with the bearer token", async () => {
    expect((await req("GET", "/metrics")).statusCode).toBe(401);
    expect((await req("GET", "/metrics", undefined, { authorization: "Bearer nope" })).statusCode).toBe(401);
    const res = await req("GET", "/metrics", undefined, { authorization: "Bearer s3cret-metrics-token" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatch(/rcon_server_up\{server="LAN-1",id="\d+",game="cs2"\} 1/);
    expect(res.body).toMatch(/rcon_commands_total \d+/);
  });
});
