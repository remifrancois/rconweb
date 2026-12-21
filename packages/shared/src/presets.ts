import type { GameId } from "./types.js";

/**
 * Built-in config presets. Each one is a list of console lines per game.
 * Lines starting with // are comments. Users can copy a built-in preset into an editable one.
 */
export type PresetKind = "match" | "practice" | "fun" | "custom";

export interface BuiltinPreset {
  id: string;
  name: string;
  description: string;
  kind: PresetKind;
  /** Players that must type !ready before a match using this preset goes live. */
  players?: number;
  /** Suggested maps for this mode. */
  maps?: Partial<Record<GameId, string[]>>;
  lines: Partial<Record<GameId, string[]>>;
}

const CS2_COMMON_MATCH = [
  "mp_autoteambalance 0",
  "mp_limitteams 0",
  "mp_friendlyfire 1",
  "mp_autokick 0",
  "sv_allow_votes 0",
  "sv_alltalk 0",
  "sv_deadtalk 1",
  "sv_talk_enemy_dead 0",
  "mp_spectators_max 2",
  "bot_quota 0",
  "bot_kick",
  "tv_delay 90",
];

export const BUILTIN_PRESETS: BuiltinPreset[] = [
  {
    id: "5v5",
    name: "5v5 competitive",
    description: "Classic war/scrim. CS2: MR12 with overtime. CSS and 1.6: MR15, LO3.",
    kind: "match",
    players: 10,
    maps: {
      cs2: ["de_dust2", "de_mirage", "de_inferno", "de_nuke", "de_ancient", "de_anubis", "de_train"],
      css: ["de_dust2", "de_inferno", "de_nuke", "de_train", "de_tuscan", "de_cbble"],
      cs16: ["de_dust2", "de_inferno", "de_nuke", "de_train", "de_tuscan", "de_cpl_mill"],
    },
    lines: {
      cs2: [
        "game_type 0",
        "game_mode 1",
        ...CS2_COMMON_MATCH,
        "mp_maxrounds 24",
        "mp_overtime_enable 1",
        "mp_overtime_maxrounds 6",
        "mp_overtime_startmoney 12500",
        "mp_halftime 1",
        "mp_match_can_clinch 1",
        "mp_roundtime 1.92",
        "mp_roundtime_defuse 1.92",
        "mp_freezetime 15",
        "mp_buytime 20",
        "mp_c4timer 40",
        "mp_startmoney 800",
        "mp_maxmoney 16000",
        "mp_team_timeout_max 4",
        "mp_team_timeout_time 30",
        "mp_give_player_c4 1",
        "mp_free_armor 0",
        "mp_respawn_on_death_ct 0",
        "mp_respawn_on_death_t 0",
        "sv_cheats 0",
      ],
      css: [
        "mp_timelimit 0",
        "mp_maxrounds 30",
        "mp_winlimit 16",
        "mp_roundtime 1.75",
        "mp_freezetime 6",
        "mp_buytime 0.25",
        "mp_c4timer 35",
        "mp_startmoney 800",
        "mp_friendlyfire 1",
        "mp_autoteambalance 0",
        "mp_limitteams 0",
        "mp_autokick 0",
        "mp_tkpunish 0",
        "mp_forcecamera 1",
        "mp_fadetoblack 0",
        "mp_flashlight 1",
        "mp_footsteps 1",
        "sv_alltalk 0",
        "sv_pausable 1",
        "sv_cheats 0",
        "sv_gravity 800",
        "sv_maxspeed 320",
        "bot_quota 0",
        "bot_kick",
      ],
      cs16: [
        "mp_timelimit 0",
        "mp_maxrounds 30",
        "mp_winlimit 16",
        "mp_roundtime 1.75",
        "mp_freezetime 15",
        "mp_buytime 0.25",
        "mp_c4timer 35",
        "mp_startmoney 800",
        "mp_friendlyfire 1",
        "mp_autoteambalance 0",
        "mp_limitteams 0",
        "mp_autokick 0",
        "mp_tkpunish 0",
        "mp_forcecamera 2",
        "mp_forcechasecam 2",
        "mp_flashlight 1",
        "mp_footsteps 1",
        "sv_alltalk 0",
        "pausable 1",
        "sv_cheats 0",
        "sv_gravity 800",
        "sv_maxspeed 320",
        "bot_quota 0",
        "bot_kick",
      ],
    },
  },
  {
    id: "2v2",
    name: "2v2 wingman",
    description: "CS2 Wingman rules (MR8). Use a wingman map.",
    kind: "match",
    players: 4,
    maps: { cs2: ["de_inferno", "de_nuke", "de_vertigo", "de_overpass", "de_shortdust"] },
    lines: {
      cs2: [
        "game_type 0",
        "game_mode 2",
        ...CS2_COMMON_MATCH,
        "mp_maxrounds 16",
        "mp_overtime_enable 1",
        "mp_overtime_maxrounds 4",
        "mp_halftime 1",
        "mp_match_can_clinch 1",
        "mp_roundtime 1.5",
        "mp_roundtime_defuse 1.5",
        "mp_freezetime 10",
        "mp_buytime 15",
        "mp_c4timer 40",
        "mp_startmoney 800",
        "mp_maxmoney 8000",
      ],
    },
  },
  {
    id: "1v1",
    name: "1v1 aim duel",
    description: "Short rounds, full money, no bomb. Best on aim_ maps.",
    kind: "match",
    players: 2,
    maps: { cs2: ["aim_redline", "de_dust2"], css: ["aim_map", "aim_ag_texture2"], cs16: ["aim_map", "fy_iceworld", "aim_ak-colt"] },
    lines: {
      cs2: [
        "game_type 0",
        "game_mode 1",
        ...CS2_COMMON_MATCH,
        "mp_maxrounds 30",
        "mp_match_can_clinch 1",
        "mp_halftime 0",
        "mp_overtime_enable 0",
        "mp_freezetime 0",
        "mp_roundtime 1.5",
        "mp_roundtime_defuse 1.5",
        "mp_buy_anywhere 1",
        "mp_buytime 9999",
        "mp_startmoney 16000",
        "mp_maxmoney 16000",
        "mp_afterroundmoney 16000",
        "mp_free_armor 2",
        "mp_give_player_c4 0",
        "mp_friendlyfire 0",
      ],
      css: [
        "mp_timelimit 0",
        "mp_maxrounds 30",
        "mp_winlimit 16",
        "mp_freezetime 0",
        "mp_roundtime 1.5",
        "mp_buytime 1",
        "mp_startmoney 16000",
        "mp_friendlyfire 0",
        "mp_autoteambalance 0",
        "mp_limitteams 0",
        "sv_pausable 1",
        "bot_quota 0",
        "bot_kick",
      ],
      cs16: [
        "mp_timelimit 0",
        "mp_maxrounds 30",
        "mp_winlimit 16",
        "mp_freezetime 0",
        "mp_roundtime 1.5",
        "mp_buytime 1",
        "mp_startmoney 16000",
        "mp_friendlyfire 0",
        "mp_autoteambalance 0",
        "mp_limitteams 0",
        "pausable 1",
        "bot_quota 0",
        "bot_kick",
      ],
    },
  },
  {
    id: "practice",
    name: "Practice / nades",
    description: "Cheats on, infinite money and time, respawn. For smokes, flashes and executes.",
    kind: "practice",
    lines: {
      cs2: [
        "sv_cheats 1",
        "bot_kick",
        "bot_quota 0",
        "mp_warmup_end",
        "mp_limitteams 0",
        "mp_autoteambalance 0",
        "mp_freezetime 0",
        "mp_roundtime 60",
        "mp_roundtime_defuse 60",
        "mp_buy_anywhere 1",
        "mp_buytime 9999",
        "mp_startmoney 60000",
        "mp_maxmoney 60000",
        "mp_respawn_on_death_ct 1",
        "mp_respawn_on_death_t 1",
        "sv_infinite_ammo 1",
        "ammo_grenade_limit_total 5",
        "sv_grenade_trajectory_prac_pipreview 1",
        "sv_showimpacts 1",
        "mp_restartgame 1",
      ],
      css: [
        "sv_cheats 1",
        "bot_kick",
        "mp_limitteams 0",
        "mp_autoteambalance 0",
        "mp_freezetime 0",
        "mp_roundtime 9",
        "mp_buytime 60",
        "mp_startmoney 16000",
        "mp_restartgame 1",
      ],
      cs16: [
        "sv_cheats 1",
        "bot_kick",
        "mp_limitteams 0",
        "mp_autoteambalance 0",
        "mp_freezetime 0",
        "mp_roundtime 9",
        "mp_buytime 60",
        "mp_startmoney 16000",
        "sv_restart 1",
      ],
    },
  },
  {
    id: "deathmatch",
    name: "Deathmatch warmup",
    description: "CS2 deathmatch for warming up before a match.",
    kind: "fun",
    lines: {
      cs2: ["game_type 1", "game_mode 2", "mp_teammates_are_enemies 1", "mp_timelimit 10", "mp_restartgame 1"],
    },
  },
  {
    id: "bots",
    name: "Bot training",
    description: "Fill the server with hard bots that join your opponents' side.",
    kind: "practice",
    lines: {
      cs2: ["bot_quota_mode fill", "bot_quota 9", "bot_difficulty 3", "bot_join_after_player 0", "mp_autoteambalance 1", "mp_limitteams 1", "mp_restartgame 1"],
      css: ["bot_quota_mode fill", "bot_quota 9", "bot_difficulty 3", "bot_join_after_player 0", "mp_autoteambalance 1", "mp_limitteams 1", "mp_restartgame 1"],
      cs16: ["bot_quota 9", "bot_difficulty 3", "bot_join_after_player 0", "mp_autoteambalance 1", "mp_limitteams 1", "sv_restart 1"],
    },
  },
];

