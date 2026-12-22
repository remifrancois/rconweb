/**
 * DEMO MODE — runs the whole panel locally with fake game servers, a fake game host agent and
 * seeded data, so you can click through every feature without a real Counter-Strike server.
 *
 *   pnpm demo            (from the repository root; builds the web app first)
 *
 * Everything listens on 127.0.0.1 only. Data lives in ./data-demo and is wiped on every start.
 * Never use the demo accounts for a real panel.
 */
import "reflect-metadata";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAgentServer, type AgentServer } from "@rcon/agent";
import type { AgentBundle, TournamentRecord } from "@rcon/shared";
import { buildApp } from "../../src/app.js";
import { loadKey, SecretBox } from "../../src/lib/crypto.js";
import { openDb } from "../../src/lib/db.js";
import { fakeSourceServer, fakeUdpServer } from "../../test/fakes.js";
import { fakeCvars } from "../../test/fake-cvars.js";
import { fakeGameSpyServer, fakeMinecraftServer, fakeQ3Server } from "../../test/fakes-games.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, "../..");
const root = path.resolve(serverDir, "../..");
const DATA = path.join(root, "data-demo");
const HOST = "127.0.0.1";
const PANEL = 8742;
const LOGS = 8743;
const AGENT = 8744;
const PORTS = { lan1: 27115, lan2: 27116, css: 27117, cs16: 27118, q3: 27960, mcStatus: 25565, mcRcon: 25575, ut99: 7778, ut2004: 7787 };
const RCON = "demo-rcon";
const SPEED = process.env.FAKE_SPEED ?? "0.4";

const ACCOUNTS = [
  { username: "admin", password: "demo-admin-pass", role: "admin" },
  { username: "referee", password: "demo-referee-pass", role: "operator" },
  { username: "screen", password: "demo-screen-pass", role: "viewer" },
] as const;

const children: ChildProcess[] = [];
const closers: (() => Promise<unknown> | void)[] = [];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.createServer().once("error", () => resolve(false));
    s.listen(port, HOST, () => s.close(() => resolve(true)));
  });
}

