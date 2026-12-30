import { GAMES, hasPermission, type GameId, type Permission } from "@rcon/shared";

/**
 * Console commands that need the "console.full" permission (console, broadcast, LAN bulk actions, quick actions):
 * stopping the server, changing RCON access, loading code, making in-game admins, and the usual
 * ways to run one of those indirectly. It is a block list, so it limits mistakes and obvious
 * bypasses; it is not a sandbox against a server with unusual plugins.
 */
const ALWAYS = new Set([
  "quit", "exit", "_restart", "killserver",
  "plugin_load", "plugin_unload",
  // Indirections that would hide any of the above.
  "alias", "vstr", "sm_rcon", "amx_rcon", "css_rcon",
  // Arbitrary script code.
  "lua_run", "lua_openscript", "script", "script_execute",
  // In-game admins can use RCON through their plugin.
  "amx_addadmin", "css_addadmin", "css_addgroup",
]);

/** Minecraft has other names for the same things ("stop" is harmless on Source servers). */
const MINECRAFT = new Set(["stop", "op", "deop", "reload", "function", "execute", "debug", "perf", "jfr", "lp", "luckperms", "pex", "plugman"]);

/** Settings that control RCON access or the log stream. Refused anywhere in the line, so `toggle` or `sm_cvar` can't reach them. */
const PROTECTED = /^(rcon_password|rconpassword|sv_rcon_\w+|sv_logsecret|logaddress_\w+|sv_setsteamaccount|admin\.password|vars\.adminpassword|net_(server|client)remoteconsolepassword|master_rcon_password|pb_sv_uconadd|pb_sv_httpkey|rcon\.password|rcon\.sslpwd|server\.reportsserverendpointkey|mm_rcon\.rcon\w*password)$/;

/** Commands that are only restricted for some sub-commands. */
const SOME: Record<string, (args: string[]) => boolean> = {
  meta: ([a]) => a === "load" || a === "unload" || a === "force_unload",
  sm: ([a, b]) => (a === "plugins" || a === "exts") && /^(load|unload)/.test(b ?? ""),
  ulx: ([a]) => /^(rcon|luarun|cexec|ent|exec|adduser\w*|removeuser\w*|user(de)?allow\w*|group(de)?allow|\w+group)$/.test(a ?? ""),
  css_plugins: ([a]) => /^(load|unload|stop|start)$/.test(a ?? ""),
  css: ([a, b]) => a === "plugins" && /^(load|unload|stop|start)$/.test(b ?? ""),
};

const words = (s: string) => s.toLowerCase().match(/[a-z0-9_+\-.]+/g) ?? [];

/**
 * The first admin-only command in the line, or null. Engines disagree on when a quote protects a
 * ";", so every part between two ";" counts as a possible command, even inside a quoted message.
 */
export function restrictedCommand(line: string, game: GameId): string | null {
  const minecraft = GAMES[game].protocol === "minecraft-tcp";
  // Minecraft: one command per line, an optional "/", and an optional "minecraft:" namespace.
  const statements = minecraft ? [line.trim().replace(/^\/+/, "").replace(/^[a-z0-9_.-]+:/i, "")] : line.split(/[;\n]/);
  for (const statement of statements) {
    // Commands of the game's own protocol, which may start with "#" or contain dots.
    const [name, ...args] = words(statement);
    if (!name) continue;
    const plain = statement.toLowerCase().replace(/["']/g, "").trim().replace(/\s+/g, " ");
    const own = GAMES[game].adminCommands.find((c) => plain === c || plain.startsWith(`${c} `));
    if (own) return own;
    if (minecraft ? MINECRAFT.has(name) : ALWAYS.has(name) || SOME[name]?.(args)) return name;
    const setting = [name, ...args].find((w) => PROTECTED.test(w));
    if (setting) return setting;
  }
  return null;
}

/** Throws a 403 when a line needs the unrestricted console and the user does not have it. */
export function assertAllowed(user: { permissions: readonly Permission[] }, lines: string[], game: GameId): void {
  if (hasPermission(user, "console.full")) return;
  for (const line of lines) {
    const blocked = restrictedCommand(line, game);
    if (blocked) throw Object.assign(new Error(`"${blocked}" needs the unrestricted console permission`), { statusCode: 403 });
  }
}
