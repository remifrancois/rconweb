import {
  GAMES,
  QUICK_ACTIONS,
  actionAvailable,
  paramOptions,
  playerActionTemplates,
  type ActionParam,
  type AdminPlugin,
  type GameId,
  type PlayerActionInput,
} from "@rcon/shared";

/** Minecraft / Geyser style names: no spaces, no quotes, no separators. */
const PLAYER_NAME_RE = /^[A-Za-z0-9_.]{1,32}$/;
const IPV4_RE = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export class TemplateError extends Error {
  readonly statusCode = 400;
}

/** Removes characters that would end the quoted argument or start a new console command. */
export function sanitizeText(value: string, max = 200): string {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/"/g, "'")
    .replace(/;/g, ",")
    .trim()
    .slice(0, max);
}

function validateParam(param: ActionParam, raw: unknown, game: GameId): string {
  const value = raw === undefined || raw === null || raw === "" ? param.default : raw;
  switch (param.type) {
    case "maps":
    case "ints": {
      const items = String(value ?? "").split(/[\s,]+/).filter(Boolean);
      const re = param.type === "maps" ? /^[A-Za-z0-9_\-.]{1,64}$/ : /^-?\d{1,6}$/;
      if (!items.length || items.length > 10 || !items.every((i) => re.test(i))) throw new TemplateError(`Invalid ${param.label}`);
      return items.join(" ");
    }
    case "path": {
      const s = String(value ?? "");
      if (!/^[A-Za-z0-9_\-./]{1,128}$/.test(s) || s.includes("..") || s.startsWith("/")) throw new TemplateError(`Invalid ${param.label}`);
      return s;
    }
    case "authid": {
      const s = String(value ?? "").trim();
      if (!/^(STEAM_\d:\d:\d{1,12}|\[U:\d:\d{1,12}\]|\d{17}|\d{1,3}(\.\d{1,3}){3})$/.test(s)) throw new TemplateError(`${param.label} must be a SteamID or an IPv4 address`);
      return s;
    }
    case "map": {
      const s = String(value ?? "");
      if (!/^[A-Za-z0-9_\-./]{1,96}$/.test(s) || s.includes("..")) throw new TemplateError(`Invalid ${param.label}`);
      return s;
    }
    case "token": {
      const s = String(value ?? "");
      if (!/^[A-Za-z0-9_\-.]{1,64}$/.test(s)) throw new TemplateError(`Invalid ${param.label}`);
      return s;
    }
    case "workshop": {
      const s = String(value ?? "");
      if (!/^\d{1,20}$/.test(s)) throw new TemplateError(`${param.label} must be a numeric id`);
      return s;
    }
    case "int": {
      const n = Number(value);
      if (!Number.isInteger(n)) throw new TemplateError(`${param.label} must be a whole number`);
      if ((param.min !== undefined && n < param.min) || (param.max !== undefined && n > param.max)) {
        throw new TemplateError(`${param.label} must be between ${param.min} and ${param.max}`);
      }
      return String(n);
    }
    case "player": {
      const s = String(value ?? "").trim();
      if (!PLAYER_NAME_RE.test(s)) throw new TemplateError(`${param.label} must be a player name (letters, digits, _ and .)`);
      return s;
    }
    case "ip": {
      const s = String(value ?? "").trim();
      if (!IPV4_RE.test(s)) throw new TemplateError(`${param.label} must be an IPv4 address`);
      return s;
    }
    case "select": {
      const s = String(value ?? "");
      if (!paramOptions(param, game).some((o) => o.value === s)) throw new TemplateError(`Invalid ${param.label}`);
      return s;
    }
    case "text":
      return sanitizeText(String(value ?? ""));
  }
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const v = values[key];
    if (v === undefined) throw new TemplateError(`Missing value for ${key}`);
    return v;
  });
}

export function renderQuickAction(actionId: string, game: GameId, params: Record<string, unknown>, plugin: AdminPlugin = "none"): string[] {
  const action = QUICK_ACTIONS.find((a) => a.id === actionId);
  if (!action) throw new TemplateError("Unknown action");
  const templates = action.commands[game];
  if (!GAMES[game].caps.quickActions || !templates || !actionAvailable(action, game, plugin)) throw new TemplateError(`${action.label} is not available for this game`);
  const values: Record<string, string> = {};
  const skipped: string[] = [];
  for (const p of action.params ?? []) {
    const raw = params[p.name];
    if (action.optional?.includes(p.name) && (raw === undefined || raw === null || String(raw).trim() === "") && p.default === undefined) {
      skipped.push(p.name);
      continue;
    }
    values[p.name] = validateParam(p, raw, game);
  }
  // An empty optional param disappears from the command together with its quotes.
  const strip = (t: string) => skipped.reduce((acc, n) => acc.replace(new RegExp(`\\s*"?\\{${n}\\}"?`), ""), t);
  const once = templates.map((t) => fill(strip(t), values));
  const times = action.repeat ? Number(values[action.repeat] ?? 1) : 1;
  return Array.from({ length: times }, () => once).flat();
}

