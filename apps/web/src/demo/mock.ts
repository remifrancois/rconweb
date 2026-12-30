/**
 * STATIC DEMO backend (build with VITE_STATIC_DEMO=1). Replaces every /api call with data captured
 * from a real `pnpm demo` run (src/demo/snapshot.json, see scripts/snapshot-demo.mjs). Nothing leaves
 * the browser; changes live in memory until the page is reloaded.
 */
import { toast } from "sonner";
import { BUILTIN_ROLES, DEFAULT_THEME_ID, normalizePermissions, type Appearance, type BuiltinRole, type CommandResult, type RoleInfo, type User } from "@rcon/shared";
import { rolesEn } from "../lib/i18n-roles";
import { newLanRead, newServer, newTournament, tournamentWrite } from "./created";
import snapshotJson from "./snapshot.json";

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const snap = snapshotJson as Record<string, Json>;
const KEY = "rcon.staticdemo.user";

export class MockError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// Mutable copies of the collections that support create / update / delete.
const store = {
  messages: structuredClone(snap["/api/messages"]) as Json[],
  schedules: structuredClone(snap["/api/schedules"]) as Json[],
  users: structuredClone(snap["/api/users"]) as Json[],
  servers: structuredClone(snap["/api/servers"]) as Json[],
  tournaments: structuredClone(snap["/api/tournaments"]) as Json[],
  lan: structuredClone(snap["/api/lan"]) as Json[],
  presets: structuredClone(snap["/api/presets"].saved) as Json[],
  webhooks: structuredClone(snap["/api/webhooks"].webhooks) as Json[],
};
/** The same ready-made roles as a new panel (see the migration in apps/server/src/lib/db.ts). */
const customRoles: Omit<RoleInfo, "users" | "builtin">[] = [
  { id: "lan-admin", ...rolesEn.seed["lan-admin"], permissions: ["servers.control", "players.moderate", "chat.send", "matches.run", "tournaments.run", "tournaments.manage", "lan.run", "lan.manage"] },
  { id: "moderator", ...rolesEn.seed.moderator, permissions: ["players.moderate", "chat.send"] },
  { id: "referee", ...rolesEn.seed.referee, permissions: ["players.moderate", "chat.send", "matches.run", "tournaments.run"] },
  { id: "technician", ...rolesEn.seed.technician, permissions: ["servers.manage", "servers.control", "console.use", "chat.send", "presets.manage", "schedules.manage"] },
  { id: "tournament-admin", ...rolesEn.seed["tournament-admin"], permissions: ["chat.send", "matches.run", "tournaments.run", "tournaments.manage"] },
];
const roleList = (): RoleInfo[] =>
  [
    ...(Object.keys(BUILTIN_ROLES) as BuiltinRole[]).map((id) => ({ id, name: id, description: "", permissions: [...BUILTIN_ROLES[id]], builtin: true })),
    ...customRoles.map((r) => ({ ...r, builtin: false })),
  ].map((r) => ({ ...r, users: store.users.filter((u) => u.role === r.id).length }));
const withRole = <T extends { role: string }>(u: T) => {
  const r = roleList().find((x) => x.id === u.role);
  return { ...u, roleName: r && !r.builtin ? r.name : null, permissions: r?.permissions ?? [] };
};

function writeRole(method: string, id: string | undefined, body: Json): Json {
  const i = customRoles.findIndex((r) => r.id === id);
  if (method === "DELETE") {
    if (i >= 0) customRoles.splice(i, 1);
    return { ok: true };
  }
  const role = { id: id ?? `role-${++nextId}`, name: String(body.name), description: String(body.description ?? ""), permissions: normalizePermissions(body.permissions ?? []) };
  if (i >= 0) customRoles[i] = role;
  else customRoles.push(role);
  return roleList().find((r) => r.id === role.id);
}

const appearance: Appearance = { defaultId: DEFAULT_THEME_ID, themes: [] };
let nextId = 1000;
let warned = false;

