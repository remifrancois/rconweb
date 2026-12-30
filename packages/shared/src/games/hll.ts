import { caps, defineGame } from "./module.js";

/**
 * Hell Let Loose (RCON v2). The protocol has no command lines: the driver defines the console syntax used here
 * (apps/server/src/protocols/engines/hll-console.ts, `help` in the console). Player ids are SteamID64, or 32
 * hexadecimal digits for the other platforms. Bans count in hours, 0 = permanent.
 */
export const hll = defineGame({
  id: "hll",
  name: "Hell Let Loose",
  short: "HLL",
  family: "hll",
  protocol: "hll-tcp",
  query: "driver",
  defaultPort: 7777,
  defaultRconPort: 7779,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true,
    console: true, logs: true, quickActions: true,
  }),
  // The panel asks the server for its own list; this one is for when it can't.
  maps: [
    "carentan_warfare", "carentan_warfare_night", "carentan_offensive_us", "carentan_offensive_ger",
    "driel_warfare", "driel_warfare_night", "driel_offensive_us", "driel_offensive_ger",
    "elalamein_warfare", "elalamein_warfare_night", "elalamein_offensive_CW", "elalamein_offensive_ger",
    "elsenbornridge_warfare_day", "elsenbornridge_warfare_night", "elsenbornridge_offensiveUS_day", "elsenbornridge_offensiveger_day",
    "foy_warfare", "foy_warfare_night", "foy_offensive_us", "foy_offensive_ger",
    "hill400_warfare", "hill400_offensive_US", "hill400_offensive_ger",
    "hurtgenforest_warfare_V2", "hurtgenforest_warfare_V2_night", "hurtgenforest_offensive_US", "hurtgenforest_offensive_ger",
    "junobeach_warfare_day", "junobeach_warfare_night", "junobeach_offensivecan_day", "junobeach_offensiveger_day",
    "kharkov_warfare", "kharkov_warfare_night", "kharkov_offensive_rus", "kharkov_offensive_ger",
    "kursk_warfare", "kursk_warfare_night", "kursk_offensive_rus", "kursk_offensive_ger",
    "mortain_warfare_day", "mortain_warfare_dusk", "mortain_offensiveUS_day", "mortain_offensiveger_day",
    "omahabeach_warfare", "omahabeach_warfare_night", "omahabeach_offensive_us", "omahabeach_offensive_ger",
    "PHL_L_1944_Warfare", "PHL_L_1944_Warfare_Night", "PHL_L_1944_OffensiveUS", "PHL_L_1944_OffensiveGER",
    "REM_L_1945_Warfare", "REM_L_1945_WarfareNight", "REM_L_1945_OffensiveUS", "REM_L_1945_OffensiveGER",
    "smolensk_warfare_day", "smolensk_warfare_night", "smolensk_offensiveRus_day", "smolensk_offensiveGer_Day",
    "STA_L_1942_Warfare", "STA_L_1942_Warfare_Night", "STA_L_1942_OffensiveRUS", "STA_L_1942_OffensiveGER",
    "stmariedumont_warfare", "stmariedumont_warfare_night", "stmariedumont_off_us", "stmariedumont_off_ger",
    "stmereeglise_warfare", "stmereeglise_warfare_night", "stmereeglise_offensive_us", "stmereeglise_offensive_ger",
    "tobruk_warfare_day", "tobruk_warfare_dusk", "tobruk_offensivebritish_day", "tobruk_offensiveger_day",
    "utahbeach_warfare", "utahbeach_warfare_night", "utahbeach_offensive_us", "utahbeach_offensive_ger",
  ],
  commands: [
    "help", "status", "players", "maps", "rotation", "bans", "map", "say", "broadcast", "message", "kick", "punish", "ban", "unban",
    "GetServerInformation Name=session", "GetServerInformation Name=serverconfig", "GetServerInformation Name=mapsequence",
    "GetServerInformation Name=vipplayers", "GetServerInformation Name=bannedwords", "GetAdminLog LogBackTrackTime=600",
    "GetAdminGroups", "GetAdminUsers", "GetDisplayableCommands", "AddMapToRotation MapName= Index=", "RemoveMapFromRotation Index=",
    "AddMapToSequence MapName= Index=", "RemoveMapFromSequence Index=", "MoveMapInSequence CurrentIndex= NewIndex=",
    "SetMapShuffleEnabled Enable=", "SetWelcomeMessage Message=", "ForceTeamSwitch PlayerId= ForceMode=1",
    "RemovePlayerFromPlatoon PlayerId= Reason=", "AddVip PlayerId= Comment=", "RemoveVip PlayerId=", "SetVipSlotCount VipSlotCount=",
    "SetMaxQueuedPlayers MaxQueuedPlayers=", "SetIdleKickDuration IdleTimeoutMinutes=", "SetHighPingThreshold HighPingThresholdMs=",
    "SetTeamSwitchCooldown TeamSwitchTimer=", "SetAutoBalanceEnabled Enable=", "SetAutoBalanceThreshold AutoBalanceThreshold=",
    "SetVoteKickEnabled Enable=", "SetMatchTimer GameMode= MatchLength=", "SetWarmupTimer GameMode= WarmupLength=",
    "AddBannedWords BannedWords=", "RemoveBannedWords BannedWords=",
  ],
  say: 'say "{message}"',
  quick: { changelevel: ["map {map}"], say: ['say "{message}"'] },
  moderation: {
    kick: ['kick {guid} "{reason}"'],
    ban: ['ban {guid} {banhours} "{reason}"'],
    slay: ['punish {guid} "{reason}"'],
    psay: ['message {guid} "{message}"'],
  },
  adminCommands: ["addadmin", "removeadmin"],
  hints: ["hll"],
});
