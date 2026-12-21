import type { AdminPlugin, BanEntry, GameId } from "@rcon/shared";

/**
 * Parses `listid` / `listip` output:
 *   "ID filter list: 2 entries\n1 [U:1:1234] : permanent\n2 STEAM_0:1:2 : 30.000 min"
 *   "IP filter list:\n1 192.168.1.5 : permanent"
 */
export function parseBanList(output: string, kind: "id" | "ip"): BanEntry[] {
  const out: BanEntry[] = [];
  for (const line of output.split(/\r?\n/)) {
    const m = /^\s*\d+\s+(\S+)\s*:\s*(permanent|([\d.]+)\s*min)/i.exec(line);
    if (!m) continue;
    const value = m[1]!;
    if (kind === "ip" && !/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) continue;
    out.push({ kind, value, minutes: m[3] ? Math.round(Number(m[3])) : null });
  }
  return out;
}

export const isSteamIdValue = (v: string) => /^(STEAM_\d:\d:\d+|\[U:\d:\d+\]|\d{17})$/.test(v);
export const isIpValue = (v: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(v);

export function unbanCommands(game: GameId, plugin: AdminPlugin, kind: "id" | "ip", value: string): string[] {
  if (kind === "id" ? !isSteamIdValue(value) : !isIpValue(value)) throw Object.assign(new Error("Invalid SteamID or IP"), { statusCode: 400 });
  switch (plugin) {
    case "sourcemod":
      return [`sm_unban "${value}"`];
    case "amxmodx":
      return [`amx_unban "${value}"`];
    case "cssharp":
      return [`css_unban ${value}`];
    case "none":
      void game;
      return kind === "id" ? [`removeid ${value}`, "writeid"] : [`removeip ${value}`, "writeip"];
  }
}
