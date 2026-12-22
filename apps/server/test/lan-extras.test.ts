import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type { LanMatchCall, LanPlayer, LanRegistration, LanResults, LanScheduleItem, LanSettings, TournamentRecord } from "@rcon/shared";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { openMemoryDb } from "../src/lib/db.js";
import { crc32 } from "../src/lib/zip.js";
import { fakeSourceServer, fakeUdpServer } from "./fakes.js";

const HOST = "127.0.0.1:8743";
const ORIGIN = `http://${HOST}`;
const hookCalls: { url: string; body: { event: string; text: string } }[] = [];
let app: FastifyInstance;
let ctx: Awaited<ReturnType<typeof buildApp>>["ctx"];
let tcp: Awaited<ReturnType<typeof fakeSourceServer>>;
let udp: Awaited<ReturnType<typeof fakeUdpServer>>;
let dataDir = "";
let serverId = 0;
const cookies: Record<"admin" | "operator" | "viewer", string> = { admin: "", operator: "", viewer: "" };
type Who = keyof typeof cookies;

const call = (who: Who, method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown) =>
  app.inject({
    method,
    url,
    headers: { host: HOST, origin: ORIGIN, cookie: cookies[who], ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    payload: body === undefined ? undefined : JSON.stringify(body),
  });

const SECRET_SERVER = "Secret-Server-Name";
const T0 = new Date("2030-05-01T10:00:00.000Z");
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);

async function newEvent(name: string, extra: Record<string, unknown> = {}): Promise<number> {
  const r = await call("admin", "POST", "/api/lan", { name, venue: "Hall 3", startsAt: "2030-05-01T09:00:00.000Z", endsAt: "2030-05-02T18:00:00.000Z", serverIds: [serverId], ...extra });
  expect(r.statusCode).toBe(201);
  return r.json().id;
}