export function renderPlayerAction(game: GameId, plugin: AdminPlugin, input: PlayerActionInput): string[] {
  const templates = playerActionTemplates(game, plugin, input.action);
  if (!templates) throw new TemplateError(`"${input.action}" is not supported for this game and admin plugin`);
  const needs = (k: string) => templates.some((t) => t.includes(`{${k}}`));
  if (!GAMES[game].caps.rcon) throw new TemplateError(`${GAMES[game].name} has no RCON: player actions are not available`);

  const values: Record<string, string> = {
    reason: sanitizeText(input.reason || "Removed by admin", 100),
    minutes: "0",
  };
  if (input.minutes !== undefined) {
    if (!Number.isInteger(input.minutes) || input.minutes < 0 || input.minutes > 525_600) {
      throw new TemplateError("Duration must be 0 (permanent) to 525600 minutes");
    }
    values.minutes = String(input.minutes);
  }
  if (needs("banseconds")) {
    values.banseconds = String(Number(values.minutes) * 60);
  }
  if (needs("banhours")) {
    // Rounded up, so a short ban never becomes 0 (often "permanent").
    values.banhours = String(Math.ceil(Number(values.minutes) / 60));
  }
  if (needs("damage")) {
    const d = input.damage ?? 0;
    if (!Number.isInteger(d) || d < 0 || d > 100) throw new TemplateError("Damage must be 0 to 100");
    values.damage = String(d);
  }
  if (needs("seconds")) {
    const sec = input.seconds ?? 10;
    if (!Number.isInteger(sec) || sec < 1 || sec > 120) throw new TemplateError("Time must be 1 to 120 seconds");
    values.seconds = String(sec);
  }
  if (needs("message")) {
    const m = sanitizeText(input.message ?? "", 190);
    if (!m) throw new TemplateError("This action needs a message");
    values.message = m;
  }
  if (needs("newname")) {
    const n = sanitizeText(input.newName ?? "", 32);
    if (!n) throw new TemplateError("This action needs the new name");
    values.newname = n;
  }
  if (needs("userid")) {
    if (!Number.isInteger(input.userId) || input.userId! < 0) throw new TemplateError("This action needs the player's user id (from RCON status)");
    values.userid = String(input.userId);
  }
  if (needs("ip")) {
    if (!input.ip || !/^\d{1,3}(\.\d{1,3}){3}$/.test(input.ip)) throw new TemplateError("This action needs a valid IPv4 address");
    values.ip = input.ip;
  }
  if (needs("steamid")) {
    if (!input.steamId || !/^(STEAM_\d:\d:\d+|\[U:\d:\d+\]|\d{17})$/.test(input.steamId)) throw new TemplateError("This action needs a SteamID");
    values.steamid = input.steamId;
  }
  if (needs("guid")) {
    // Any engine's own player id: a hash, a login, an EA GUID. The driver puts it in Player.steamId.
    if (!input.steamId || !/^[A-Za-z0-9_.\-]{1,64}$/.test(input.steamId)) throw new TemplateError("This action needs the player's id");
    values.guid = input.steamId;
  }
  if (needs("nick")) {
    const n = input.name ?? "";
    if (!/^[^\s"'`;\\\u0000-\u001f\u007f]{1,64}$/.test(n)) throw new TemplateError("This action needs a player name without spaces or quotes");
    values.nick = n;
  }
  if (needs("mcname")) {
    const n = (input.name ?? "").trim();
    if (!PLAYER_NAME_RE.test(n)) throw new TemplateError("This action needs a valid player name (letters, digits, _ and .)");
    values.mcname = n;
  }
  if (needs("name")) {
    const n = sanitizeText(input.name ?? "", 64);
    if (!n) throw new TemplateError("This action needs the player name");
    values.name = n;
  }
  return templates.map((t) => fill(t, values));
}
