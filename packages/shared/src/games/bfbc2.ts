import { caps, defineGame } from "./module.js";

/**
 * Battlefield: Bad Company 2. A level code carries its game mode (cq, r/gr, sr, sdm), and only the levels of the
 * server's current playlist can be loaded.
 */
export const bfbc2 = defineGame({
  id: "bfbc2",
  name: "Battlefield: Bad Company 2",
  short: "BFBC2",
  family: "frostbite",
  protocol: "frostbite-tcp",
  query: "driver",
  defaultPort: 19567,
  defaultRconPort: 48888,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true,
    console: true, logs: true, quickActions: true,
  }),
  maps: [
    "levels/mp_001", "levels/mp_003", "levels/mp_005", "levels/mp_006cq", "levels/mp_007", "levels/mp_008cq",
    "levels/mp_009cq", "levels/mp_012cq", "levels/bc1_oasis_cq", "levels/bc1_harvest_day_cq", "levels/mp_sp_005cq",
    "levels/mp_002", "levels/mp_004", "levels/mp_005gr", "levels/mp_006", "levels/mp_007gr", "levels/mp_008",
    "levels/mp_009gr", "levels/mp_012gr", "levels/bc1_oasis_gr", "levels/bc1_harvest_day_gr", "levels/mp_sp_002gr",
    "levels/mp_001sr", "levels/mp_002sr", "levels/mp_003sr", "levels/mp_005sr", "levels/mp_009sr", "levels/mp_012sr",
    "levels/bc1_oasis_sr", "levels/bc1_harvest_day_sr", "levels/mp_sp_002sr", "levels/mp_001sdm", "levels/mp_004sdm",
    "levels/mp_006sdm", "levels/mp_007sdm", "levels/mp_008sdm", "levels/mp_009sdm", "levels/bc1_oasis_sdm",
    "levels/bc1_harvest_day_sdm", "levels/mp_sp_002sdm", "levels/mp_sp_005sdm", "levels/nam_mp_002cq",
    "levels/nam_mp_003cq", "levels/nam_mp_005cq", "levels/nam_mp_006cq", "levels/nam_mp_002r", "levels/nam_mp_003r",
    "levels/nam_mp_005r", "levels/nam_mp_006r", "levels/nam_mp_002sr", "levels/nam_mp_003sr", "levels/nam_mp_005sr",
    "levels/nam_mp_006sr", "levels/nam_mp_002sdm", "levels/nam_mp_003sdm", "levels/nam_mp_005sdm",
    "levels/nam_mp_006sdm", "levels/nam_mp_007cq", "levels/nam_mp_007r", "levels/nam_mp_007sr",
    "levels/nam_mp_007sdm",
  ],
  // panel.* are the panel's own, see apps/server/src/protocols/engines/frostbite.ts.
  commands: [
    "panel.changeMap", "panel.ban guid", "panel.ban name", "panel.ban ip", "version", "listPlayers", "help",
    "admin.runScript", "punkBuster.pb_sv_command", "serverInfo", "admin.yell", "admin.say", "admin.runNextRound",
    "admin.restartRound", "admin.endRound", "admin.runNextLevel", "admin.restartMap", "admin.currentLevel",
    "mapList.nextLevelIndex", "admin.supportedMaps", "admin.setPlaylist", "admin.getPlaylist", "admin.getPlaylists",
    "admin.kickPlayer", "admin.listPlayers", "admin.movePlayer", "admin.killPlayer", "vars.textChatModerationMode",
    "vars.textChatSpamTriggerCount", "vars.textChatSpamDetectionTime", "vars.textChatSpamCoolDownTime",
    "textChatModerationList.load", "textChatModerationList.save", "textChatModerationList.add",
    "textChatModerationList.remove", "textChatModerationList.clear", "textChatModerationList.list", "banList.load",
    "banList.save", "banList.add", "banList.remove", "banList.clear", "banList.list", "reservedSlots.load",
    "reservedSlots.save", "reservedSlots.addPlayer", "reservedSlots.removePlayer", "reservedSlots.clear",
    "reservedSlots.list", "mapList.load", "mapList.save", "mapList.list", "mapList.clear", "mapList.remove",
    "mapList.append", "mapList.insert", "vars.serverName", "vars.adminPassword", "vars.gamePassword",
    "vars.punkBuster", "vars.hardCore", "vars.ranked", "vars.rankLimit", "vars.teamBalance", "vars.friendlyFire",
    "vars.currentPlayerLimit", "vars.maxPlayerLimit", "vars.playerLimit", "vars.bannerUrl", "vars.serverDescription",
    "vars.killCam", "vars.miniMap", "vars.crossHair", "vars.3dSpotting", "vars.miniMapSpotting",
    "vars.thirdPersonVehicleCameras", "vars.teamKillCountForKick", "vars.teamKillValueForKick",
    "vars.teamKillValueIncrease", "vars.teamKillValueDecreasePerSecond", "vars.idleTimeout", "vars.profanityFilter",
    "levelVars.set", "levelVars.get", "levelVars.evaluate", "levelVars.clear", "levelVars.list",
  ],
  moderation: {
    kick: ['admin.kickPlayer "{name}" "{reason}"'],
    ban: ['panel.ban guid {guid} {minutes} "{reason}"', "banList.save"],
    slay: ['admin.killPlayer "{name}"'],
    psay: ['admin.say "{message}" player "{name}"'],
  },
  say: 'admin.say "{message}" all',
  quick: {
    changelevel: ["panel.changeMap {map}"],
    restart: ["admin.restartRound"],
    say: ['admin.say "{message}" all'],
    password: ['vars.gamePassword "{password}"'],
  },
  adminCommands: [
    "vars.adminpassword", "admin.runscript", "punkbuster.pb_sv_command",
  ],
  hints: ["frostbite"],
});
