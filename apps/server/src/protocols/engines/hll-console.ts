/**
 * Console syntax for Hell Let Loose. Its RCON takes JSON requests with typed fields, not command lines, so the
 * panel defines a small language and turns each line into requests here:
 *
 *   short commands    kick <player id> "<reason>", ban <player id> <hours> "<reason>", map <map id>, players, help...
 *   every command     GetServerInformation Name=session, KickPlayer PlayerId=... Reason="two words"
 *
 * Parsing is strict: words are separated by spaces, a value with spaces goes between double quotes, there is no
 * escape character (so a quoted value can't contain a double quote), and anything unexpected is an error.
 */

import { CommandError } from "../types.js";

export type HllBody = string | Record<string, string | number | boolean>;

export interface HllRequest {
  name: string;
  body: HllBody;
}

export interface HllPlan {
  requests: HllRequest[];
  /** "all": every request must succeed. "any": one is enough (a ban is on one of two lists). */
  success: "all" | "any";
  /** Turns the answers into text. Without it, the answers are printed as JSON. */
  print?: (answers: string[]) => string;
  /** Text to return without asking the server. */
  text?: string;
}

const MAX_LINE_BYTES = 8192;
const PLAYER_ID = /^[A-Za-z0-9_.-]{1,64}$/;
const MAP_ID = /^[A-Za-z0-9_\-./]{1,96}$/;

interface Word {
  text: string;
  /** Set for Key=value. */
  key: string | null;
}

/** Splits a line into words and Key=value pairs. Throws on a stray or unfinished quote. */
export function splitLine(line: string): Word[] {
  const words: Word[] = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === " ") {
      i++;
      continue;
    }
    const start = i;
    while (i < line.length && line[i] !== " " && line[i] !== '"' && line[i] !== "=") i++;
    let key: string | null = null;
    // Only a plain name before "=" makes a pair.
    if (line[i] === "=" && /^[A-Za-z][A-Za-z0-9_]*$/.test(line.slice(start, i))) key = line.slice(start, i++);
    const from = key === null ? start : i;
    if (line[from] === '"') {
      const end = line.indexOf('"', from + 1);
      if (end < 0) throw new CommandError("Missing closing quote");
      i = end + 1;
      if (i < line.length && line[i] !== " ") throw new CommandError("Expected a space after the closing quote");
      words.push({ key, text: line.slice(from + 1, end) });
      continue;
    }
    while (i < line.length && line[i] !== " " && line[i] !== '"') i++;
    if (line[i] === '"') throw new CommandError("A quote may only start a value");
    words.push({ key, text: line.slice(from, i) });
  }
  return words;
}

type FieldType = "text" | "int" | "bool";
/** A field ending with "?" may be left out; it is then sent empty. */
type Fields = Record<string, FieldType | "text?">;

const NAME: Fields = { PlayerId: "text", Reason: "text" };
const MAP_AT: Fields = { MapName: "text", Index: "int" };
const ENABLE: Fields = { Enable: "bool" };
const MODE: Fields = { GameMode: "text" };
const WORDS: Fields = { BannedWords: "text" };

