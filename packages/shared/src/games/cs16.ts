import { CS_TARGETS } from "./targets.js";
import { caps, defineGame } from "./module.js";

export const cs16 = defineGame({
  id: "cs16",
  name: "Counter-Strike 1.6",
  short: "CS 1.6",
  family: "goldsrc",
  protocol: "goldsrc-udp",
  query: "a2s-goldsrc",
  defaultPort: 27015,
  appId: 10,
  join: "steam",
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true,
    console: true, logs: true, match: true, rank: true, bots: true, quickActions: true, presets: true,
    quickSettings: true, serverManager: true, tournamentLaunch: true,
  }),
  plugins: ["none", "amxmodx"],
  maps: [
    "de_dust2", "de_inferno", "de_nuke", "de_train", "de_aztec", "de_cbble", "de_prodigy",
    "de_dust", "de_cpl_mill", "de_tuscan", "de_season", "cs_office",
    "cs_italy", "cs_assault", "cs_militia", "cs_estate", "cs_siege", "aim_map", "fy_iceworld",
  ],
  commands: [
    "status", "users", "maps *", "changelevel", "restart", "sv_restart", "sv_restartround",
    "mp_timelimit", "mp_maxrounds", "mp_winlimit", "mp_roundtime", "mp_freezetime", "mp_buytime",
    "mp_c4timer", "mp_startmoney", "mp_friendlyfire", "mp_autoteambalance", "mp_limitteams",
    "mp_footsteps", "mp_flashlight", "mp_forcecamera", "mp_forcechasecam", "mp_tkpunish",
    "mp_autokick", "sv_gravity", "sv_cheats", "sv_password", "sv_alltalk", "sv_maxspeed",
    "hostname", "say", "kick", "banid", "removeid", "listid", "writeid", "addip", "removeip",
    "listip", "writeip", "exec", "log", "pausable", "pause", "sv_contact",
    "bot_add", "bot_add_ct", "bot_add_t", "bot_kick", "bot_quota", "bot_difficulty",
    "bot_join_after_player", "bot_knives_only", "bot_pistols_only", "bot_all_weapons",
    "amx_kick", "amx_ban", "amx_banip", "amx_unban", "amx_map", "amx_slay", "amx_slap",
    "amx_who", "amx_cvar", "amx_say", "amx_psay", "amx_gag", "amx_ungag", "amx_plugins",
    "meta list", "meta version", "quit",
  ],
  moderation: {
    kick: ['kick #{userid} "{reason}"'],
    ban: ["banid {minutes} #{userid} kick", "writeid"],
    banip: ["addip {minutes} {ip}", "writeip"],
  },
  groupTargets: CS_TARGETS,
  hints: [],
});