const currentUser = (): User | null => {
  const name = sessionStorage.getItem(KEY);
  if (!name) return null;
  const d = (snap["demoUsers"] as { username: string; role: string | null }[]).find((u) => u.username === name);
  return withRole({ ...(snap["user"] as User), username: name, role: d?.role ?? "viewer" });
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function listFor(path: string): Json[] | null {
  const m = /^\/api\/(messages|schedules|users|servers|tournaments|lan|presets|webhooks)(?:\/|$)/.exec(path);
  return m ? store[m[1] as keyof typeof store] : null;
}

function read(path: string, query: URLSearchParams, full: string): Json {
  if (path === "/api/auth/state") return { setupRequired: false, user: currentUser(), demo: snap["demoUsers"] };
  if (path === "/api/servers") return store.servers;
  if (path === "/api/tournaments") return store.tournaments;
  if (path === "/api/lan") return store.lan;
  if (path === "/api/messages") return store.messages;
  if (path === "/api/schedules") return store.schedules;
  if (path === "/api/users") return store.users.map(withRole);
  if (path === "/api/roles") return roleList();
  if (path === "/api/appearance") return appearance;
  if (path === "/api/presets") return { builtin: snap["/api/presets"].builtin, saved: store.presets };
  if (path === "/api/webhooks") return { ...snap["/api/webhooks"], webhooks: store.webhooks };

  if (path === "/api/rank") {
    let rows = [...(snap["/api/rank"].rows as Json[])];
    const q = query.get("q")?.toLowerCase();
    if (q) rows = rows.filter((r) => String(r.name).toLowerCase().includes(q));
    const sort = query.get("sort");
    if (sort && rows[0] && sort in rows[0]) rows.sort((a, b) => Number(b[sort]) - Number(a[sort]));
    const off = Number(query.get("offset") ?? 0);
    return { rows: rows.slice(off, off + Number(query.get("limit") ?? 50)), total: rows.length };
  }
  if (path === "/api/chat") {
    let rows = [...(snap["/api/chat"] as Json[])];
    const sid = query.get("serverId");
    if (sid) rows = rows.filter((r) => String(r.serverId) === sid);
    const q = query.get("q")?.toLowerCase();
    if (q) rows = rows.filter((r) => String(r.message).toLowerCase().includes(q));
    return rows.slice(0, Number(query.get("limit") ?? 100));
  }
  if (path === "/api/audit") return (snap["/api/audit"] as Json[]).slice(0, Number(query.get("limit") ?? 200));

  const tid = /^\/api\/tournaments\/(\d+)$/.exec(path);
  if (tid) {
    const t = store.tournaments.find((x) => String(x.id) === tid[1]);
    if (t) return t;
  }
  const sid = /^\/api\/servers\/(\d+)$/.exec(path);
  if (sid) {
    const s = store.servers.find((x) => String(x.id) === sid[1]);
    if (s) return s;
  }
  // Servers and LAN events created in this visit have no captured responses of their own.
  const created = /^\/api\/(servers|lan)\/(\d+)(?:\/(.+))?$/.exec(path);
  const item = created && !(path in snap) ? store[created[1] as "servers" | "lan"].find((x) => String(x.id) === created[2]) : undefined;
  if (created && item) {
    if (!created[3]) return item;
    if (created[1] === "lan") {
      const data = newLanRead(snap, item, created[3], store.servers, store.tournaments);
      if (data !== undefined) return data;
    } else if (item.twinId) {
      const data = snap[`/api/servers/${item.twinId}/${created[3]}`];
      if (data) return "serverId" in data ? { ...data, serverId: item.id } : data;
    }
  }
  if (full in snap) return snap[full];
  if (path in snap) return snap[path];
  if (/^\/api\/servers\/\d+\/plugins\//.test(path)) return { raw: "", rows: [] };
  if (/^\/api\/servers\/\d+\/bans$/.test(path)) return [];
  if (/^\/api\/servers\/\d+\/match$/.test(path)) return null;
  const rp = /^\/api\/rank\/player\/(.+)$/.exec(path);
  if (rp) throw new MockError("No stats for this player in the demo", 404);
  if (/^\/api\/rank\/summary$/.test(path)) return snap["/api/rank/summary?serverId=0"];
  const lp = /^\/api\/agents\/[^/]+\/instances\/[^/]+\/(console|files)$/.exec(path);
  if (lp) return lp[1] === "console" ? { lines: ["[demo] no console output"] } : [];
  throw new MockError("Not available in the static demo", 404);
}

function write(method: string, path: string, body: Json): Json {
  if (path === "/api/auth/demo") {
    const names = (snap["demoUsers"] as { username: string }[]).map((u) => u.username);
    const username = body?.username && names.includes(body.username) ? body.username : names[0];
    sessionStorage.setItem(KEY, username);
    return { user: currentUser() };
  }
  if (path === "/api/auth/logout") {
    sessionStorage.removeItem(KEY);
    return { ok: true };
  }
  if (path === "/api/auth/login" || path === "/api/auth/setup") throw new MockError("Sign-in is disabled in the demo. Use “Enter demo mode”.", 403);

  // Scan page: the result captured from the local demo (fake servers on 127.0.0.1).
  if (path === "/api/scan") return snap["scan"] ?? { hosts: 1, probes: 0, durationMs: 0, hits: [] };

  if (!warned) {
    warned = true;
    toast.info("Demo only: changes stay in your browser and are lost on reload. No real server is contacted.");
  }

  const cmd = /^\/api\/servers\/(\d+)\/command$/.exec(path);
  if (cmd) {
    const res: CommandResult = { serverId: Number(cmd[1]), ok: true, command: String(body?.command ?? ""), output: `[demo] "${body?.command}" was not sent: no real game server is connected.`, durationMs: 12 };
    return res;
  }
  if (/\/(action|player-action|preset|logs|say|unban|broadcast|bulk)$/.test(path) || path === "/api/broadcast") {
    const ids: number[] = body?.serverIds ?? [Number(/\/servers\/(\d+)\//.exec(path)?.[1] ?? 0)];
    return { ok: true, results: ids.map((serverId) => ({ serverId, ok: true, command: "(demo)", output: "[demo] not sent", durationMs: 8 })) };
  }

  const tw = /^\/api\/tournaments\/(\d+)\/(.+)$/.exec(path);
  if (tw) {
    const i = store.tournaments.findIndex((x) => String(x.id) === tw[1]);
    let next: Json;
    try {
      next = i >= 0 ? tournamentWrite(store.tournaments[i], tw[2]!, body) : undefined;
    } catch (e) {
      throw new MockError((e as Error).message, 400);
    }
    if (!next) throw new MockError("Not available in the static demo", 404);
    return (store.tournaments[i] = next);
  }

  if (path === "/api/appearance/default") return (appearance.defaultId = body.id), appearance;
  const themePath = /^\/api\/appearance\/themes(?:\/([a-z0-9-]+))?$/.exec(path);
  if (themePath) {
    const theme = { ...body, id: themePath[1] ?? `theme-${++nextId}` };
    const i = appearance.themes.findIndex((x) => x.id === theme.id);
    if (method === "DELETE") appearance.themes.splice(i, 1);
    else if (i >= 0) appearance.themes[i] = theme;
    else appearance.themes.push(theme);
    return theme;
  }

  const rolePath = /^\/api\/roles(?:\/([a-z0-9-]+))?$/.exec(path);
  if (rolePath) return writeRole(method, rolePath[1], body);

  const list = listFor(path);
  const m = /^\/api\/[a-z]+\/(\d+)$/.exec(path);
  if (list) {
    if (method === "POST" && !path.slice(5).includes("/")) {
      let item = { id: ++nextId, createdAt: new Date().toISOString(), lastSentAt: null, lastRunAt: null, ...body };
      if (path === "/api/servers") item = newServer(snap, item);
      if (path === "/api/tournaments") item = newTournament(item);
      list.push(item);
      return item;
    }
    if (m && method === "PUT") {
      const i = list.findIndex((x) => String(x.id) === m[1]);
      if (i >= 0) {
        const { rconPassword: _dropped, ...fields } = body ?? {};
        list[i] = { ...list[i], ...fields };
      }
      return list[i] ?? { ok: true };
    }
    if (m && method === "DELETE") {
      const i = list.findIndex((x) => String(x.id) === m[1]);
      if (i >= 0) list.splice(i, 1);
      return { ok: true };
    }
  }
  if (/\/(refresh)$/.test(path)) return store.servers.find((s) => path.includes(`/${s.id}/`))?.status ?? { ok: true };
  return { ok: true, results: [] };
}

export async function mockRequest(method: string, url: string, body?: unknown): Promise<Json> {
  await sleep(80 + Math.random() * 120);
  const u = new URL(url, "http://demo.local");
  const path = u.pathname;
  const data = method === "GET" ? read(path, u.searchParams, path + u.search) : write(method, path, body);
  return data === undefined ? null : structuredClone(data);
}