/** The commands and fields of the "Hell Let Loose - RCON V2" document. */
const COMMANDS: Record<string, Fields> = {
  AddAdmin: { PlayerId: "text", AdminGroup: "text", Comment: "text?" },
  RemoveAdmin: { PlayerId: "text" },
  GetAdminLog: { LogBackTrackTime: "int", Filters: "text?" },
  GetAdminGroups: {},
  GetAdminUsers: {},
  ChangeMap: { MapName: "text" },
  SetSectorLayout: { Sector_1: "text", Sector_2: "text", Sector_3: "text", Sector_4: "text", Sector_5: "text" },
  AddMapToRotation: MAP_AT,
  RemoveMapFromRotation: { Index: "int" },
  AddMapToSequence: MAP_AT,
  RemoveMapFromSequence: { Index: "int" },
  MoveMapInSequence: { CurrentIndex: "int", NewIndex: "int" },
  GetMapShuffleEnabled: {},
  SetMapShuffleEnabled: ENABLE,
  SetDynamicWeatherEnabled: { MapId: "text", Enable: "bool" },
  SetMatchTimer: { GameMode: "text", MatchLength: "int" },
  RemoveMatchTimer: MODE,
  SetWarmupTimer: { GameMode: "text", WarmupLength: "int" },
  RemoveWarmupTimer: MODE,
  GetDisplayableCommands: {},
  GetServerInformation: { Name: "text", Value: "text?" },
  GetServerChangelist: {},
  GetPermanentBans: {},
  GetTemporaryBans: {},
  TemporaryBanPlayer: { PlayerId: "text", Duration: "int", Reason: "text", AdminName: "text?" },
  PermanentBanPlayer: { PlayerId: "text", Reason: "text", AdminName: "text?" },
  RemoveTemporaryBan: { PlayerId: "text" },
  RemovePermanentBan: { PlayerId: "text" },
  KickPlayer: NAME,
  PunishPlayer: NAME,
  MessagePlayer: { PlayerId: "text", Message: "text" },
  MessageAllPlayers: { Message: "text" },
  ServerBroadcast: { Message: "text?" },
  SetWelcomeMessage: { Message: "text?" },
  ForceTeamSwitch: { PlayerId: "text", ForceMode: "int" },
  RemovePlayerFromPlatoon: NAME,
  DisbandPlatoon: { TeamIndex: "int", SquadIndex: "int", Reason: "text" },
  GetTeamSwitchCooldown: {},
  SetTeamSwitchCooldown: { TeamSwitchTimer: "int" },
  SetMaxQueuedPlayers: { MaxQueuedPlayers: "int" },
  GetKickIdleDuration: {},
  SetIdleKickDuration: { IdleTimeoutMinutes: "int" },
  GetHighPingThreshold: {},
  SetHighPingThreshold: { HighPingThresholdMs: "int" },
  GetAutoBalanceEnabled: {},
  SetAutoBalanceEnabled: ENABLE,
  GetAutoBalanceThreshold: {},
  SetAutoBalanceThreshold: { AutoBalanceThreshold: "int" },
  GetVoteKickEnabled: {},
  SetVoteKickEnabled: ENABLE,
  GetVoteKickThreshold: {},
  SetVoteKickThreshold: { ThresholdValue: "text" },
  ResetVoteKickThreshold: {},
  AddBannedWords: WORDS,
  RemoveBannedWords: WORDS,
  AddVip: { PlayerId: "text", Comment: "text?" },
  RemoveVip: { PlayerId: "text" },
  SetVipSlotCount: { VipSlotCount: "int" },
};
const BY_LOWER = new Map(Object.keys(COMMANDS).map((n) => [n.toLowerCase(), n]));

function toInt(text: string, what: string): number {
  if (!/^-?\d{1,9}$/.test(text)) throw new CommandError(`${what} must be a whole number`);
  return Number(text);
}

function fullCommand(name: string, words: Word[]): HllRequest {
  const fields = COMMANDS[name]!;
  const byLower = new Map(Object.keys(fields).map((k) => [k.toLowerCase(), k]));
  const body: Record<string, string | number | boolean> = {};
  for (const w of words) {
    const key = w.key === null ? undefined : byLower.get(w.key.toLowerCase());
    if (!key) throw new CommandError(`Usage: ${usage(name)}`);
    if (key in body) throw new CommandError(`${key} is given twice`);
    const type = fields[key]!;
    if (type === "int") body[key] = toInt(w.text, key);
    else if (type === "bool") {
      if (!/^(true|false)$/i.test(w.text)) throw new CommandError(`${key} must be true or false`);
      body[key] = w.text.toLowerCase() === "true";
    } else body[key] = w.text;
  }
  for (const [key, type] of Object.entries(fields)) {
    if (key in body) continue;
    if (type !== "text?") throw new CommandError(`Missing ${key}. Usage: ${usage(name)}`);
    body[key] = "";
  }
  return { name, body: Object.keys(fields).length ? body : "" };
}

const usage = (name: string): string =>
  [name, ...Object.entries(COMMANDS[name]!).map(([k, t]) => (t === "text?" ? `[${k}=...]` : `${k}=${t === "bool" ? "true|false" : t === "int" ? "<number>" : "..."}`))].join(" ");

interface Short {
  usage: string;
  help: string;
  /** Number of words accepted after the command. The last one may be left unquoted when `rest` is set. */
  min: number;
  max: number;
  rest?: boolean;
  plan(args: string[]): HllRequest[] | HllPlan;
}

