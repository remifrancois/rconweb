import {
  QUICK_ACTIONS,
  actionAvailable,
  playerActionTemplates,
  type ActionParam,
  type AdminPlugin,
  type GameId,
  type PlayerActionInput,
} from "@rcon/shared";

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

function validateParam(param: ActionParam, raw: unknown): string {
  const value = raw === undefined || raw === null || raw === "" ? param.default : raw;
  switch (param.type) {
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
    case "select": {
      const s = String(value ?? "");
      if (!param.options?.some((o) => o.value === s)) throw new TemplateError(`Invalid ${param.label}`);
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
  if (!templates || !actionAvailable(action, game, plugin)) throw new TemplateError(`${action.label} is not available for this game`);
  const values: Record<string, string> = {};
  for (const p of action.params ?? []) values[p.name] = validateParam(p, params[p.name]);
  const once = templates.map((t) => fill(t, values));
  const times = action.repeat ? Number(values[action.repeat] ?? 1) : 1;
  return Array.from({ length: times }, () => once).flat();
}

export function renderPlayerAction(game: GameId, plugin: AdminPlugin, input: PlayerActionInput): string[] {
  const templates = playerActionTemplates(game, plugin, input.action);
  if (!templates) throw new TemplateError(`"${input.action}" is not supported for this game and admin plugin`);
  const needs = (k: string) => templates.some((t) => t.includes(`{${k}}`));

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
  if (needs("name")) {
    const n = sanitizeText(input.name ?? "", 64);
    if (!n) throw new TemplateError("This action needs the player name");
    values.name = n;
  }
  return templates.map((t) => fill(t, values));
}