beforeAll(async () => {
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    hookCalls.push({ url, body: JSON.parse(init.body) });
    return new Response("ok");
  });
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rcon-lan-test-"));
  tcp = await fakeSourceServer({ password: "pw-top-secret", responses: {}, onCommand: () => "" });
  udp = await fakeUdpServer({ port: tcp.port, infoFormat: "source" });
  ({ app, ctx } = await buildApp({
    db: openMemoryDb(),
    box: new SecretBox(crypto.randomBytes(32)),
    sessionSecret: crypto.randomBytes(32).toString("hex"),
    port: 8743,
    pollIntervalSec: 60,
    allowedHosts: ["127.0.0.1"],
    extraOrigins: [],
    startPoller: false,
    dataDir,
  }));
  await app.ready();
  const setup = await app.inject({ method: "POST", url: "/api/auth/setup", headers: { host: HOST, origin: ORIGIN, "content-type": "application/json" }, payload: JSON.stringify({ username: "adminuser-xyz", password: "admin-password-1" }) });
  cookies.admin = String(setup.headers["set-cookie"]).split(";")[0]!;
  for (const [who, role] of [["operator", "operator"], ["viewer", "viewer"]] as const) {
    await call("admin", "POST", "/api/users", { username: `${who}user-xyz`, password: `${who}-password-1`, role });
    const login = await app.inject({ method: "POST", url: "/api/auth/login", headers: { host: HOST, origin: ORIGIN, "content-type": "application/json" }, payload: JSON.stringify({ username: `${who}user-xyz`, password: `${who}-password-1` }) });
    cookies[who] = String(login.headers["set-cookie"]).split(";")[0]!;
  }
  serverId = (await call("admin", "POST", "/api/servers", { name: SECRET_SERVER, game: "cs2", host: "127.0.0.1", port: tcp.port, rconPassword: "pw-top-secret", adminPlugin: "none" })).json().id;
  await ctx.hub.refresh(ctx.servers.get(serverId)!);
  const hook = await call("admin", "POST", "/api/webhooks", { name: "Hook", kind: "json", url: "https://hooks.example.test/abc", events: ["lan.schedule", "lan.matchcall"], enabled: true });
  expect(hook.statusCode).toBe(201);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app.close();
  await tcp.close();
  await udp.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe("schedule and reminders", () => {
  let eventId = 0;
  let itemId = 0;
  it("does CRUD with role checks", async () => {
    eventId = await newEvent("Schedule LAN");
    const body = { at: minutes(30).toISOString(), title: "Round 1", kind: "round", description: "Group A", announceMin: 10 };
    expect((await call("viewer", "POST", `/api/lan/${eventId}/schedule`, body)).statusCode).toBe(403);
    const created = await call("operator", "POST", `/api/lan/${eventId}/schedule`, body);
    expect(created.statusCode).toBe(201);
    itemId = created.json().id;
    expect((await call("operator", "POST", `/api/lan/${eventId}/schedule`, { ...body, title: "Doors", kind: "doors", at: minutes(0).toISOString(), announceMin: null })).statusCode).toBe(201);
    const list = (await call("viewer", "GET", `/api/lan/${eventId}/schedule`)).json() as LanScheduleItem[];
    expect(list.map((i) => i.title)).toEqual(["Doors", "Round 1"]);
    expect((await call("operator", "POST", `/api/lan/${eventId}/schedule`, { ...body, kind: "nope" })).statusCode).toBe(400);
    expect((await call("operator", "POST", `/api/lan/${eventId}/schedule`, { ...body, announceMin: -1 })).statusCode).toBe(400);
    const upd = await call("operator", "PUT", `/api/lan/schedule/${itemId}`, { ...body, title: "Round 1 (A)" });
    expect(upd.json().title).toBe("Round 1 (A)");
    expect((await call("viewer", "DELETE", `/api/lan/schedule/${itemId}`)).statusCode).toBe(403);
  });

  it("fires each reminder once: say in game, webhook, and survives a restart", async () => {
    const notify = vi.spyOn(ctx.notifier, "send");
    const say = () => tcp.commands.filter((c) => c.startsWith('say "[Schedule LAN]'));
    expect(await ctx.lanx.reminders.tick(minutes(30 - 11))).toBe(0); // too early
    expect(await ctx.lanx.reminders.tick(minutes(30 - 9.6))).toBe(1);
    expect(say()).toEqual(['say "[Schedule LAN] Round 1 (A) in 10 min"']);
    expect(notify).toHaveBeenCalledWith("lan.schedule", "[Schedule LAN] Round 1 (A) in 10 min");
    await vi.waitFor(() => expect(hookCalls.some((h) => h.body.event === "lan.schedule")).toBe(true));
    // Again, and from a "restarted" service sharing only the database.
    expect(await ctx.lanx.reminders.tick(minutes(30 - 9))).toBe(0);
    const fresh = new (ctx.lanx.reminders.constructor as new (d: unknown) => typeof ctx.lanx.reminders)({
      extras: ctx.lanx.extras, lan: ctx.lan, getServer: (id: number) => ctx.servers.get(id), exec: (s: never, c: string[]) => ctx.hub.execMany(s, c), notify: () => undefined, audit: () => undefined,
    });
    expect(await fresh.tick(minutes(30 - 8))).toBe(0);
    expect(say()).toHaveLength(1);
    expect(ctx.lanx.extras.scheduleItem(itemId)!.announcedAt).not.toBeNull();
    notify.mockRestore();
  });

  it("re-arms when the time changes, and drops reminders missed by a long time", async () => {
    const body = { at: minutes(90).toISOString(), title: "Round 1 (A)", kind: "round", description: "", announceMin: 5 };
    await call("operator", "PUT", `/api/lan/schedule/${itemId}`, body);
    expect(ctx.lanx.extras.scheduleItem(itemId)!.announcedAt).toBeNull();
    const before = tcp.commands.length;
    expect(await ctx.lanx.reminders.tick(minutes(90 + 30))).toBe(0); // started 30 min ago: skipped, not announced late
    expect(tcp.commands).toHaveLength(before);
    expect(ctx.lanx.extras.scheduleItem(itemId)!.announcedAt).not.toBeNull();
  });

  it("runs from the scheduler tick with the real clock", async () => {
    const soon = new Date(Date.now() + 3 * 60_000).toISOString();
    const r = await call("operator", "POST", `/api/lan/${eventId}/schedule`, { at: soon, title: "Final", kind: "final", description: "", announceMin: 5 });
    await ctx.scheduler.tick();
    expect(tcp.commands.some((c) => c.startsWith('say "[Schedule LAN] Final in '))).toBe(true);
    expect(ctx.lanx.extras.scheduleItem(r.json().id)!.announcedAt).not.toBeNull();
  });
});

