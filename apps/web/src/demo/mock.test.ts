import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { info: vi.fn() } }));

const store = new Map<string, string>();
vi.stubGlobal("sessionStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const { mockRequest, MockError } = await import("./mock");

beforeEach(() => store.clear());

describe("static demo mock API", () => {
  it("starts signed out, with the demo accounts advertised", async () => {
    const s = await mockRequest("GET", "/api/auth/state");
    expect(s).toMatchObject({ setupRequired: false, user: null });
    expect(s.demo.length).toBeGreaterThan(0);
  });

  it("signs in without a password, refuses real credentials, signs out", async () => {
    const r = await mockRequest("POST", "/api/auth/demo", {});
    expect(r.user.role).toBe("admin");
    expect((await mockRequest("GET", "/api/auth/state")).user).not.toBeNull();
    await expect(mockRequest("POST", "/api/auth/login", { username: "a", password: "b" })).rejects.toBeInstanceOf(MockError);
    await mockRequest("POST", "/api/auth/logout", {});
    expect((await mockRequest("GET", "/api/auth/state")).user).toBeNull();
  });

  it("serves seeded servers, tournaments and rank", async () => {
    const servers = await mockRequest("GET", "/api/servers");
    // CS 1.6 / CSS / 2 x2 plus the other game modules (Quake III, Quake Live, UT99, UT2004, Minecraft).
    expect(servers.length).toBe(9);
    expect(new Set(servers.map((s: { game: string }) => s.game))).toEqual(new Set(["cs2", "css", "cs16", "q3a", "ql", "ut99", "ut2004", "minecraft"]));
    expect((await mockRequest("GET", `/api/servers/${servers[0].id}`)).id).toBe(servers[0].id);
    expect((await mockRequest("GET", "/api/tournaments")).length).toBeGreaterThan(0);
    const rank = await mockRequest("GET", "/api/rank?limit=3");
    expect(rank.rows.length).toBeLessThanOrEqual(3);
  });

  it("keeps edits in memory only, and never talks to a real server", async () => {
    const before = (await mockRequest("GET", "/api/messages")).length;
    const created = await mockRequest("POST", "/api/messages", { text: "hi", intervalMin: null, serverIds: [] });
    expect(created.id).toBeGreaterThan(0);
    expect((await mockRequest("GET", "/api/messages")).length).toBe(before + 1);
    await mockRequest("DELETE", `/api/messages/${created.id}`);
    expect((await mockRequest("GET", "/api/messages")).length).toBe(before);
    const cmd = await mockRequest("POST", "/api/servers/1/command", { command: "status" });
    expect(cmd.output).toMatch(/not sent/);
  });

  it("serves the LAN schedule, calls, registrations and screen", async () => {
    expect((await mockRequest("GET", "/api/lan/1/schedule")).length).toBeGreaterThan(3);
    expect((await mockRequest("GET", "/api/lan/1/calls")).length).toBeGreaterThan(0);
    expect((await mockRequest("GET", "/api/lan/1/registrations")).length).toBeGreaterThan(0);
    expect(await mockRequest("GET", "/api/lan/1/screen")).toBeTruthy();
  });

  it("returns the captured scan without contacting anything", async () => {
    const r = await mockRequest("POST", "/api/scan", { mode: "local" });
    expect(r.hits.length).toBeGreaterThan(5);
  });

  it("follows the intro popup: a created server, LAN and tournament have working pages", async () => {
    const s = await mockRequest("POST", "/api/servers", { name: "Mine", game: "tf2", host: "10.0.0.1", port: 27015, rconPassword: "typed-by-a-visitor", adminPlugin: "none" });
    expect(s).toMatchObject({ hasPassword: true, status: { online: true, serverId: s.id } });
    await mockRequest("PUT", `/api/servers/${s.id}`, { name: "Mine 2", rconPassword: "typed-again" });
    expect(JSON.stringify(await mockRequest("GET", "/api/servers"))).not.toMatch(/typed-/);
    expect((await mockRequest("POST", `/api/servers/${s.id}/refresh`, {})).online).toBe(true);
    const players = await mockRequest("GET", `/api/servers/${s.id}/players`);
    expect(players.players.length).toBeGreaterThan(0);
    expect(players.rconError).toBeUndefined();

    const lan = await mockRequest("POST", "/api/lan", { name: "My LAN", venue: "", startsAt: null, endsAt: null, notes: "", serverIds: [s.id] });
    expect((await mockRequest("GET", `/api/lan/${lan.id}`)).name).toBe("My LAN");
    expect(await mockRequest("GET", `/api/lan/${lan.id}/players`)).toEqual([]);
    expect((await mockRequest("GET", `/api/lan/${lan.id}/wall`)).servers).toHaveLength(1);

    const teams = ["A", "B"].map((name, i) => ({ id: `t${i}`, name, seed: i + 1, players: [] }));
    const cup = await mockRequest("POST", "/api/tournaments", { name: "Cup", game: "cs2", format: "single-elim", teams, options: { bestOf: 1, mapPool: ["de_nuke"], thirdPlace: false, grandFinalReset: true, groups: 1 }, settings: {}, lanEventId: null });
    expect(cup).toMatchObject({ status: "draft", data: null });
    const started = await mockRequest("POST", `/api/tournaments/${cup.id}/start`, {});
    expect(started.data.matches).toHaveLength(1);
    await expect(mockRequest("POST", `/api/tournaments/${cup.id}/matches/x/launch`, {})).rejects.toBeInstanceOf(MockError);
  });

  it("answers unknown reads with a 404", async () => {
    await expect(mockRequest("GET", "/api/nope")).rejects.toMatchObject({ status: 404 });
  });
});