const info = (name: string): HllRequest => ({ name: "GetServerInformation", body: { Name: name, Value: "" } });

const playerId = (s: string): string => {
  if (!PLAYER_ID.test(s)) throw new CommandError("Invalid player id");
  return s;
};
const mapId = (s: string): string => {
  if (!MAP_ID.test(s)) throw new CommandError("Invalid map id");
  return s;
};

/** The admin name stored with a ban made from the panel. */
const ADMIN = "RCON";
/** Hours in the longest ban the panel offers, with room to spare. */
const MAX_BAN_HOURS = 1_000_000;

function ban([id, time, reason]: string[]): HllRequest[] {
  const PlayerId = playerId(id!);
  const hours = toInt(time!, "The ban time (hours)");
  if (hours < 0 || hours > MAX_BAN_HOURS) throw new CommandError("The ban time must be 0 (permanent) or a number of hours");
  // Two different commands: a permanent ban is never sent as a ban of 0 hours, nor the other way round.
  return hours === 0
    ? [{ name: "PermanentBanPlayer", body: { PlayerId, Reason: reason!, AdminName: ADMIN } }]
    : [{ name: "TemporaryBanPlayer", body: { PlayerId, Duration: hours, Reason: reason!, AdminName: ADMIN } }];
}

const SHORT: Record<string, Short> = {
  help: { usage: "help", help: "this list", min: 0, max: 0, plan: () => ({ requests: [], success: "all", text: helpText() }) },
  status: { usage: "status", help: "map, scores and player count", min: 0, max: 0, plan: () => [info("session")] },
  players: { usage: "players", help: "players with their ids", min: 0, max: 0, plan: () => ({ requests: [info("players")], success: "all", print: printPlayers }) },
  maps: { usage: "maps", help: "map ids installed on the server", min: 0, max: 0, plan: () => ({ requests: [MAPS_REQUEST], success: "all", print: (a) => readMaps(a[0]!).join("\n") }) },
  rotation: { usage: "rotation", help: "map rotation", min: 0, max: 0, plan: () => [info("maprotation")] },
  bans: { usage: "bans", help: "temporary and permanent bans", min: 0, max: 0, plan: () => ["GetTemporaryBans", "GetPermanentBans"].map((name) => ({ name, body: "" })) },
  map: { usage: "map <map id>", help: "change map after the game's 60 second countdown", min: 1, max: 1, plan: ([m]) => [{ name: "ChangeMap", body: { MapName: mapId(m!) } }] },
  say: { usage: 'say "<message>"', help: "message box for every player", min: 1, max: 1, rest: true, plan: ([m]) => [{ name: "MessageAllPlayers", body: { Message: m! } }] },
  broadcast: { usage: 'broadcast "<message>"', help: "text that stays at the top left", min: 1, max: 1, rest: true, plan: ([m]) => [{ name: "ServerBroadcast", body: { Message: m! } }] },
  message: { usage: 'message <player id> "<message>"', help: "message to one player", min: 2, max: 2, rest: true, plan: ([id, m]) => [{ name: "MessagePlayer", body: { PlayerId: playerId(id!), Message: m! } }] },
  kick: { usage: 'kick <player id> "<reason>"', help: "kick a player", min: 2, max: 2, rest: true, plan: ([id, r]) => [{ name: "KickPlayer", body: { PlayerId: playerId(id!), Reason: r! } }] },
  punish: { usage: 'punish <player id> "<reason>"', help: "kill a player", min: 2, max: 2, rest: true, plan: ([id, r]) => [{ name: "PunishPlayer", body: { PlayerId: playerId(id!), Reason: r! } }] },
  ban: { usage: 'ban <player id> <hours> "<reason>"', help: "ban a player, 0 hours = permanent", min: 3, max: 3, rest: true, plan: ban },
  unban: {
    usage: "unban <player id>", help: "lift a temporary or permanent ban", min: 1, max: 1,
    plan: ([id]) => ({ requests: ["RemoveTemporaryBan", "RemovePermanentBan"].map((name) => ({ name, body: { PlayerId: playerId(id!) } })), success: "any", print: () => "OK" }),
  },
};

const helpText = (): string =>
  [
    ...Object.values(SHORT).map((s) => `${s.usage} : ${s.help}`),
    "",
    "Every RCON command also works with its own fields:",
    ...Object.keys(COMMANDS).map(usage),
    "GetClientReferenceData Command=<command name>",
  ].join("\n");

