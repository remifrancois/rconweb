import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { BUILTIN_ROLES, PERMISSIONS, PERMISSION_GROUPS, normalizePermissions, runsGames, type Permission, type RoleInfo, type User, type WsEvent } from "@rcon/shared";
import { buildApp } from "../src/app.js";
import { SecretBox } from "../src/lib/crypto.js";
import { migrate, openMemoryDb } from "../src/lib/db.js";
import { forUser } from "../src/lib/redact.js";
import { UserRepo } from "../src/services/repos.js";

const HOST = "127.0.0.1:8742";
const PASSWORD = "first-secret-7";
let app: FastifyInstance;
const db = openMemoryDb();
const cookies: Record<string, string> = {};

/** Each account comes from its own address, so the sign-in and scan rate limits don't mix them up. */
const addresses = new Map<string, string>();
const addressOf = (who: string) => addresses.get(who) ?? addresses.set(who, `192.0.2.${addresses.size + 1}`).get(who)!;

const req = (who: string, method: "GET" | "POST" | "PUT" | "DELETE", url: string, body?: unknown) =>
  app.inject({ method, url, remoteAddress: addressOf(who), headers: { host: HOST, cookie: cookies[who] ?? "", ...(body !== undefined ? { "content-type": "application/json" } : {}) }, payload: body as object | undefined });
const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers["set-cookie"]).split(";")[0]!;

/** Creates an account with exactly these permissions and signs it in. */
async function account(who: string, permissions: Permission[]): Promise<RoleInfo> {
  const role = (await req("admin", "POST", "/api/roles", { name: `Role of ${who}`, permissions })).json() as RoleInfo;
  expect((await req("admin", "POST", "/api/users", { username: who, password: PASSWORD, role: role.id })).statusCode).toBe(201);
  cookies[who] = cookieOf(await req(who, "POST", "/api/auth/login", { username: who, password: PASSWORD }));
  return role;
}

const server = { name: "S", game: "css", host: "127.0.0.1", port: 1, rconPassword: "server-secret", adminPlugin: "none" };

beforeAll(async () => {
  ({ app } = await buildApp({
    db, box: new SecretBox(crypto.randomBytes(32)), sessionSecret: crypto.randomBytes(32).toString("hex"),
    port: 8742, pollIntervalSec: 60, allowedHosts: ["127.0.0.1"], extraOrigins: [], startPoller: false,
  }));
  await app.ready();
  cookies.admin = cookieOf(await req("admin", "POST", "/api/auth/setup", { username: "admin", password: "admin-password-1" }));
  expect((await req("admin", "POST", "/api/servers", server)).statusCode).toBe(201);
});
afterAll(() => app.close());

describe("permission list", () => {
  it("shows every permission once on the Roles page", () => {
    expect(PERMISSION_GROUPS.flatMap((g) => g.permissions).sort()).toEqual([...PERMISSIONS].sort());
  });

  it("adds what a permission needs and drops duplicates", () => {
    expect(normalizePermissions(["console.full", "console.full", "lan.manage"])).toEqual(["console.use", "console.full", "lan.run", "lan.manage"]);
  });

  it("hides console, logs and join passwords from people who don't run games", () => {
    const moderator = { permissions: ["players.moderate"] as Permission[] };
    expect(forUser({ type: "console" } as WsEvent, moderator)).toBeNull();
    expect(forUser({ type: "log" } as WsEvent, moderator)).not.toBeNull();
    expect(forUser({ type: "log" } as WsEvent, { permissions: ["audit.view"] })).toBeNull();
    expect(runsGames(moderator)).toBe(false);
    expect(runsGames({ permissions: BUILTIN_ROLES.operator })).toBe(true);
  });
});

