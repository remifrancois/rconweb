import { CS_TARGETS } from "./targets.js";
import { caps, defineGame } from "./module.js";

export const css = defineGame({
  id: "css",
  name: "Counter-Strike: Source",
  short: "CSS",
  family: "source",
  protocol: "source-tcp",
  query: "a2s",
  defaultPort: 27015,
  appId: 240,
  join: "steam",
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true,
    console: true, logs: true, match: true, rank: true, bots: true, quickActions: true, presets: true,
    quickSettings: true, serverManager: true, tournamentLaunch: true,
  }),
  plugins: ["none", "sourcemod"],
  maps: [
    "de_dust2", "de_inferno", "de_nuke", "de_train", "de_aztec", "de_cbble", "de_piranesi",
    "de_prodigy", "de_chateau", "de_port", "de_tides", "de_dust", "cs_office", "cs_italy",
    "cs_assault", "cs_compound", "cs_havana", "cs_militia",
  ],
  commands: [
    "status", "users", "maps *", "changelevel", "mp_restartgame", "mp_timelimit", "mp_maxrounds",
    "mp_winlimit", "mp_roundtime", "mp_freezetime", "mp_buytime", "mp_c4timer", "mp_startmoney",
    "mp_friendlyfire", "mp_autoteambalance", "mp_limitteams", "mp_forcecamera", "mp_allowspectators",
    "sv_gravity", "sv_cheats", "sv_password", "sv_alltalk", "sv_pausable", "sv_lan", "hostname",
    "say", "kick", "kickid", "banid", "removeid", "listid", "writeid", "addip", "removeip",
    "listip", "writeip", "exec", "log", "pause", "unpause",
    "bot_add", "bot_add_ct", "bot_add_t", "bot_kick", "bot_kill", "bot_quota", "bot_quota_mode",
    "bot_difficulty", "bot_join_after_player", "bot_knives_only", "bot_pistols_only", "bot_stop",
    "sm_kick", "sm_ban", "sm_unban", "sm_banip", "sm_addban", "sm_map", "sm_slay", "sm_slap",
    "sm_who", "sm_cvar", "sm_say", "sm_csay", "sm_psay", "sm_mute", "sm_unmute", "sm_gag",
    "sm_ungag", "sm_silence", "sm_unsilence", "sm plugins list", "meta list", "meta version",
    "quit",
  ],
  moderation: {
    kick: ['kickid {userid} "{reason}"'],
    ban: ["banid {minutes} {userid} kick", "writeid"],
    banip: ["addip {minutes} {ip}", "writeip"],
  },
  groupTargets: CS_TARGETS,
  hints: [],
});
