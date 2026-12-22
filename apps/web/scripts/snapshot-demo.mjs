// Captures the read-only API responses of a running `pnpm demo` panel into src/demo/snapshot.json.
// The static demo (VITE_STATIC_DEMO=1) serves these instead of a backend.
//   pnpm demo   (other terminal, wait ~2 min so the matches have played)
//   node apps/web/scripts/snapshot-demo.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const base = process.env.DEMO_URL ?? "http://127.0.0.1:8742";
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/demo/snapshot.json");
let cookie = "";
const snap = {};

async function call(method, url, body) {
  const res = await fetch(base + url, { method, headers: { "content-type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const text = await res.text();
  return res.ok ? (text ? JSON.parse(text) : null) : undefined;
}
async function get(url, key = url) {
  const d = await call("GET", url);
  if (d !== undefined) snap[key] = d;
  else console.warn("skip", url);
  return d;
}

const login = await call("POST", "/api/auth/demo", { username: "admin" });
if (!login) throw new Error("Demo login failed: is `pnpm demo` running on " + base + "?");
snap["user"] = login.user;
snap["demoUsers"] = (await (await fetch(base + "/api/auth/state")).json()).demo;

for (const u of ["/api/meta", "/api/integrations", "/api/presets", "/api/messages", "/api/schedules", "/api/matches", "/api/webhooks", "/api/users", "/api/agents", "/api/audit", "/api/chat?limit=300", "/api/rank?limit=200"]) {
  await get(u, u.split("?")[0]);
}
const servers = (await get("/api/servers")) ?? [];
for (const s of servers) {
  const id = s.id;
  for (const p of ["", "/players", "/maps", "/live", "/match", "/bans", "/cvars", "/plugins/meta", "/plugins/amxx", "/rank-chat"]) await get(`/api/servers/${id}${p}`);
  await get(`/api/rank/summary?serverId=${id}`);
}
await get("/api/rank/summary?serverId=0");
const rank = snap["/api/rank"]?.rows ?? [];
for (const r of rank.slice(0, 40)) await get(`/api/rank/player/${encodeURIComponent(r.steamId)}?serverId=0`);

const tours = (await get("/api/tournaments")) ?? [];
for (const t of tours) await get(`/api/tournaments/${t.id}`);
const lans = (await get("/api/lan")) ?? [];
for (const l of lans) for (const p of ["", "/players", "/wall", "/settings", "/schedule", "/calls", "/registrations", "/announcements", "/results", "/screen"]) await get(`/api/lan/${l.id}${p}`);

for (const a of snap["/api/agents"] ?? []) {
  const aid = a.agent.id;
  await get(`/api/agents/${aid}/instances`);
  await get(`/api/agents/${aid}/jobs`);
  for (const i of a.info?.instances ?? []) {
    await get(`/api/agents/${aid}/instances/${i.id}/console?lines=400`, `/api/agents/${aid}/instances/${i.id}/console`);
    await get(`/api/agents/${aid}/instances/${i.id}/files?dir=cfg`, `/api/agents/${aid}/instances/${i.id}/files`);
  }
}
// Never publish this machine's real interfaces: the static demo shows a made-up LAN.
snap["/api/scan/networks"] = [{ name: "en0", address: "192.168.1.23", cidr: "192.168.1.0/24" }];
const scan = await call("POST", "/api/scan", { mode: "local" });
if (scan) snap["scan"] = scan;
fs.mkdirSync(path.dirname(out), { recursive: true });
// Nothing machine-specific in a file that gets published.
const json = JSON.stringify(snap)
  .replaceAll(/\/Users\/[^"\\]*?\/scripts\/demo\//g, "/opt/rcon-agent/")
  .replaceAll(/"hostname":"[^"]*"/g, '"hostname":"demo-host"');
fs.writeFileSync(out, json);
console.log(`wrote ${out}: ${Object.keys(snap).length} responses, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