describe("roles", () => {
  it("offers the built-in roles and ready-made ones", async () => {
    const roles = (await req("admin", "GET", "/api/roles")).json() as RoleInfo[];
    expect(roles.slice(0, 3).map((r) => [r.id, r.builtin])).toEqual([["admin", true], ["operator", true], ["viewer", true]]);
    expect(roles.map((r) => r.name)).toEqual(expect.arrayContaining(["LAN administrator", "Tournament admin", "Referee", "Moderator", "Server technician"]));
    expect(roles.find((r) => r.id === "lan-admin")!.permissions).toContain("lan.manage");
    // None of the ready-made roles gets the powers that amount to full control of a machine or of users.
    for (const r of roles.filter((x) => !x.builtin)) for (const p of ["console.full", "agents.manage", "settings.manage"]) expect(r.permissions, r.name).not.toContain(p);
  });

  it("creates, edits and deletes custom roles, and leaves the built-in ones alone", async () => {
    const created = await req("admin", "POST", "/api/roles", { name: "Caster", description: "Stream", permissions: ["lan.manage"] });
    expect(created.statusCode).toBe(201);
    const role = created.json() as RoleInfo;
    expect(role.permissions).toEqual(["lan.run", "lan.manage"]);
    expect((await req("admin", "POST", "/api/roles", { name: "caster", permissions: [] })).statusCode).toBe(409);
    expect((await req("admin", "POST", "/api/roles", { name: "Bad", permissions: ["everything"] })).statusCode).toBe(400);
    expect((await req("admin", "PUT", `/api/roles/${role.id}`, { name: "Caster 2", permissions: [] })).json()).toMatchObject({ name: "Caster 2", permissions: [] });
    expect((await req("admin", "PUT", "/api/roles/viewer", { name: "Viewer", permissions: ["console.full"] })).statusCode).toBe(400);
    expect((await req("admin", "DELETE", "/api/roles/admin")).statusCode).toBe(400);
    expect((await req("admin", "DELETE", `/api/roles/${role.id}`)).statusCode).toBe(200);
    expect((await req("admin", "DELETE", `/api/roles/${role.id}`)).statusCode).toBe(404);
  });

  it("refuses unknown roles and keeps a role that is in use", async () => {
    expect((await req("admin", "POST", "/api/users", { username: "nobody", password: PASSWORD, role: "superuser" })).statusCode).toBe(400);
    const role = await account("inuse", ["chat.send"]);
    expect((await req("admin", "DELETE", `/api/roles/${role.id}`)).statusCode).toBe(409);
    const users = (await req("admin", "GET", "/api/users")).json() as User[];
    expect(users.find((u) => u.username === "inuse")).toMatchObject({ role: role.id, roleName: "Role of inuse", permissions: ["chat.send"] });
  });

  it("applies a changed role to people who are already signed in", async () => {
    const role = await account("changing", ["tournaments.manage"]);
    const create = () => req("changing", "POST", "/api/tournaments", { nonsense: true });
    expect((await create()).statusCode).toBe(400);
    await req("admin", "PUT", `/api/roles/${role.id}`, { name: role.name, permissions: [] });
    expect((await create()).statusCode).toBe(403);
    expect((await req("changing", "GET", "/api/auth/state")).json().user.permissions).toEqual([]);
  });

  it("lets only administrators near users and roles, whatever the permissions", async () => {
    await account("almighty", [...PERMISSIONS]);
    for (const url of ["/api/users", "/api/roles"]) expect((await req("almighty", "GET", url)).statusCode).toBe(403);
    expect((await req("almighty", "POST", "/api/roles", { name: "Mine", permissions: [] })).statusCode).toBe(403);
    expect((await req("almighty", "PUT", "/api/users/1", { role: "viewer" })).statusCode).toBe(403);
    // Having every permission is not being an administrator: the last real one stays.
    expect((await req("admin", "PUT", "/api/users/1", { role: "lan-admin" })).statusCode).toBe(400);
  });
});

describe("what each permission opens", () => {
  /** One write route per permission. An allowed call fails later (400, 404, 502…) or works, but never with 401/403. */
  const ROUTES: [Permission[], "GET" | "POST" | "PUT" | "DELETE", string, unknown?][] = [
    [["servers.manage"], "POST", "/api/servers", {}],
    [["servers.manage"], "GET", "/api/scan/networks"],
    [["servers.control"], "POST", "/api/servers/1/action", {}],
    [["servers.control"], "POST", "/api/servers/1/cvar", {}],
    [["servers.control", "matches.run"], "POST", "/api/servers/1/preset", {}],
    [["servers.control", "matches.run"], "POST", "/api/servers/1/logs", {}],
    [["console.use"], "POST", "/api/servers/1/command", {}],
    [["console.use"], "POST", "/api/broadcast", {}],
    [["players.moderate"], "POST", "/api/servers/1/player-action", {}],
    [["players.moderate"], "POST", "/api/servers/1/unban", {}],
    [["chat.send"], "POST", "/api/servers/1/say", {}],
    [["chat.send"], "POST", "/api/messages", {}],
    [["matches.run"], "POST", "/api/servers/1/match", {}],
    [["tournaments.run"], "POST", "/api/tournaments/99/matches/x/map-result", {}],
    [["tournaments.manage"], "POST", "/api/tournaments", {}],
    [["tournaments.manage"], "POST", "/api/tournaments/99/start"],
    [["lan.run"], "POST", "/api/lan/99/players", {}],
    [["lan.run"], "POST", "/api/lan/99/announcements", {}],
    [["lan.manage"], "POST", "/api/lan", {}],
    [["lan.manage"], "POST", "/api/lan/99/publish"],
    [["presets.manage"], "POST", "/api/presets", {}],
    [["schedules.manage"], "POST", "/api/schedules", {}],
    [["rank.manage"], "DELETE", "/api/rank?serverId=99"],
    [["agents.manage"], "GET", "/api/agents"],
    [["settings.manage"], "GET", "/api/webhooks"],
    [["audit.view"], "GET", "/api/audit"],
  ];

  it("has one entry per permission", () => {
    const covered = new Set(ROUTES.flatMap(([p]) => p));
    expect(PERMISSIONS.filter((p) => !covered.has(p))).toEqual(["console.full"]);
  });

  it("opens its own routes and no other", async () => {
    let n = 0;
    for (const p of PERMISSIONS) {
      const who = `only${++n}`;
      const role = await account(who, [p]);
      for (const [needs, method, url, body] of ROUTES) {
        const { statusCode } = await req(who, method, url, body);
        const allowed = needs.some((x) => role.permissions.includes(x));
        if (allowed) expect([401, 403], `${p} → ${method} ${url} (${statusCode})`).not.toContain(statusCode);
        else expect(statusCode, `${p} → ${method} ${url}`).toBe(403);
      }
    }
  }, 60_000);
});

