import { QUICK_CVARS, type GameId } from "@rcon/shared";

const DEFAULTS: Record<string, string> = {
  mp_startmoney: "800", mp_maxmoney: "16000", mp_afterroundmoney: "0", mp_buytime: "20", mp_buy_anywhere: "0",
  mp_roundtime: "1.92", mp_freezetime: "15", mp_c4timer: "40", mp_maxrounds: "24", mp_timelimit: "0", mp_winlimit: "0",
  sv_gravity: "800", sv_maxspeed: "320", sv_airaccelerate: "12", sv_accelerate: "5.5", sv_friction: "5.2",
  mp_friendlyfire: "1", mp_autoteambalance: "0", mp_limitteams: "0", sv_alltalk: "0", sv_cheats: "0", mp_footsteps: "1",
  mp_flashlight: "1", sv_infinite_ammo: "0", mp_respawn_on_death_ct: "0", mp_respawn_on_death_t: "0", bot_quota: "0", bot_difficulty: "2",
};

/**
 * Remembers cvars set over RCON and answers queries in the engine's own format, for fake servers.
 * Returns the reply for a (possibly ";"-batched) command, or undefined when nothing matched.
 */
export function fakeCvars(game: GameId) {
  const known = new Set(QUICK_CVARS.filter((c) => c.games.includes(game)).map((c) => c.name));
  const values = new Map(Object.entries(DEFAULTS).filter(([k]) => known.has(k)));
  const show = (k: string, v: string) =>
    game === "cs16" ? `"${k}" is "${v}"` : game === "css" ? `"${k}" = "${v}" ( def. "${DEFAULTS[k]}" )` : `${k} = ${v}`;
  return (raw: string): string | undefined => {
    const out: string[] = [];
    let matched = false;
    for (const part of raw.split(/;\s*/)) {
      const m = /^([a-z_]\w*)(?:\s+"?([^"\s]+)"?)?$/.exec(part.trim());
      if (!m || !known.has(m[1]!)) continue;
      matched = true;
      if (m[2] !== undefined) values.set(m[1]!, m[2]);
      else out.push(show(m[1]!, values.get(m[1]!) ?? "0"));
    }
    return matched ? (out.length ? `${out.join("\n")}\n` : "") : undefined;
  };
}