describe("registrations", () => {
  let eventId = 0;
  const player = (name: string, steamId: string) => ({ name, steamId });
  it("checks rosters, blocks bad accepts and creates LAN players on accept", async () => {
    eventId = await newEvent("Reg LAN");
    expect((await call("operator", "PUT", `/api/lan/${eventId}/settings`, { rules: "", seatRows: 4, seatCols: 6, teamMin: 2, teamMax: 3, autoPublishMin: 0 })).statusCode).toBe(403);
    const s = await call("admin", "PUT", `/api/lan/${eventId}/settings`, { rules: "", seatRows: 4, seatCols: 6, teamMin: 2, teamMax: 3, autoPublishMin: 0 });
    expect((s.json() as LanSettings).teamMax).toBe(3);

    const alpha = await call("operator", "POST", `/api/lan/${eventId}/registrations`, { team: "Alpha", tag: "ALP", contact: "alpha@example.test", players: [player("a1", "STEAM_0:1:100"), player("a2", "STEAM_0:0:7")] });
    expect(alpha.statusCode).toBe(201);
    expect((alpha.json() as LanRegistration).issues).toEqual([]);
    const bravo = (await call("operator", "POST", `/api/lan/${eventId}/registrations`, { team: "Bravo", players: [player("b1", "[U:1:201]"), player("b2", "bad")] })).json() as LanRegistration;
    expect(bravo.issues.map((i) => i.code).sort()).toEqual(["duplicate_across", "invalid_steamid"]);
    const refused = await call("operator", "POST", `/api/lan/registrations/${bravo.id}/status`, { status: "accepted" });
    expect(refused.statusCode).toBe(409);
    expect((await call("viewer", "POST", `/api/lan/registrations/${bravo.id}/status`, { status: "rejected" })).statusCode).toBe(403);
    expect((await call("operator", "POST", `/api/lan/registrations/${bravo.id}/status`, { status: "rejected" })).json().status).toBe("rejected");

    const accepted = await call("operator", "POST", `/api/lan/registrations/${(alpha.json() as LanRegistration).id}/status`, { status: "accepted" });
    expect(accepted.json().status).toBe("accepted");
    const players = (await call("viewer", "GET", `/api/lan/${eventId}/players`)).json() as LanPlayer[];
    expect(players.map((p) => [p.name, p.team, p.steamId])).toEqual([["a1", "Alpha", "STEAM_0:1:100"], ["a2", "Alpha", "STEAM_0:0:7"]]);

    // Alpha's players are in the event now, so Bravo's shared player is flagged again and needs force.
    expect((await call("operator", "POST", `/api/lan/registrations/${bravo.id}/status`, { status: "accepted" })).statusCode).toBe(409);
    expect((await call("operator", "POST", `/api/lan/registrations/${bravo.id}/status`, { status: "accepted", force: true })).json().status).toBe("accepted");
    expect((await call("operator", "POST", `/api/lan/registrations/${(alpha.json() as LanRegistration).id}/status`, { status: "waitlist" })).json().status).toBe("waitlist");
    expect(((await call("viewer", "GET", `/api/lan/${eventId}/players`)).json() as LanPlayer[]).map((p) => p.team)).not.toContain("Alpha");
  });

  it("imports CSV, enforces the tournament team size, and refuses edits to accepted teams", async () => {
    const csv = "team,player,steamid,tag,contact\nCharlie,c1,STEAM_0:0:21,CHA,c@x.co\nCharlie,c2,STEAM_0:0:22\nCharlie,c3,76561197960265750\nCharlie,c4,STEAM_0:0:24\nDelta,d1,STEAM_0:0:31\nDelta,d2,STEAM_0:0:32";
    expect((await call("operator", "POST", `/api/lan/${eventId}/registrations/import`, { csv })).json()).toEqual({ added: 2 });
    const list = (await call("viewer", "GET", `/api/lan/${eventId}/registrations`)).json() as LanRegistration[];
    const charlie = list.find((r) => r.team === "Charlie")!;
    expect(charlie.issues.map((i) => i.code)).toContain("too_many"); // 4 > teamMax 3
    const t = (await call("admin", "POST", "/api/tournaments", {
      name: "Cup", game: "cs2", format: "single-elim", teams: [], options: { bestOf: 1, mapPool: ["de_mirage"] },
      settings: { presetId: "5v5", knife: false, serverIds: [serverId], password: "", record: true, autoAdvance: false, playersPerTeam: 3 }, lanEventId: eventId,
    })).json() as TournamentRecord;
    const delta = list.find((r) => r.team === "Delta")!;
    const linked = await call("operator", "PUT", `/api/lan/registrations/${delta.id}`, { team: "Delta", players: delta.players, tournamentId: t.id });
    expect(linked.json().issues.map((i: { code: string }) => i.code)).toEqual(["too_few"]); // tournament wants 3 per team
    const full = await call("operator", "PUT", `/api/lan/registrations/${delta.id}`, { team: "Delta", players: [...delta.players, player("d3", "STEAM_0:0:33")], tournamentId: t.id });
    expect(full.json().issues).toEqual([]);
    await call("operator", "POST", `/api/lan/registrations/${delta.id}/status`, { status: "accepted" });
    expect((await call("operator", "PUT", `/api/lan/registrations/${delta.id}`, { team: "Delta", players: [], tournamentId: null })).statusCode).toBe(409);
    expect((await call("operator", "DELETE", `/api/lan/registrations/${delta.id}`)).statusCode).toBe(200);
    expect(((await call("viewer", "GET", `/api/lan/${eventId}/players`)).json() as LanPlayer[]).filter((p) => p.team === "Delta")).toHaveLength(0);
  });
});

