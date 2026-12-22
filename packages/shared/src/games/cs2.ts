import { CS_TARGETS } from "./targets.js";
import { caps, defineGame } from "./module.js";

export const cs2 = defineGame({
  id: "cs2",
  name: "Counter-Strike 2",
  short: "CS2",
  family: "source2",
  protocol: "source-tcp",
  query: "a2s",
  defaultPort: 27015,
  appId: 730,
  join: "steam",
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true,
    console: true, logs: true, match: true, rank: true, bots: true, quickActions: true, presets: true,
    quickSettings: true, serverManager: true, tournamentLaunch: true,
  }),
  plugins: ["none", "cssharp", "sourcemod"],
  maps: [
    "de_dust2", "de_mirage", "de_inferno", "de_nuke", "de_ancient", "de_anubis", "de_vertigo",
    "de_overpass", "de_train", "de_italy", "cs_office", "cs_italy", "ar_baggage", "ar_shoots",
  ],
  commands: [
    "status", "status_json", "users", "maps *", "changelevel", "map", "ds_workshop_changelevel",
    "host_workshop_map", "host_workshop_collection", "host_workshop_map_count", "mapgroup",
    "mp_restartgame", "mp_warmup_start", "mp_warmup_end", "mp_warmuptime", "mp_warmup_pausetimer",
    "mp_pause_match", "mp_unpause_match", "mp_timeout_ct", "mp_timeout_t", "mp_maxrounds",
    "mp_overtime_enable", "mp_overtime_maxrounds", "mp_roundtime", "mp_roundtime_defuse",
    "mp_freezetime", "mp_buytime", "mp_buy_anywhere", "mp_c4timer", "mp_startmoney", "mp_maxmoney",
    "mp_friendlyfire", "mp_autoteambalance", "mp_limitteams", "mp_halftime", "mp_match_can_clinch",
    "mp_teamname_1", "mp_teamname_2", "mp_swapteams", "mp_scrambleteams", "mp_backup_restore_load_file",
    "mp_backup_round_file", "mp_respawn_on_death_ct", "mp_respawn_on_death_t", "game_type",
    "game_mode", "game_alias", "sv_cheats", "sv_password", "sv_alltalk", "sv_infinite_ammo",
    "sv_grenade_trajectory_prac_pipreview", "sv_showimpacts", "sv_hibernate_when_empty", "hostname",
    "say", "kickid", "kick", "banid", "listid", "writeid", "exec", "tv_enable", "tv_record",
    "tv_stoprecord", "tv_delay", "bot_add", "bot_add_ct", "bot_add_t", "bot_kick", "bot_kill",
    "bot_quota", "bot_quota_mode", "bot_difficulty", "bot_stop", "bot_freeze", "bot_place",
    "bot_dont_shoot", "css_plugins list", "css_kick", "css_ban", "css_unban", "css_mute",
    "css_unmute", "css_gag", "css_ungag", "css_silence", "css_map", "css_wsmap", "css_slay",
    "css_say", "css_who", "meta list", "meta version", "quit",
  ],
  moderation: {
    kick: ['kickid {userid} "{reason}"'],
    ban: ["banid {minutes} {userid}", "kickid {userid}", "writeid"],
  },
  groupTargets: CS_TARGETS,
  hints: [],
});
