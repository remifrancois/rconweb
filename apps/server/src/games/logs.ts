import type { LogEvent, LogPlayer, Team } from "@rcon/shared";

/**
 * Parsers for HL/Source game log lines (the same text `log on` writes to logs/*.log).
 *
 * UDP (CS 1.6 / CSS), after the FF FF FF FF header:
 *   "log L 12/21/2026 - 15:00:00: <body>"          GoldSrc
 *   "RL 12/21/2026 - 15:00:00: <body>"              Source, no secret
 *   "S123456L 12/21/2026 - 15:00:00: <body>"        Source with sv_logsecret 123456
 * HTTP (CS2 logaddress_add_http), one or more lines per POST:
 *   "12/21/2026 - 15:00:00.123 - <body>"
 */

export interface UdpLogPacket {
  secret: string | null;
  body: string;
}

export function parseUdpLogPacket(msg: Buffer): UdpLogPacket | null {
  if (msg.length < 8 || msg.readInt32LE(0) !== -1) return null;
  let text = msg.subarray(4).toString("utf8");
  const nul = text.indexOf("\0");
  if (nul >= 0) text = text.slice(0, nul);
  const m = /^(?:log |R|S(\d+))?L (\d\d\/\d\d\/\d{4} - \d\d:\d\d:\d\d(?:\.\d+)?): ?(.*)$/s.exec(text.trimEnd());
  if (!m) return null;
  return { secret: m[1] ?? null, body: m[3]!.trimEnd() };
}

/** Removes the date prefix of a log line (HTTP logs and file logs). */
export function stripLogPrefix(line: string): string {
  return line
    .replace(/^(?:L )?\d\d\/\d\d\/\d{4} - \d\d:\d\d:\d\d(?:\.\d+)?(?::| -) ?/, "")
    .trimEnd();
}

const P = String.raw`"(.*?)<(-?\d+)><([^<>]*)><([^<>]*)>"`;
const POS = String.raw`(?: \[-?\d+ -?\d+ -?\d+\])?`;

function team(raw: string | undefined): Team | null {
  switch ((raw ?? "").toUpperCase()) {
    case "CT":
      return "CT";
    case "TERRORIST":
    case "T":
      return "TERRORIST";
    case "SPECTATOR":
      return "SPECTATOR";
    case "UNASSIGNED":
      return "UNASSIGNED";
    default:
      return null;
  }
}

function player(m: RegExpExecArray, at: number): LogPlayer {
  return { name: m[at]!, userId: Number(m[at + 1]), steamId: m[at + 2]!, team: team(m[at + 3]) };
}

const RE = {
  chat: new RegExp(`^${P} (say|say_team) "(.*)"(?: \\(dead\\))?$`),
  connect: new RegExp(`^${P} connected, address "(.*)"$`),
  enter: new RegExp(`^${P} entered the game$`),
  disconnect: new RegExp(`^${P} disconnected(?: \\(reason "(.*)"\\))?$`),
  joined: new RegExp(`^${P} joined team "(.*)"$`),
  switched: /^"(.*?)<(-?\d+)><([^<>]*)>" switched from team <(\w*)> to <(\w*)>$/,
  kill: new RegExp(`^${P}${POS} killed ${P}${POS} with "([^"]*)"(.*)$`),
  assist: new RegExp(`^${P} (?:flash-)?assisted killing ${P}`),
  playerTrigger: new RegExp(`^${P} triggered "(\\w+)"`),
  roundEnd: /^Team "(CT|TERRORIST)" triggered "(\w+)" \(CT "(\d+)"\) \(T "(\d+)"\)/,
  roundEndShort: /^Team "(CT|TERRORIST)" triggered "(\w+)"/,
  teamScore: /^Team "(CT|TERRORIST)" scored "(\d+)" with "\d+" players/,
  world: /^World triggered "(\w+)"(?: on "(.*)")?/,
  gameOver: /^Game Over: \S+ \S+ (\S+) score (\d+):(\d+)/,
  map: /^(?:Loading|Started) map "(.*?)"/,
};

/** Turns one log body into a structured event, or null when the line isn't interesting. */
export function parseLogBody(body: string): LogEvent | null {
  let m: RegExpExecArray | null;
  if ((m = RE.chat.exec(body))) return { kind: "chat", player: player(m, 1), teamOnly: m[5] === "say_team", message: m[6]! };
  if ((m = RE.kill.exec(body))) {
    return { kind: "kill", killer: player(m, 1), victim: player(m, 5), weapon: m[9]!, headshot: /headshot/.test(m[10] ?? "") };
  }
  if ((m = RE.assist.exec(body))) return { kind: "assist", assister: player(m, 1), victim: player(m, 5) };
  if ((m = RE.playerTrigger.exec(body))) return { kind: "player-trigger", player: player(m, 1), action: m[5]! };
  if ((m = RE.connect.exec(body))) return { kind: "connect", player: player(m, 1), address: m[5] || null };
  if ((m = RE.enter.exec(body))) return { kind: "enter", player: player(m, 1) };
  if ((m = RE.disconnect.exec(body))) return { kind: "disconnect", player: player(m, 1), reason: m[5] ?? "" };
  if ((m = RE.joined.exec(body))) {
    const t = team(m[5]);
    return t ? { kind: "team", player: { ...player(m, 1), team: t }, team: t } : null;
  }
  if ((m = RE.switched.exec(body))) {
    const t = team(m[5]);
    const p: LogPlayer = { name: m[1]!, userId: Number(m[2]), steamId: m[3]!, team: t };
    return t ? { kind: "team", player: p, team: t } : null;
  }
  if ((m = RE.roundEnd.exec(body))) {
    return { kind: "round-end", winner: team(m[1]), reason: m[2]!, ct: Number(m[3]), t: Number(m[4]) };
  }
  if ((m = RE.roundEndShort.exec(body))) return { kind: "round-end", winner: team(m[1]), reason: m[2]!, ct: null, t: null };
  if ((m = RE.teamScore.exec(body))) return { kind: "team-score", team: team(m[1])!, score: Number(m[2]) };
  if ((m = RE.world.exec(body))) {
    if (m[1] === "Round_Start") return { kind: "round-start" };
    if (m[1] === "Match_Start" || m[1] === "Game_Commencing") return { kind: "match-start", map: m[2] ?? null };
    return null;
  }
  if ((m = RE.gameOver.exec(body))) return { kind: "game-over", map: m[1]!, ct: Number(m[2]), t: Number(m[3]) };
  if ((m = RE.map.exec(body))) return { kind: "map", map: m[1]! };
  return null;
}

/** Chat commands players can type: "!ready", ".ready", "/rank"… */
export function chatCommand(message: string): string | null {
  const m = /^[!./]([a-z]+[0-9]*)\b/i.exec(message.trim());
  return m ? m[1]!.toLowerCase() : null;
}