describe("seating and match calls", () => {
  let eventId = 0;
  let players: LanPlayer[] = [];
  let tournament: TournamentRecord;
  beforeAll(async () => {
    eventId = await newEvent("Call LAN");
    await call("admin", "PUT", `/api/lan/${eventId}/settings`, { rules: "", seatRows: 3, seatCols: 5, teamMin: 1, teamMax: 5, autoPublishMin: 0 });
    await call("operator", "POST", `/api/lan/${eventId}/players`, {
      players: [
        { name: "zy", team: "Vitality" }, { name: "ap", team: "Vitality" }, { name: "ma", team: "NaVi" }, { name: "si", team: "NaVi" }, { name: "solo", team: "" },
      ],
    });
    players = (await call("viewer", "GET", `/api/lan/${eventId}/players`)).json();
  });
  const id = (name: string) => players.find((p) => p.name === name)!.id;

  it("validates seat assignments (grid, duplicates, swaps) and roles", async () => {
    const put = (who: Who, assignments: { playerId: number; seat: string }[]) => call(who, "PUT", `/api/lan/${eventId}/seating`, { assignments });
    expect((await put("viewer", [{ playerId: id("zy"), seat: "A1" }])).statusCode).toBe(403);
    expect((await put("operator", [{ playerId: id("zy"), seat: "a1" }, { playerId: id("ap"), seat: "A2" }, { playerId: id("ma"), seat: "B1" }, { playerId: id("si"), seat: "B2" }])).statusCode).toBe(200);
    const seats = () => call("viewer", "GET", `/api/lan/${eventId}/players`).then((r) => Object.fromEntries((r.json() as LanPlayer[]).map((p) => [p.name, p.seat])));
    expect(await seats()).toMatchObject({ zy: "A1", ap: "A2", ma: "B1", si: "B2" });
    const taken = await put("operator", [{ playerId: id("solo"), seat: "A1" }]);
    expect(taken.statusCode).toBe(400);
    expect(taken.json().error).toMatch(/taken/);
    expect((await put("operator", [{ playerId: id("solo"), seat: "C9" }])).json().error).toMatch(/outside_grid/);
    expect((await put("operator", [{ playerId: id("solo"), seat: "D1" }])).statusCode).toBe(400);
    expect((await put("operator", [{ playerId: 9999, seat: "C1" }])).statusCode).toBe(400);
    // A failed batch changes nothing; a swap succeeds.
    expect((await put("operator", [{ playerId: id("solo"), seat: "C1" }, { playerId: id("zy"), seat: "A1" }, { playerId: id("ap"), seat: "A1" }])).statusCode).toBe(400);
    expect((await seats()).solo).toBe("");
    expect((await put("operator", [{ playerId: id("zy"), seat: "A2" }, { playerId: id("ap"), seat: "A1" }])).statusCode).toBe(200);
    expect(await seats()).toMatchObject({ zy: "A2", ap: "A1" });
    // Shrinking the room under seated players is refused.
    expect((await call("admin", "PUT", `/api/lan/${eventId}/settings`, { rules: "", seatRows: 1, seatCols: 5, teamMin: 1, teamMax: 5, autoPublishMin: 0 })).statusCode).toBe(409);
  });

  it("calls a tournament match: say line, wall highlight, webhook, history, ack", async () => {
    tournament = (await call("admin", "POST", "/api/tournaments", {
      name: "Call Cup", game: "cs2", format: "single-elim",
      teams: [{ id: "t1", name: "Vitality", seed: 1, players: [] }, { id: "t2", name: "NaVi", seed: 2, players: [] }],
      options: { bestOf: 1, mapPool: ["de_mirage"] },
      settings: { presetId: "5v5", knife: false, serverIds: [serverId], password: "", record: true, autoAdvance: false, playersPerTeam: 2 }, lanEventId: eventId,
    })).json();
    await call("admin", "POST", `/api/tournaments/${tournament.id}/start`, {});
    hookCalls.length = 0;
    const res = await call("operator", "POST", `/api/lan/${eventId}/calls`, { tournamentId: tournament.id, matchId: "W1-1", serverId, text: 'Final "now"; quit', ttlMin: 5 });
    expect(res.statusCode).toBe(201);
    const c = res.json() as LanMatchCall & { active: boolean; said: number[] };
    expect(c).toMatchObject({ team1: "Vitality", team2: "NaVi", seats: "A1-A2 / B1-B2", active: true, said: [serverId] });
    // Quotes and semicolons cannot break out of the say command.
    expect(tcp.commands).toContain(`say "[CALL] Vitality vs NaVi (Final 'now', quit) -> ${SECRET_SERVER} seats A1-A2 / B1-B2"`);
    expect(tcp.commands.filter((x) => x.includes("quit") && !x.startsWith("say "))).toEqual([]);
    await vi.waitFor(() => expect(hookCalls.filter((h) => h.body.event === "lan.matchcall")).toHaveLength(1));
    expect(hookCalls.find((h) => h.body.event === "lan.matchcall")!.body.text).toContain("Vitality vs NaVi");

    const screen = (await call("viewer", "GET", `/api/lan/${eventId}/screen`)).json();
    expect(screen.calls[0]).toMatchObject({ id: c.id, active: true });
    const wall = (await call("viewer", "GET", `/api/lan/${eventId}/wall`)).json();
    expect(wall.tournaments).toHaveLength(1);

    expect((await call("viewer", "POST", `/api/lan/calls/${c.id}/ack`, {})).statusCode).toBe(403);
    expect((await call("operator", "POST", `/api/lan/calls/${c.id}/ack`, {})).json().active).toBe(false);
    const hist = (await call("viewer", "GET", `/api/lan/${eventId}/calls`)).json();
    expect(hist).toHaveLength(1);
    expect(hist[0].active).toBe(false);
  });

  it("calls free text, rejects bad targets and expires highlights", async () => {
    const free = await call("operator", "POST", `/api/lan/${eventId}/calls`, { team1: "Red", team2: "Blue", allServers: true, seats: "Row C", ttlMin: 1 });
    expect(free.statusCode).toBe(201);
    expect(tcp.commands).toContain(`say "[CALL] Red vs Blue seats Row C"`);
    expect((await call("operator", "POST", `/api/lan/${eventId}/calls`, { team1: "A", team2: "B", serverId: 99999 })).statusCode).toBe(400);
    expect((await call("operator", "POST", `/api/lan/${eventId}/calls`, {})).statusCode).toBe(400);
    expect((await call("operator", "POST", `/api/lan/${eventId}/calls`, { tournamentId: tournament.id, matchId: "NOPE" })).statusCode).toBe(404);
    expect((await call("operator", "POST", `/api/lan/${eventId}/calls`, { team1: "multi\nline" })).statusCode).toBe(400);
    const stored = free.json() as LanMatchCall;
    const later = new Date(new Date(stored.createdAt).getTime() + 61_000);
    const { callActive } = await import("../src/services/lan/calls.js");
    expect(callActive(stored, new Date(stored.createdAt))).toBe(true);
    expect(callActive(stored, later)).toBe(false);
  });
});

