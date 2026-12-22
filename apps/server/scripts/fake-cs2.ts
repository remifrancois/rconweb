/**
 * A fake CS2 server for trying the panel without a real game server.
 * Speaks Source RCON on TCP and A2S on UDP, both on 127.0.0.1:27115.
 * When the panel turns on live logs (logaddress_add_http), it streams a simulated match:
 * players type !ready, play a knife round, pick a side, then rounds run until 13.
 *
 *   pnpm --filter @rcon/server fake-cs2
 *
 * Then add a server in the panel: game CS2, host 127.0.0.1, port 27115, RCON password "demo-rcon".
 */
import { fakeSourceServer, fakeUdpServer } from "../test/fakes.js";
import { fakeCvars } from "../test/fake-cvars.js";

const cvars = fakeCvars("cs2");

const PORT = Number(process.env.FAKE_PORT ?? 27115);
const SPEED = Number(process.env.FAKE_SPEED ?? 1);

type Side = "CT" | "TERRORIST";
const players = [
  ["ZywOo", "CT"],
  ["apEX", "CT"],
  ["ropz", "CT"],
  ["flameZ", "CT"],
  ["mezii", "CT"],
  ["s1mple", "TERRORIST"],
  ["b1t", "TERRORIST"],
  ["Aleksib", "TERRORIST"],
  ["iM", "TERRORIST"],
  ["jL", "TERRORIST"],
].map(([name, team], i) => ({ name: name!, uid: i + 2, steam: `[U:1:${1000 + i}]`, team: team as Side }));
const WEAPONS = ["ak47", "m4a1_silencer", "awp", "deagle", "usp_silencer", "glock", "mp9"];

let logUrl: string | null = null;
let map = "de_mirage";
let knife = false;
let paused = false;
let loop: NodeJS.Timeout | null = null;
let readied = false;
const score: Record<Side, number> = { CT: 0, TERRORIST: 0 };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms / SPEED));
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)]!;
const ref = (p: (typeof players)[number]) => `"${p.name}<${p.uid}><${p.steam}><${p.team}>"`;

function stamp(): string {
  const d = new Date();
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(d.getMonth() + 1)}/${p(d.getDate())}/${d.getFullYear()} - ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
}

function log(...lines: string[]): void {
  if (!logUrl) return;
  const body = lines.map((l) => `${stamp()} - ${l}`).join("\n") + "\n";
  fetch(logUrl, { method: "POST", body }).catch(() => undefined);
}

function swapSides(): void {
  for (const p of players) {
    const to: Side = p.team === "CT" ? "TERRORIST" : "CT";
    log(`"${p.name}<${p.uid}><${p.steam}>" switched from team <${p.team}> to <${to}>`);
    p.team = to;
  }
  [score.CT, score.TERRORIST] = [score.TERRORIST, score.CT];
}

async function playRound(): Promise<void> {
  if (paused) return;
  log('World triggered "Round_Start"');
  for (let i = 0; i < 3; i++) {
    const killer = pick(players);
    const victim = pick(players.filter((p) => p.team !== killer.team));
    log(`${ref(killer)} [0 0 0] killed ${ref(victim)} [0 0 0] with "${knife ? "knife" : pick(WEAPONS)}"${Math.random() < 0.4 ? " (headshot)" : ""}`);
  }
  const winner: Side = knife ? "TERRORIST" : Math.random() < 0.55 ? "CT" : "TERRORIST";
  if (knife) {
    stopLoop();
    log(`Team "${winner}" triggered "${winner === "CT" ? "SFUI_Notice_CTs_Win" : "SFUI_Notice_Terrorists_Win"}" (CT "0") (T "0")`);
    knife = false;
    await wait(1500);
    const captain = players.find((p) => p.team === winner)!;
    log(`${ref(captain)} say "!switch"`);
    return;
  }
  score[winner]++;
  log(`Team "${winner}" triggered "${winner === "CT" ? "SFUI_Notice_CTs_Win" : "SFUI_Notice_Terrorists_Win"}" (CT "${score.CT}") (T "${score.TERRORIST}")`);
  if (score.CT === 13 || score.TERRORIST === 13) {
    stopLoop();
    log(`Game Over: competitive mg_active ${map} score ${score.CT}:${score.TERRORIST} after 31 min`);
    return;
  }
  if (score.CT + score.TERRORIST === 12) swapSides();
}

