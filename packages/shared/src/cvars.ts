import type { GameId } from "./types.js";

/**
 * Quick settings: common server cvars with safe ranges, shown as one-click controls.
 * The server only accepts cvars listed here (and values inside the range) through the quick
 * settings API; anything else goes through the console.
 */
export interface QuickCvar {
  name: string;
  /** Group shown in the UI. */
  group: "economy" | "round" | "physics" | "rules" | "bots";
  type: "int" | "float" | "bool";
  min?: number;
  max?: number;
  step?: number;
  /** One-click values. */
  presets?: number[];
  games: GameId[];
}

const ALL: GameId[] = ["cs16", "css", "cs2"];

export const QUICK_CVARS: QuickCvar[] = [
  { name: "mp_startmoney", group: "economy", type: "int", min: 0, max: 65535, step: 100, presets: [800, 1000, 5000, 10000, 16000], games: ALL },
  { name: "mp_maxmoney", group: "economy", type: "int", min: 0, max: 65535, step: 1000, presets: [16000, 30000, 60000], games: ["cs2"] },
  { name: "mp_afterroundmoney", group: "economy", type: "int", min: 0, max: 65535, step: 100, presets: [0, 1000, 16000], games: ["cs2"] },
  { name: "mp_buytime", group: "economy", type: "float", min: 0, max: 99999, step: 0.25, presets: [0.25, 0.5, 20, 9999], games: ALL },
  { name: "mp_buy_anywhere", group: "economy", type: "bool", games: ["cs2"] },
  { name: "mp_roundtime", group: "round", type: "float", min: 0.5, max: 60, step: 0.25, presets: [1.5, 1.75, 1.92, 3, 9], games: ALL },
  { name: "mp_freezetime", group: "round", type: "int", min: 0, max: 60, step: 1, presets: [0, 6, 10, 15], games: ALL },
  { name: "mp_c4timer", group: "round", type: "int", min: 10, max: 90, step: 5, presets: [35, 40, 45], games: ALL },
  { name: "mp_maxrounds", group: "round", type: "int", min: 0, max: 100, step: 1, presets: [16, 24, 30], games: ALL },
  { name: "mp_timelimit", group: "round", type: "int", min: 0, max: 600, step: 5, presets: [0, 20, 45], games: ALL },
  { name: "mp_winlimit", group: "round", type: "int", min: 0, max: 100, step: 1, presets: [0, 13, 16], games: ["cs16", "css"] },
  { name: "sv_gravity", group: "physics", type: "int", min: 0, max: 4000, step: 50, presets: [200, 400, 800, 1200], games: ALL },
  { name: "sv_maxspeed", group: "physics", type: "int", min: 0, max: 2000, step: 10, presets: [250, 320, 500, 1000], games: ALL },
  { name: "sv_airaccelerate", group: "physics", type: "int", min: 0, max: 1000, step: 1, presets: [10, 12, 100, 150], games: ALL },
  { name: "sv_accelerate", group: "physics", type: "float", min: 0, max: 100, step: 0.5, presets: [5, 5.5, 10], games: ALL },
  { name: "sv_friction", group: "physics", type: "float", min: 0, max: 20, step: 0.5, presets: [4, 5.2], games: ALL },
  { name: "mp_friendlyfire", group: "rules", type: "bool", games: ALL },
  { name: "mp_autoteambalance", group: "rules", type: "bool", games: ALL },
  { name: "mp_limitteams", group: "rules", type: "int", min: 0, max: 30, step: 1, presets: [0, 1, 2], games: ALL },
  { name: "sv_alltalk", group: "rules", type: "bool", games: ALL },
  { name: "sv_cheats", group: "rules", type: "bool", games: ALL },
  { name: "mp_footsteps", group: "rules", type: "bool", games: ["cs16", "css"] },
  { name: "mp_flashlight", group: "rules", type: "bool", games: ["cs16", "css"] },
  { name: "sv_infinite_ammo", group: "rules", type: "int", min: 0, max: 2, step: 1, presets: [0, 1, 2], games: ["cs2"] },
  { name: "mp_respawn_on_death_ct", group: "rules", type: "bool", games: ["cs2"] },
  { name: "mp_respawn_on_death_t", group: "rules", type: "bool", games: ["cs2"] },
  { name: "bot_quota", group: "bots", type: "int", min: 0, max: 32, step: 1, presets: [0, 5, 9, 10], games: ALL },
  { name: "bot_difficulty", group: "bots", type: "int", min: 0, max: 3, step: 1, presets: [0, 1, 2, 3], games: ALL },
];