async function main(): Promise<void> {
  for (const p of [PANEL, LOGS, AGENT, ...Object.values(PORTS)]) {
    if (!(await portFree(p))) throw new Error(`Port ${p} on ${HOST} is busy. Stop whatever uses it (another panel?) and retry.`);
  }
  const webDist = path.join(root, "apps/web/dist");
  if (!fs.existsSync(path.join(webDist, "index.html"))) throw new Error("apps/web/dist is missing: run `pnpm demo` from the repository root (it builds the web app).");

  // Fresh demo data every time. Only ever delete our own folder.
  if (path.basename(DATA) !== "data-demo") throw new Error("refusing to wipe an unexpected folder");
  fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });

  // ------------------------------------------------------------------ fake game servers
  const tsx = path.join(serverDir, "node_modules/.bin/tsx");
  for (const port of [PORTS.lan1, PORTS.lan2]) {
    const child = spawn(tsx, ["scripts/fake-cs2.ts"], { cwd: serverDir, env: { ...process.env, FAKE_PORT: String(port), FAKE_SPEED: SPEED }, stdio: "ignore" });
    children.push(child);
  }

  const cssStatus = `hostname: Retro CSS
version : 9540945/24 9540945 secure
map     : de_dust2 at: 0 x, 0 y, 0 z
players : 3 humans, 1 bots (24 max)
# userid name                uniqueid            connected ping loss state  adr
#      2 "kennyS"            [U:1:64640068]      15:02       22    0 active 127.0.0.1:27005
#      3 "shox"              [U:1:46654567]      14:40       31    0 active 127.0.0.1:27006
#      4 "NBK-"              [U:1:444845]        09:12       27    0 active 127.0.0.1:27007
#      5 "Bot Kurt"          BOT                                 active
#end
`;
  const cssCvars = fakeCvars("css");
  const cs16Cvars = fakeCvars("cs16");
  const css = await fakeSourceServer({
    password: RCON,
    port: PORTS.css,
    responses: {
      status: cssStatus,
      "sm plugins list": '[SourceMod] Listing 3 plugins:\n  01 "Admin File Reader" (1.12) by AlliedModders\n  02 "Basic Commands" (1.12)\n  03 "Basic Bans" (1.12)\n',
      listid: "ID filter list: 1 entry\n1 [U:1:666] : permanent\n",
      "meta list": "Listing 2 plugins:\n  [01] SourceMod (1.12.0.7110) by AlliedModders LLC\n  [02] Stripper:Source (1.2.2) by BAILOPAN\n",
      "meta version": "Metamod:Source version 1.11.0-dev+1155\nBuild ID: 1155:ea3e4b0b\n",
      sm_who: "[SM] Listing players:\n  1. kennyS     (Not logged in)\n  2. shox       (Not logged in)\n  3. NBK-       (Not logged in)\n  4. Bot Kurt   (Not logged in)\n",
    },
    onCommand: (c) => cssCvars(c) ?? (c in { status: 1, "sm plugins list": 1, listid: 1, "meta list": 1, "meta version": 1, sm_who: 1 } ? undefined : ""),
  });
  const cssA2s = await fakeUdpServer({ port: PORTS.css, infoFormat: "source", folder: "cstrike", appId: 240, gameName: "Counter-Strike: Source" });
  const cs16 = await fakeUdpServer({
    password: RCON,
    port: PORTS.cs16,
    infoFormat: "goldsrc",
    responses: {
      status: `hostname:  Old School 1.6
version :  48/1.1.2.7/Stdio 8684 secure  (10)
map     :  de_dust2 at: 0 x, 0 y, 0 z
players :  2 active (32 max)

#      name userid uniqueid frag time ping loss adr
# 1 "f0rest" 7 STEAM_0:1:12345   14 12:34  50    0 127.0.0.1:27005
# 2 "GeT_RiGhT" 8 STEAM_0:0:6789   11 12:30  45    0 127.0.0.1:27006
2 users
`,
      "amxx plugins": [
        "Currently loaded plugins:",
        "       name                    version     author            file             status",
        " [  1] Admin Base              1.10.0.5467  AMXX Dev Team     admin.amxx       running",
        " [  2] Admin Commands          1.10.0.5467  AMXX Dev Team     admincmd.amxx    running",
        " [  3] Admin Chat              1.10.0.5467  AMXX Dev Team     adminchat.amxx   running",
        " [  4] Anti Flood              1.10.0.5467  AMXX Dev Team     antiflood.amxx   paused",
        " [  5] Map Chooser             1.10.0.5467  AMXX Dev Team     mapchooser.amxx  running",
        " [  6] StatsX                  1.10.0.5467  AMXX Dev Team     statsx.amxx      running",
        "6 plugins, 5 running",
        "",
      ].join("\n"),
      "amxx modules": "Currently loaded modules:\n      name                    version     author              status\n [  1] CStrike                 1.10.0.5467  AMXX Dev Team       running\n [  2] Fun                     1.10.0.5467  AMXX Dev Team       running\n2 modules, 2 correct\n",
      "amxx version": "AMX Mod X 1.10.0.5467 (http://www.amxmodx.org)\nCompiled: Dec  3 2021 15:54:56\n",
      amx_who: [
        "Clients on server:",
        " #  nick                 authid                userid imm res access",
        " 1  f0rest               STEAM_0:1:12345       7      no  no  z",
        " 2  GeT_RiGhT            STEAM_0:0:6789        8      no  no  z",
        "Total 2",
        "",
      ].join("\n"),
      "meta list": [
        "Currently loaded plugins:",
        "      description      stat pend  file                vers      src  load  unload",
        " [ 1] AMX Mod X        RUN   -    amxmodx_mm_i386.so  v1.10.0   ini  Start ANY",
        " [ 2] Reunion          RUN   -    reunion_mm_i386.so  v0.2.0.13  ini  Start Never",
        "2 plugins, 2 running",
        "",
      ].join("\n"),
    },
    onCommand: (c) => cs16Cvars(c),
  });
  closers.push(() => css.close(), () => cssA2s.close(), () => cs16.close());

  // Other games: Quake III (UDP), Minecraft (RCON + status) and Unreal Tournament (GameSpy query).
  const q3 = await fakeQ3Server({
    port: PORTS.q3,
    password: RCON,
    hostname: "^1Arena ^7Quake III",
    map: "q3dm17",
    maxClients: 16,
    players: [
      { name: "^2Xaero", score: 14, ping: 22 },
      { name: "Sarge", score: 3, ping: 0, bot: true },
      { name: "^4Crash", score: 9, ping: 41 },
      { name: "Hunter", score: 6, ping: 35 },
    ],
  });
  const minecraft = await fakeMinecraftServer({
    rconPort: PORTS.mcRcon,
    statusPort: PORTS.mcStatus,
    password: RCON,
    motd: "Survival LAN · world 'Overworld'",
    version: "1.21.4",
    max: 20,
    players: ["Steve", "Alex", "Herobrine_fan", "Notch"],
  });
  const ut99 = await fakeGameSpyServer({
    port: PORTS.ut99,
    hostname: "Unreal Tournament 99 · Deck16",
    mapname: "DM-Deck16",
    gametype: "DeathMatchPlus",
    maxplayers: 16,
    players: [
      { name: "Xan", frags: 17, ping: 31 },
      { name: "Gina", frags: 12, ping: 58 },
      { name: "Malcolm", frags: 9, ping: 44 },
    ],
  });
  const ut2004 = await fakeGameSpyServer({
    port: PORTS.ut2004,
    hostname: "UT2004 · Rankin",
    mapname: "DM-Rankin",
    gametype: "xDeathMatch",
    maxplayers: 12,
    packets: 2,
    players: [
      { name: "Reaper", frags: 21, ping: 28 },
      { name: "Brock", frags: 18, ping: 67 },
    ],
  });
  closers.push(() => q3.close(), () => minecraft.close(), () => ut99.close(), () => ut2004.close());

  // ------------------------------------------------------------------ panel
  const db = openDb(DATA);
  const { app } = await buildApp({
    db,
    box: new SecretBox(loadKey(DATA, "secret.key", null)),
    sessionSecret: loadKey(DATA, "session.key", null).toString("hex"),
    port: PANEL,
    pollIntervalSec: 5,
    allowedHosts: ["127.0.0.1", "localhost", "[::1]"],
    extraOrigins: ["http://127.0.0.1:5173", "http://localhost:5173"],
    webDist,
    logger: false,
    logReceiver: { host: HOST, port: LOGS, publicAddress: HOST },
    metricsToken: "demo-metrics-token",
    dataDir: DATA,
    nextMapDelayMs: 8000,
    // "Demo mode" button under the login form: sign in without a password (demo only).
    demoAccounts: ACCOUNTS.map((a) => a.username),
  });
  await app.listen({ host: HOST, port: PANEL });
  closers.push(async () => {
    await app.close();
    db.close();
  });

  // Seeding goes through the real API (same validation and audit log as clicks in the UI).
  let cookie = "";
  const api = async <T = unknown>(method: "GET" | "POST" | "PUT", url: string, body?: unknown): Promise<T> => {
    const res = await app.inject({
      method,
      url,
      headers: { host: `${HOST}:${PANEL}`, origin: `http://${HOST}:${PANEL}`, cookie, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      payload: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.statusCode >= 400) throw new Error(`${method} ${url} → ${res.statusCode} ${res.body}`);
    const sc = res.headers["set-cookie"];
    if (sc) cookie = String(sc).split(";")[0]!;
    return (res.body ? JSON.parse(res.body) : null) as T;
  };

  await api("POST", "/api/auth/setup", { username: ACCOUNTS[0].username, password: ACCOUNTS[0].password });
  for (const u of ACCOUNTS.slice(1)) await api("POST", "/api/users", u);

  await wait(1500); // let the fake CS2 processes boot
  const servers = [
    { name: "LAN-1 · CS2", game: "cs2", port: PORTS.lan1, adminPlugin: "none", group: "Demo LAN" },
    { name: "LAN-2 · CS2", game: "cs2", port: PORTS.lan2, adminPlugin: "cssharp", group: "Demo LAN" },
    { name: "Retro · CSS", game: "css", port: PORTS.css, adminPlugin: "sourcemod", group: "Public" },
    { name: "Old school · CS 1.6", game: "cs16", port: PORTS.cs16, adminPlugin: "amxmodx", group: "Public" },
  ];
  const ids: number[] = [];
  for (const s of servers) ids.push((await api<{ id: number }>("POST", "/api/servers", { ...s, host: HOST, rconPassword: RCON })).id);
  const [lan1, lan2] = ids as [number, number, number, number];
  // Servers of other games (kept out of `ids`: the CS schedules and LAN event below must not target them).
  const others = [
    { name: "Arena · Quake III", game: "q3a", port: PORTS.q3, adminPlugin: "none", group: "Other games", rconPassword: RCON },
    { name: "Duel · Quake Live (query only)", game: "ql", port: PORTS.q3, adminPlugin: "none", group: "Other games" },
    { name: "Survival · Minecraft", game: "minecraft", port: PORTS.mcStatus, rconPort: PORTS.mcRcon, adminPlugin: "none", group: "Other games", rconPassword: RCON },
    { name: "Classic · UT99", game: "ut99", port: PORTS.ut99 - 1, adminPlugin: "none", group: "Other games" },
    { name: "Mods · UT2004", game: "ut2004", port: PORTS.ut2004 - 10, adminPlugin: "none", group: "Other games" },
  ];
  for (const s of others) await api("POST", "/api/servers", { ...s, host: HOST });
  for (const id of [lan1, lan2]) await api("POST", `/api/servers/${id}/logs`, { enabled: true });

  await api("POST", "/api/messages", { text: "Welcome to the Demo LAN! Type !rank to see your stats", intervalMin: 5, serverIds: [lan1, lan2] });
  await api("POST", "/api/messages", { text: "Matches start in 5 minutes, get ready", intervalMin: null, serverIds: ids });
  await api("POST", "/api/schedules", { name: "Nightly restart", kind: "daily", time: "04:00", serverIds: ids, commands: 'say "Nightly restart in 10 seconds"\nmp_restartgame 10' });
  await api("POST", "/api/presets", { name: "Quick scrim MR8", description: "Short practice match", game: "cs2", body: "// short scrim\nmp_maxrounds 16\nmp_freezetime 10\nmp_overtime_enable 0\nmp_roundtime 1.92" });

  const lan = await api<{ id: number }>("POST", "/api/lan", {
    name: "Demo LAN 2026",
    venue: "Your living room",
    startsAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
    endsAt: new Date(Date.now() + 30 * 3600_000).toISOString(),
    notes: "Demo event",
    serverIds: ids,
  });
  const roster = [
    ["ZywOo", "Vitality"], ["apEX", "Vitality"], ["ropz", "Vitality"], ["flameZ", "Vitality"], ["mezii", "Vitality"],
    ["s1mple", "NaVi"], ["b1t", "NaVi"], ["Aleksib", "NaVi"], ["iM", "NaVi"], ["jL", "NaVi"],
    ["NiKo", "Falcons"], ["m0NESY", "Falcons"], ["kyxsan", "Falcons"], ["TeSeS", "Falcons"], ["Magisk", "Falcons"],
    ["donk", "Spirit"], ["sh1ro", "Spirit"], ["zont1x", "Spirit"], ["chopper", "Spirit"], ["magixx", "Spirit"],
  ];
  await api("POST", `/api/lan/${lan.id}/players`, { players: roster.map(([name, team], i) => ({ name, team, seat: `${String.fromCharCode(65 + Math.floor(i / 5))}${(i % 5) + 1}`, steamId: null })) });
  const players = await api<{ id: number }[]>("GET", `/api/lan/${lan.id}/players`);
  for (const p of players.slice(0, 14)) await api("POST", `/api/lan/players/${p.id}/checkin`, { checkedIn: true });

  const teams = ["Vitality", "NaVi", "Falcons", "Spirit"].map((name, i) => ({ id: `t${i + 1}`, name, seed: i + 1, players: roster.filter((r) => r[1] === name).map(([n]) => ({ name: n! })) }));
  const pool = ["de_mirage", "de_inferno", "de_nuke", "de_ancient", "de_anubis", "de_dust2", "de_train"];
  const cup = await api<TournamentRecord>("POST", "/api/tournaments", {
    name: "Demo Cup",
    game: "cs2",
    format: "single-elim",
    teams,
    options: { bestOf: 1, mapPool: pool, thirdPlace: true },
    settings: { presetId: "5v5", knife: true, serverIds: [lan1, lan2], password: "", record: true, autoAdvance: true, playersPerTeam: 5 },
    lanEventId: lan.id,
  });
  await api("POST", `/api/tournaments/${cup.id}/start`, {});
  // Both semifinals: veto down to de_mirage (the fake servers report that map), then start them.
  for (const [mid, sid] of [["W1-1", lan1], ["W1-2", lan2]] as const) {
    await api("POST", `/api/tournaments/${cup.id}/matches/${mid}/veto/start`, {});
    let team: 0 | 1 = 0;
    for (const map of pool.filter((m) => m !== "de_mirage")) {
      await api("POST", `/api/tournaments/${cup.id}/matches/${mid}/veto`, { team, map });
      team = team === 0 ? 1 : 0;
    }
    await api("POST", `/api/tournaments/${cup.id}/matches/${mid}/launch`, { serverId: sid });
  }
  // A second, draft tournament to show the other formats.
  await api("POST", "/api/tournaments", {
    name: "Sunday Swiss (draft)",
    game: "cs2",
    format: "swiss",
    teams: ["Astralis", "Heroic", "MOUZ", "G2", "FaZe", "Liquid", "Complexity", "3DMAX"].map((name, i) => ({ id: `t${i + 1}`, name, seed: i + 1, players: [] })),
    options: { bestOf: 1, mapPool: pool },
    settings: { presetId: "5v5", knife: true, serverIds: [lan1, lan2], password: "", record: false, autoAdvance: true, playersPerTeam: 5 },
    lanEventId: lan.id,
  });

  // LAN event management: settings and rules, schedule with reminders, news, registrations, a match call.
  const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
  await api("PUT", `/api/lan/${lan.id}/settings`, {
    rules: "# House rules\n\n- Be on time for **your match call**\n- No cheats, no ghosting, no coaching during rounds\n- Tech pause: type `!tech` and call an admin\n\nFull rulebook: [example.com/rules](https://example.com/rules)",
    seatRows: 4,
    seatCols: 6,
    teamMin: 5,
    teamMax: 6,
    autoPublishMin: 0,
  });
  for (const item of [
    { at: at(-120), title: "Doors open", kind: "doors" },
    { at: at(-60), title: "Check-in closes", kind: "checkin-close" },
    { at: at(-20), title: "Demo Cup semifinals", kind: "round", tournamentId: cup.id },
    { at: at(25), title: "Pizza break", kind: "break", announceMin: 10 },
    { at: at(60), title: "Demo Cup final", kind: "final", tournamentId: cup.id, announceMin: 10 },
    { at: at(150), title: "Prize-giving", kind: "prizegiving", announceMin: 15 },
  ]) {
    await api("POST", `/api/lan/${lan.id}/schedule`, item);
  }
  await api("POST", `/api/lan/${lan.id}/announcements`, { title: "Welcome!", body: "Wi-Fi: **DemoLAN**. Pizza at the break, drinks at the bar.", pinned: true });
  await api("POST", `/api/lan/${lan.id}/announcements`, { title: "Semifinals live", body: "Vitality vs Spirit on LAN-1, NaVi vs Falcons on LAN-2." });
  const reg = await api<{ id: number }>("POST", `/api/lan/${lan.id}/registrations`, {
    team: "MOUZ",
    players: ["torzsi", "Jimpphat", "xertioN", "Spinx", "Brollan"].map((name, i) => ({ name, steamId: `STEAM_0:1:${1000 + i}` })),
  });
  await api("POST", `/api/lan/registrations/${reg.id}/status`, { status: "accepted" });
  await api("POST", `/api/lan/${lan.id}/registrations`, {
    team: "G2",
    players: ["huNter-", "malbsMd", "HeavyGod"].map((name, i) => ({ name, steamId: `STEAM_0:0:${2000 + i}` })),
  });
  await api("POST", `/api/lan/${lan.id}/calls`, { team1: "Vitality", team2: "Spirit", serverId: lan1, seats: "rows A and D", ttlMin: 120 });

  // Warcraft III: no server, results typed in by hand. One map vetoed, the first semifinal decided.
  const wc3Teams = ["Grubby", "Moon", "Happy", "Lyn"].map((name, i) => ({ id: `t${i + 1}`, name, seed: i + 1, players: [{ name }] }));
  const wc3Pool = ["Echo Isles", "Last Refuge", "Concealed Hill", "Northern Isles", "Terenas Stand", "Twisted Meadows", "Turtle Rock", "Amazonia"];
  const wc3 = await api<TournamentRecord>("POST", "/api/tournaments", {
    name: "Warcraft III Cup",
    game: "wc3",
    format: "single-elim",
    teams: wc3Teams,
    options: { bestOf: 3, mapPool: wc3Pool, thirdPlace: false },
    settings: { presetId: "", knife: false, serverIds: [], password: "", record: false, autoAdvance: false, playersPerTeam: 1 },
    lanEventId: null,
  });
  await api("POST", `/api/tournaments/${wc3.id}/start`, {});
  await api("POST", `/api/tournaments/${wc3.id}/matches/W1-1/map-result`, { map: "Echo Isles", score1: 1, score2: 0 });
  await api("POST", `/api/tournaments/${wc3.id}/matches/W1-2/veto/start`, {});
  await api("POST", "/api/tournaments", {
    name: "Fortnite Duos (draft)",
    game: "fortnite",
    format: "round-robin",
    teams: ["Bugha", "Mongraal", "Zayt", "Benjyfishy"].map((name, i) => ({ id: `t${i + 1}`, name, seed: i + 1, players: [] })),
    options: { bestOf: 1, mapPool: [] },
    settings: { presetId: "", knife: false, serverIds: [], password: "", record: false, autoAdvance: false, playersPerTeam: 1 },
    lanEventId: null,
  });

  // ------------------------------------------------------------------ fake game host agent
  process.env.RCON_AGENT_FAKE_LAUNCH = path.join(here, "fake-game.mjs");
  process.env.RCON_AGENT_FAKE_STEAMCMD = path.join(here, "fake-steamcmd.mjs");
  const enrolled = await api<{ bundle: AgentBundle }>("POST", "/api/agents", { id: "demo-host", name: "Demo game host", url: `https://${HOST}:${AGENT}` });
  const agent: AgentServer = createAgentServer({ bundle: enrolled.bundle, listenHost: HOST, port: AGENT, dataDir: path.join(DATA, "agent"), instancesRoot: path.join(DATA, "agent-servers") });
  await agent.listen();
  closers.unshift(() => agent.close());
  await api("PUT", "/api/agents/demo-host/instances/cs2-main", { name: "CS2 main", game: "cs2", port: 27215, map: "de_dust2", maxPlayers: 10, extraArgs: "+game_type 0 +game_mode 1", autoRestart: true });
  await api("PUT", "/api/agents/demo-host/instances/css-retro", { name: "CSS retro", game: "css", port: 27216, map: "de_dust2", maxPlayers: 24, extraArgs: "", autoRestart: true });
  await api("POST", "/api/agents/demo-host/instances/cs2-main/install", {});
  void (async () => {
    for (let i = 0; i < 30; i++) {
      await wait(1000);
      const inst = await api<{ id: string; status: { installed: boolean } }[]>("GET", "/api/agents/demo-host/instances").catch(() => []);
      if (inst.find((x) => x.id === "cs2-main")?.status.installed) {
        await api("POST", "/api/agents/demo-host/instances/cs2-main/start", {}).catch(() => undefined);
        return;
      }
    }
  })();

  const line = "─".repeat(66);
  console.log(`
┌${line}┐
  RCON Admin — DEMO MODE  (fake servers, data in ./data-demo, wiped on restart)

  Open      http://${HOST}:${PANEL}   → click "Enter demo mode" under the login

  Accounts  admin   / ${ACCOUNTS[0].password}    (everything)
            referee / ${ACCOUNTS[1].password}  (operator)
            screen  / ${ACCOUNTS[2].password}   (viewer, for the wall view)

  What's running
   • LAN-1 and LAN-2 (CS2): Demo Cup semifinals are live. Ten fake players
     ready up, play a knife round and a full match (~1–2 min). Watch the
     Match / Chat / Overview tabs, then start the final and the 3rd-place
     match from Tournaments → Demo Cup.
   • Retro (CSS, SourceMod) and Old school (CS 1.6, AMX Mod X): console,
     players, bans, plugin commands.
   • Server manager: agent "demo-host" with a CS2 server being installed
     and started (fake SteamCMD), plus a CSS server ready to install.
   • Other games: Quake III (RCON, kick by slot, map change), Quake Live
     (query only), Minecraft (RCON: list, kick, ban, whitelist…), UT99 and
     UT2004 (GameSpy query, status and players only).
   • Tournaments "Warcraft III Cup" and "Fortnite Duos": manual results,
     map veto for WC3 only. No server needed.
   • LAN event "Demo LAN 2026" → Wall view, check-in, bulk actions.
   • Rank fills up as the matches are played. Metrics:
     curl -H "Authorization: Bearer demo-metrics-token" http://${HOST}:${PANEL}/metrics

  Everything listens on ${HOST} only. Ctrl+C to stop.
└${line}┘
`);
}

let stopping = false;
async function shutdown(code = 0): Promise<void> {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill("SIGINT");
  for (const close of closers) {
    try {
      await close();
    } catch {
      // best effort
    }
  }
  process.exit(code);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

main().catch(async (e: Error) => {
  console.error(`\nDemo failed to start: ${e.message}\n`);
  await shutdown(1);
});