function startLoop(): void {
  stopLoop();
  loop = setInterval(() => void playRound(), 1500 / SPEED);
}
function stopLoop(): void {
  if (loop) clearInterval(loop);
  loop = null;
}

async function readyUp(): Promise<void> {
  if (readied) return;
  readied = true;
  for (const p of players) {
    await wait(400);
    log(`${ref(p)} say "!ready"`);
  }
}

function onCommand(raw: string): string | undefined {
  for (const cmd of raw.split(/;\s*/)) {
    const http = /^logaddress_add_http "(.+)"$/.exec(cmd);
    if (http) {
      logUrl = http[1]!;
      setTimeout(() => {
        log(`Started map "${map}" (CRC "1")`);
        for (const p of players) log(`"${p.name}<${p.uid}><${p.steam}><Unassigned>" joined team "${p.team}"`, `${ref(p)} say "gl hf"`);
      }, 500);
    }
    if (cmd === "logaddress_delall_http") logUrl = null;
    const change = /^changelevel (\S+)$/.exec(cmd);
    if (change) {
      map = change[1]!;
      log(`Loading map "${map}"`);
    }
    if (cmd.startsWith('say "[MATCH]') && cmd.includes("Type !ready")) void readyUp();
    if (cmd === "mp_give_player_c4 0") {
      knife = true;
      // Restart the round timer so the next round is the knife round, not a regular round that was already due.
      if (loop) startLoop();
    }
    if (cmd === "mp_warmup_start") {
      readied = false;
      score.CT = 0;
      score.TERRORIST = 0;
    }
    if (cmd === "mp_restartgame 1") {
      score.CT = 0;
      score.TERRORIST = 0;
      log('World triggered "Match_Start" on "' + map + '"');
      startLoop();
    }
    if (cmd === "mp_swapteams") swapSides();
    if (cmd === "mp_pause_match") paused = true;
    if (cmd === "mp_unpause_match") paused = false;
  }
  return undefined;
}

const status = () => `hostname : Fake CS2 LAN
version  : 1.40.1.2/14012 10096 secure  public
udp/ip   : 0.0.0.0:${PORT} (public ip: 127.0.0.1)
os/type  : Linux dedicated
players  : ${players.length} humans, 0 bots (10 max) (not hibernating) (unreserved)
loaded spawngroup(  1)  : SV:  [1: ${map} | main lump | mapload]

---------players--------
  id     time ping loss      state   rate adr name
${players.map((p, i) => `    ${p.uid}    12:${String(10 + i).padStart(2, "0")}   ${18 + i}    0     active 786432 127.0.0.1:${27005 + i} '${p.name}'`).join("\n")}
#end
`;

const maps = ["de_dust2", "de_mirage", "de_inferno", "de_nuke", "de_ancient", "de_anubis", "de_vertigo", "cs_office", "aim_redline"]
  .map((m) => `PENDING:   (fs) ${m}.vpk`)
  .join("\n");

const tcp = await fakeSourceServer({
  password: "demo-rcon",
  port: PORT,
  responses: { "maps *": maps, listid: "ID filter list: 1 entry\n1 [U:1:666] : permanent\n" },
  onCommand: (c) => {
    if (c === "status") return status();
    if (c === "meta list") return "Listing 2 plugins:\n  [01] CounterStrikeSharp (1.0.305) by Roflmuffin\n  [02] MatchZy (0.8.7) by WD-\n";
    // Game logic first: a batch that starts with a cvar (e.g. the knife-round script) still carries commands.
    onCommand(c);
    const cv = cvars(c);
    if (cv !== undefined) return cv;
    return c in { "maps *": 1, listid: 1 } ? undefined : "";
  },
});
const udp = await fakeUdpServer({ port: PORT, infoFormat: "source" });
console.log(`Fake CS2 server on 127.0.0.1:${PORT} (RCON password "demo-rcon"). Ctrl+C to stop.`);

process.on("SIGINT", async () => {
  stopLoop();
  await tcp.close();
  await udp.close();
  process.exit(0);
});