export const cvarsFor = (game: GameId) => QUICK_CVARS.filter((c) => c.games.includes(game));

/** Checks a value for a quick cvar; returns the normalised string or throws a message. */
export function validateCvarValue(cvar: QuickCvar, raw: unknown): string {
  const n = typeof raw === "boolean" ? (raw ? 1 : 0) : Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${cvar.name} needs a number`);
  if (cvar.type === "bool") {
    if (n !== 0 && n !== 1) throw new Error(`${cvar.name} is 0 or 1`);
    return String(n);
  }
  if (cvar.type === "int" && !Number.isInteger(n)) throw new Error(`${cvar.name} needs a whole number`);
  if ((cvar.min !== undefined && n < cvar.min) || (cvar.max !== undefined && n > cvar.max)) throw new Error(`${cvar.name} must be between ${cvar.min} and ${cvar.max}`);
  return String(n);
}

/**
 * Reads cvar values from console output. Handles the three engines:
 *   GoldSrc  "mp_startmoney" is "800"
 *   Source   "mp_startmoney" = "800" ( def. "800" ) min. 0.000000 …
 *   CS2      mp_startmoney = 800
 */
export function parseCvarValues(output: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of output.split(/\r?\n/)) {
    const m = /^\s*"?([A-Za-z_][\w]*)"?\s*(?:=|is)\s*"?([^"\s]*)"?/.exec(line);
    if (m?.[1] && m[2] !== undefined) out[m[1].toLowerCase()] = m[2];
  }
  return out;
}

// ---------------------------------------------------------------- Metamod / AMX Mod X listings

export interface PluginRow {
  /** Index as printed by the server (used for meta pause/unload). */
  index: number;
  name: string;
  version: string;
  author: string;
  file: string;
  status: string;
}

/**
 * Parses `meta list` (Metamod:Source and Metamod-P/R) and `amxx plugins` output.
 *   Metamod:Source   "  [01] SourceMod (1.12.0.7110) by AlliedModders LLC"
 *   Metamod-R/P      " [ 1] AMX Mod X        RUN   -    amxmodx_mm_i386.so  v1.10.0  ini  Start ANY"
 *   AMX Mod X        " [  1] Admin Base       1.10.0.5467  AMXX Dev Team  admin.amxx  running"
 */
export function parsePluginList(output: string, kind: "meta" | "amxx"): PluginRow[] {
  const rows: PluginRow[] = [];
  for (const line of output.split(/\r?\n/)) {
    const m = /^\s*\[\s*(\d+)\]\s+(.*\S)\s*$/.exec(line);
    if (!m) continue;
    const index = Number(m[1]);
    const rest = m[2]!;
    const source = /^(.*?) \(([^)]*)\)(?: by (.*))?$/.exec(rest);
    if (kind === "meta" && source && !/\s{2,}/.test(rest)) {
      rows.push({ index, name: source[1]!, version: source[2]!, author: source[3] ?? "", file: "", status: "running" });
      continue;
    }
    const cols = rest.split(/\s{2,}/);
    if (kind === "amxx") {
      const [name = "", version = "", author = "", file = "", status = ""] = cols;
      rows.push({ index, name, version, author, file, status: status.toLowerCase() });
    } else {
      // description, stat, pend, file, version, …
      const [name = "", stat = "", , file = "", version = ""] = cols;
      const status = { RUN: "running", PAU: "paused", BADF: "bad file", FAIL: "failed", ERR: "error" }[stat.toUpperCase()] ?? stat.toLowerCase();
      rows.push({ index, name, version, author: "", file, status });
    }
  }
  return rows;
}