/** CS2 knife round: knives only, no money, no bomb. Restored by the live preset afterwards. */
export const CS2_KNIFE_LINES = [
  "mp_ct_default_secondary \"\"",
  "mp_t_default_secondary \"\"",
  "mp_give_player_c4 0",
  "mp_free_armor 1",
  "mp_buytime 0",
  "mp_startmoney 0",
  "mp_maxmoney 0",
  "mp_roundtime 1.92",
  "mp_roundtime_defuse 1.92",
  "mp_halftime 0",
];

export const CS2_KNIFE_RESTORE = [
  "mp_ct_default_secondary weapon_hkp2000",
  "mp_t_default_secondary weapon_glock",
  "mp_halftime 1",
];

/** Removes a // comment that is outside double quotes. */
function stripComment(line: string): string {
  let inQuotes = false;
  for (let i = 0; i < line.length - 1; i++) {
    const c = line[i];
    if (c === '"') inQuotes = !inQuotes;
    else if (!inQuotes && c === "/" && line[i + 1] === "/") return line.slice(0, i);
  }
  return line;
}

/** Strips comments and blank lines from a preset body. */
export function presetCommands(body: string | string[]): string[] {
  const lines = Array.isArray(body) ? body : body.split(/\r?\n/);
  return lines.map((l) => stripComment(l).trim()).filter((l) => l.length > 0);
}