/** Turns a console line into requests. Throws with a usage text when the line is wrong. */
export function parseLine(line: string): HllPlan {
  if (/[\u0000-\u001f\u007f]/.test(line)) throw new CommandError("Command may not contain newlines or control characters");
  if (Buffer.byteLength(line, "utf8") > MAX_LINE_BYTES) throw new CommandError("Command too long");
  const [, name = "", tail = ""] = /^ *([A-Za-z]+)(?: +([^]*))?$/.exec(line.trimEnd()) ?? [];
  const lower = name.toLowerCase();

  const short = Object.hasOwn(SHORT, lower) ? SHORT[lower]! : undefined;
  if (short) {
    const args = shortArgs(short, tail);
    const plan = short.plan(args);
    return Array.isArray(plan) ? { requests: plan, success: "all" } : plan;
  }
  if (lower === "getclientreferencedata") {
    const [w, ...more] = splitLine(tail);
    const wanted = w?.key?.toLowerCase() === "command" && !more.length ? BY_LOWER.get(w.text.toLowerCase()) : undefined;
    if (!wanted) throw new CommandError("Usage: GetClientReferenceData Command=<command name>");
    return { requests: [{ name: "GetClientReferenceData", body: wanted }], success: "all" };
  }
  const full = BY_LOWER.get(lower);
  if (!full) throw new CommandError(`Unknown command. Type "help" for the list`);
  return { requests: [fullCommand(full, splitLine(tail))], success: "all" };
}

/** Positional arguments. The last text argument may be typed without quotes: `say hello all`. */
function shortArgs(short: Short, tail: string): string[] {
  const fail = () => new CommandError(`Usage: ${short.usage}`);
  const args: string[] = [];
  let rest = tail.trim();
  while (rest) {
    if (short.rest && args.length === short.max - 1 && !rest.startsWith('"')) {
      if (rest.includes('"')) throw new CommandError("Put the whole text between double quotes");
      args.push(rest);
      break;
    }
    const m = rest.startsWith('"') ? /^"([^"]*)"(?: +|$)/.exec(rest) : /^([^ "]+)(?: +|$)/.exec(rest);
    if (!m || args.length === short.max) throw fail();
    args.push(m[1]!);
    rest = rest.slice(m[0].length);
  }
  if (args.length < short.min || args.some((a) => !a.trim())) throw fail();
  return args;
}

// ------------------------------------------------------------------ reading answers

/** The installed maps are the choices the server offers for this command. */
export const MAPS_REQUEST: HllRequest = { name: "GetClientReferenceData", body: "AddMapToRotation" };

/** Parses an answer. The keys come in several spellings ("iD", "mAPS", "Id"), so they are read in lower case. */
export function readJson(text: string): Record<string, unknown> {
  let v: unknown;
  try {
    v = JSON.parse(text, (_key, value: unknown) =>
      value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).map(([k, x]) => [k.toLowerCase(), x])) : value);
  } catch {
    throw new Error("Unexpected answer from the server");
  }
  if (!isRecord(v)) throw new Error("Unexpected answer from the server");
  return v;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The objects of a list, at most `max` of them; anything else in it is skipped. */
export const rows = (v: unknown, max = 5000): Record<string, unknown>[] => (Array.isArray(v) ? v.slice(0, max).filter(isRecord) : []);

/** A string or number as one line of text. */
export const str = (v: unknown, max = 256): string =>
  typeof v === "string" ? v.slice(0, max * 4).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : typeof v === "number" ? String(v) : "";

export const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : 0;
  return Number.isFinite(n) ? n : 0;
};

export function readMaps(answer: string): string[] {
  const param = rows(readJson(answer).dialogueparameters).find((p) => str(p.id).toLowerCase() === "mapname");
  if (typeof param?.valuemember !== "string") throw new Error("Unexpected map list from the server");
  const maps = param.valuemember.split(",", 5000).map((m) => m.trim()).filter((m) => MAP_ID.test(m) && !m.includes(".."));
  return [...new Set(maps)];
}

function printPlayers([answer]: string[]): string {
  const list = rows(readJson(answer!).players);
  return [`${list.length} players`, ...list.map((p) => `${str(p.id, 64)}  ${str(p.name, 64)}  level ${num(p.level)}`)].join("\n");
}