describe("no way around the console rules", () => {
  it("checks presets and schedules like typed commands", async () => {
    await account("planner", ["presets.manage", "schedules.manage"]);
    const preset = (body: string) => req("planner", "POST", "/api/presets", { name: "P", game: "css", body });
    expect((await preset("mp_timelimit 20")).statusCode).toBe(201);
    expect((await preset("mp_timelimit 20\nrcon_password stolen")).statusCode).toBe(403);
    const schedule = (commands: string) => req("planner", "POST", "/api/schedules", { name: "N", kind: "interval", intervalMin: 60, serverIds: [1], commands });
    expect((await schedule("mp_restartgame 1")).statusCode).toBe(201);
    expect((await schedule("quit")).statusCode).toBe(403);
    expect((await req("admin", "POST", "/api/schedules", { name: "N", kind: "daily", time: "05:00", serverIds: [1], commands: "quit" })).statusCode).toBe(201);
  });

  it("needs the console permission for commands to all servers of a LAN", async () => {
    await account("lanrunner", ["lan.run"]);
    const lan = (await req("admin", "POST", "/api/lan", { name: "L", serverIds: [] })).json() as { id: number };
    expect((await req("lanrunner", "POST", `/api/lan/${lan.id}/bulk`, { action: "command", command: "status" })).statusCode).toBe(403);
    expect((await req("lanrunner", "POST", `/api/lan/${lan.id}/bulk`, { action: "say", command: "hello" })).statusCode).toBe(200);
  });

  it("does not send a stored RCON password to a new address", async () => {
    await account("tech", ["servers.manage"]);
    const { rconPassword: _, ...same } = server;
    expect((await req("tech", "PUT", "/api/servers/1", { ...same, name: "Renamed" })).statusCode).toBe(200);
    expect((await req("tech", "PUT", "/api/servers/1", { ...same, host: "192.0.2.9" })).statusCode).toBe(400);
    expect((await req("tech", "PUT", "/api/servers/1", { ...same, rconPort: 9 })).statusCode).toBe(400);
    expect((await req("tech", "PUT", "/api/servers/1", { ...same, port: 2, rconPassword: "typed-again" })).statusCode).toBe(200);
  });
});

describe("database", () => {
  it("keeps the roles of existing accounts, and an unknown permission gives nothing", () => {
    const old = new DatabaseSync(":memory:");
    // Up to the version just before the roles table appeared.
    const hasRoles = () => old.prepare("SELECT 1 FROM sqlite_master WHERE name = 'roles'").get() !== undefined;
    const target = new DatabaseSync(":memory:");
    let before = 0;
    for (migrate(target, 1); target.prepare("SELECT 1 FROM sqlite_master WHERE name = 'roles'").get() === undefined; migrate(target, before + 1)) before++;
    migrate(old, before - 1);
    expect(hasRoles()).toBe(false);
    for (const role of ["admin", "operator", "viewer"]) old.prepare("INSERT INTO users (username, password_hash, role) VALUES (?, 'x', ?)").run(role, role);
    migrate(old);
    const users = new UserRepo(old);
    for (const role of ["admin", "operator", "viewer"] as const) expect(users.findForLogin(role)!.user).toMatchObject({ role, roleName: null, permissions: [...BUILTIN_ROLES[role]] });
    old.prepare("UPDATE roles SET permissions = ? WHERE id = 'referee'").run('["matches.run","root",{"a":1}]');
    old.prepare("UPDATE roles SET permissions = 'broken' WHERE id = 'moderator'").run();
    expect(users.create("r", "x", "referee").permissions).toEqual(["matches.run"]);
    expect(users.create("m", "x", "moderator").permissions).toEqual([]);
    // What an older panel would see.
    expect(old.prepare("SELECT role FROM users WHERE username = 'r'").get()).toEqual({ role: "viewer" });
  });
});
