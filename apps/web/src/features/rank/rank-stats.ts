import type { PlayerStats } from "@rcon/shared";

export const kd = (p: Pick<PlayerStats, "kills" | "deaths">) => (p.kills / Math.max(1, p.deaths)).toFixed(2);

export const hs = (p: Pick<PlayerStats, "kills" | "headshots">) => `${Math.round((p.headshots / Math.max(1, p.kills)) * 100)}%`;

export const hours = (sec: number, lang = "en") =>
  sec >= 3600 ? `${(sec / 3600).toLocaleString(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h` : `${Math.round(sec / 60)} min`;