describe("rules, announcements, results, close and public export", () => {
  let eventId = 0;
  const A = "STEAM_0:1:100"; // 76561197960265929
  const B = "STEAM_0:0:200";
  const C = "STEAM_0:1:300";
  const ts = "2030-05-01T11:00:00.000Z";

  beforeAll(async () => {
    eventId = await newEvent("Çup Final LAN!");
    await call("admin", "PUT", `/api/lan/${eventId}/settings`, {
      rules: "# Rules\n\nBe **fair**. <script>alert(1)</script> [Rulebook](https://example.test/rules) [bad](javascript:alert(1))\n\n- no cheating\n- have fun",
      seatRows: 2, seatCols: 4, teamMin: 1, teamMax: 5, autoPublishMin: 0,
    });
    await call("operator", "POST", `/api/lan/${eventId}/players`, { players: [{ name: "alice", steamId: A, team: "Red", seat: "A1" }, { name: "bob", steamId: B, team: "Blue", seat: "A2" }, { name: "carol", steamId: C, team: "Red" }] });
    // Old stats before the event, captured as the baseline.
    ctx.rank.bump(A, serverId, "alice", ts, { kills: 100, deaths: 100, headshots: 50, rounds: 200, skill: 100 });
    ctx.rank.bump(B, serverId, "bob", ts, { kills: 50, deaths: 40, headshots: 10, rounds: 100, skill: 0 });
    ctx.rank.bump("STEAM_0:1:999", serverId, "stranger", ts, { kills: 500, deaths: 1, headshots: 400, rounds: 500, skill: 900 });
  });

  it("returns lifetime numbers until a baseline exists, then the delta of the event", async () => {
    const before = (await call("viewer", "GET", `/api/lan/${eventId}/results`)).json() as LanResults;
    expect(before.basis).toBe("lifetime");
    expect(before.eventMvp!.name).toBe("alice"); // the stranger is not an event player, so does not compete
    expect((await call("viewer", "POST", `/api/lan/${eventId}/baseline`, {})).statusCode).toBe(403);
    expect((await call("operator", "POST", `/api/lan/${eventId}/baseline`, {})).json()).toEqual({ players: 3 });
    ctx.rank.bump(A, serverId, "alice", ts, { kills: 12, deaths: 20, headshots: 3, rounds: 20, skill: -5 });
    ctx.rank.bump(B, serverId, "bob", ts, { kills: 30, deaths: 10, headshots: 20, rounds: 20, skill: 40 });
    ctx.rank.bump(C, serverId, "carol", ts, { kills: 5, deaths: 1, headshots: 5, rounds: 4, skill: 60 }); // too few rounds
    const r = (await call("viewer", "GET", `/api/lan/${eventId}/results`)).json() as LanResults;
    expect(r.basis).toBe("delta");
    expect(r.eventMvp).toMatchObject({ name: "bob", team: "Blue", kills: 30, deaths: 10, headshots: 20, rounds: 20, skill: 40 });
    expect(r.bestKd!.name).toBe("bob");
    expect(r.bestHs!.name).toBe("bob");
    expect(JSON.stringify(r)).not.toContain("carol"); // 4 rounds / 5 kills: below the thresholds
    expect(r.demoNote).toMatch(/does not download/);
  });

  it("lists demos and the podium of a finished tournament, and MVP per tournament", async () => {
    const t = (await call("admin", "POST", "/api/tournaments", {
      name: "Grand Cup", game: "cs2", format: "single-elim",
      teams: [{ id: "t1", name: "Red", seed: 1, players: [{ name: "alice", steamId: A }] }, { id: "t2", name: "Blue", seed: 2, players: [{ name: "bob", steamId: B }] }],
      options: { bestOf: 1, mapPool: ["de_mirage"] },
      settings: { presetId: "5v5", knife: false, serverIds: [serverId], password: "", record: true, autoAdvance: false, playersPerTeam: 1 }, lanEventId: eventId,
    })).json() as TournamentRecord;
    await call("admin", "POST", `/api/tournaments/${t.id}/start`, {});
    const done = await call("admin", "POST", `/api/tournaments/${t.id}/matches/W1-1/map-result`, { map: "de_mirage", score1: 13, score2: 7 });
    expect(done.json().status).toBe("finished");
    const r = (await call("viewer", "GET", `/api/lan/${eventId}/results`)).json() as LanResults;
    expect(r.tournaments[0]).toMatchObject({ name: "Grand Cup", finished: true, podium: [{ place: 1, team: "Red" }, { place: 2, team: "Blue" }], mvp: { name: "bob" } });
    expect(r.demos).toEqual([{ tournamentId: t.id, matchId: "W1-1", map: "de_mirage", name: `t${t.id}_W1-1_m1_de_mirage` }]);
  });

  it("renders rules safely and keeps the announcement feed with pins", async () => {
    const a1 = (await call("operator", "POST", `/api/lan/${eventId}/announcements`, { title: "Welcome", body: "Doors at **9**. Join 192.168.1.20:27015 as STEAM_0:1:100", pinned: false })).json();
    const a2 = (await call("operator", "POST", `/api/lan/${eventId}/announcements`, { title: "Pinned", body: "Read the rules", pinned: true })).json();
    expect((await call("viewer", "POST", `/api/lan/${eventId}/announcements`, { body: "x" })).statusCode).toBe(403);
    expect(((await call("viewer", "GET", `/api/lan/${eventId}/announcements`)).json() as { id: number }[]).map((a) => a.id)).toEqual([a2.id, a1.id]);
    expect((await call("operator", "PUT", `/api/lan/announcements/${a1.id}`, { title: "Welcome!", body: "Hi", pinned: true })).json().pinned).toBe(true);
    expect((await call("operator", "DELETE", `/api/lan/announcements/${a2.id}`)).statusCode).toBe(200);
  });

  it("publishes a sanitised static site, deterministic, with a valid zip", async () => {
    await call("operator", "POST", `/api/lan/${eventId}/registrations`, { team: "Red", tag: "RED", contact: "captain@private.test", players: [{ name: "alice", steamId: A }, { name: "carol", steamId: C }] });
    const regs = (await call("viewer", "GET", `/api/lan/${eventId}/registrations`)).json() as LanRegistration[];
    await call("operator", "POST", `/api/lan/registrations/${regs[0]!.id}/status`, { status: "accepted", force: true });
    await call("operator", "POST", `/api/lan/${eventId}/calls`, { team1: "Red", team2: "Blue", text: "server 10.1.2.3:27015", serverId });
    await call("operator", "POST", `/api/lan/${eventId}/schedule`, { at: "2030-05-01T12:00:00.000Z", title: "Opening", kind: "custom", description: "Meet at STEAM_0:1:100", announceMin: null });

    expect((await call("operator", "POST", `/api/lan/${eventId}/publish`, {})).statusCode).toBe(403);
    expect((await call("viewer", "GET", `/api/lan/${eventId}/public.zip`)).statusCode).toBe(403);
    const pub = await call("admin", "POST", `/api/lan/${eventId}/publish`, {});
    expect(pub.statusCode).toBe(200);
    const info = pub.json() as { slug: string; dir: string; files: string[] };
    expect(info.slug).toBe(`cup-final-lan-${eventId}`);
    expect(info.dir).toBe(path.join(dataDir, "public", info.slug));
    expect(fs.readdirSync(info.dir).sort()).toEqual(["app.js", "data.json", "index.html", "style.css"]);

    const json = fs.readFileSync(path.join(info.dir, "data.json"), "utf8");
    const html = fs.readFileSync(path.join(info.dir, "index.html"), "utf8");
    const server = ctx.servers.get(serverId)!;
    const forbidden = [
      "pw-top-secret", "127.0.0.1", String(tcp.port), SECRET_SERVER, server.host,
      A, B, C, "76561197960265929", "[U:1:", "192.168.1.20", "10.1.2.3", "captain@private.test",
      "adminuser-xyz", "operatoruser-xyz", "vieweruser-xyz", "createdBy", "rcon", "steamId", "contact",
    ];
    for (const text of [json, html, fs.readFileSync(path.join(info.dir, "app.js"), "utf8")]) {
      for (const f of forbidden) expect(text.toLowerCase(), `leaks ${f}`).not.toContain(f.toLowerCase());
      expect(text).not.toMatch(/STEAM_\d:\d:\d+|\b7656\d{13}\b|\b\d{1,3}(?:\.\d{1,3}){3}\b/);
    }
    const data = JSON.parse(json);
    expect(data.teams).toEqual([{ name: "Red", tag: "RED", players: ["alice", "carol"] }]);
    expect(data.seating.seats).toEqual([{ seat: "A1", name: "alice", team: "Red" }, { seat: "A2", name: "bob", team: "Blue" }]);
    expect(data.tournaments[0]).toMatchObject({ name: "Grand Cup", champion: "Red" });
    expect(data.announcements.map((a: { title: string }) => a.title)).toEqual(["Welcome!"]);
    expect(data.results.podiums[0].podium[0]).toEqual({ place: 1, team: "Red" });
    expect(JSON.stringify(data.rules)).not.toMatch(/"href":"javascript/);
    expect(html).toContain('id="boot"');
    expect(html).not.toContain("<script>alert");
    expect(fs.readFileSync(path.join(info.dir, "app.js"), "utf8")).not.toMatch(/innerHTML|eval\(|document\.write/);

    // Deterministic for the same state and time.
    const { siteFiles } = await import("../src/services/lan/publish.js");
    const deps = { lan: ctx.lan, extras: ctx.lanx.extras, regs: ctx.lanx.regs, tournaments: ctx.tournaments, results: ctx.lanx.results, matchOf: (id: number) => ctx.matches.get(id) };
    const a = siteFiles(deps, eventId, T0);
    const b = siteFiles(deps, eventId, T0);
    expect(a.map((f) => Buffer.from(f.data).toString("hex"))).toEqual(b.map((f) => Buffer.from(f.data).toString("hex")));

    // The zip: stored entries under <slug>/, with valid CRCs.
    const zip = await call("admin", "GET", `/api/lan/${eventId}/public.zip`);
    expect(zip.headers["content-type"]).toBe("application/zip");
    const buf = zip.rawPayload;
    const entries: Record<string, string> = {};
    for (let off = 0; buf.readUInt32LE(off) === 0x04034b50; ) {
      const size = buf.readUInt32LE(off + 18);
      const nameLen = buf.readUInt16LE(off + 26);
      const name = buf.subarray(off + 30, off + 30 + nameLen).toString();
      const content = buf.subarray(off + 30 + nameLen, off + 30 + nameLen + size);
      expect(buf.readUInt32LE(off + 14)).toBe(crc32(content));
      entries[name] = content.toString();
      off += 30 + nameLen + size;
    }
    expect(Object.keys(entries).sort()).toEqual(["app.js", "data.json", "index.html", "style.css"].map((f) => `${info.slug}/${f}`));
    expect(buf.readUInt32LE(buf.length - 22)).toBe(0x06054b50);
  });

  it("auto-publishes when due and rewrites the folder", async () => {
    await call("admin", "PUT", `/api/lan/${eventId}/settings`, { rules: "# Rules", seatRows: 2, seatCols: 4, teamMin: 1, teamMax: 5, autoPublishMin: 15 });
    const slug = ctx.lanx.extras.settings(eventId, "Çup Final LAN!").slug;
    const file = path.join(dataDir, "public", slug, "data.json");
    fs.rmSync(file);
    const last = new Date(ctx.lanx.extras.settings(eventId, "x").lastPublishedAt!);
    await ctx.lanx.tick(new Date(last.getTime() + 5 * 60_000));
    expect(fs.existsSync(file)).toBe(false); // not due yet
    await ctx.lanx.tick(new Date(last.getTime() + 16 * 60_000));
    expect(JSON.parse(fs.readFileSync(file, "utf8")).rules).toHaveLength(1);
  });

  it("freezes the archive when the event is closed and locks changes until reopened", async () => {
    expect((await call("operator", "POST", `/api/lan/${eventId}/close`, {})).statusCode).toBe(403);
    const closed = (await call("admin", "POST", `/api/lan/${eventId}/close`, {})).json() as LanResults;
    expect(closed.frozenAt).not.toBeNull();
    ctx.rank.bump(B, serverId, "bob", ts, { kills: 1000, deaths: 1, headshots: 900, rounds: 500, skill: 500 });
    const after = (await call("viewer", "GET", `/api/lan/${eventId}/results`)).json() as LanResults;
    expect(after).toEqual(closed);
    expect(after.eventMvp!.kills).toBe(30);
    expect((await call("operator", "POST", `/api/lan/${eventId}/schedule`, { at: T0.toISOString(), title: "x", kind: "custom" })).statusCode).toBe(409);
    expect((await call("operator", "POST", `/api/lan/${eventId}/calls`, { team1: "a" })).statusCode).toBe(409);
    expect((await call("admin", "POST", `/api/lan/${eventId}/close`, {})).statusCode).toBe(409);
    expect((await call("admin", "POST", `/api/lan/${eventId}/reopen`, {})).statusCode).toBe(200);
    const live = (await call("viewer", "GET", `/api/lan/${eventId}/results`)).json() as LanResults;
    expect(live.frozenAt).toBeNull();
    expect(live.eventMvp!.kills).toBe(1030);
  });

  it("starts the rank baseline automatically once the event has started", async () => {
    const id = await newEvent("Baseline LAN");
    expect(ctx.lanx.extras.settings(id, "x").baselineAt).toBeNull();
    await ctx.lanx.tick(new Date("2030-05-01T08:00:00Z"));
    expect(ctx.lanx.extras.settings(id, "x").baselineAt).toBeNull(); // before the start
    await ctx.lanx.tick(new Date("2030-05-01T09:00:30Z"));
    expect(ctx.lanx.extras.settings(id, "x").baselineAt).not.toBeNull();
  });
});
