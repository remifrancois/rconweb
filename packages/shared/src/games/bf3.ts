import { caps, defineGame } from "./module.js";

/** Battlefield 3. To choose the game mode of a map in the console: panel.changeMap MP_001/RushLarge0. */
export const bf3 = defineGame({
  id: "bf3",
  name: "Battlefield 3",
  short: "BF3",
  family: "frostbite",
  protocol: "frostbite-tcp",
  query: "driver",
  defaultPort: 25200,
  defaultRconPort: 47200,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true,
    console: true, logs: true, quickActions: true,
  }),
  maps: [
    "MP_001", "MP_003", "MP_007", "MP_011", "MP_012", "MP_013", "MP_017", "MP_018", "MP_Subway", "XP1_001", "XP1_002",
    "XP1_003", "XP1_004", "XP2_Factory", "XP2_Office", "XP2_Palace", "XP2_Skybar", "XP3_Desert", "XP3_Alborz",
    "XP3_Shield", "XP3_Valley", "XP4_Quake", "XP4_FD", "XP4_Parl", "XP4_Rubble", "XP5_001", "XP5_002", "XP5_003",
    "XP5_004",
  ],
  // panel.* are the panel's own, see apps/server/src/protocols/engines/frostbite.ts.
  commands: [
    "panel.changeMap", "panel.ban guid", "panel.ban name", "panel.ban ip", "version", "listPlayers", "admin.password",
    "admin.help", "player.idleDuration", "player.isAlive", "player.ping", "squad.listActive", "squad.listPlayers",
    "squad.private", "squad.leader", "punkBuster.isActive", "punkBuster.activate", "punkBuster.pb_sv_command",
    "serverInfo", "admin.effectiveMaxPlayers", "admin.say", "admin.yell", "admin.kickPlayer", "admin.listPlayers",
    "admin.movePlayer", "admin.killPlayer", "reservedSlotsList.load", "reservedSlotsList.save",
    "reservedSlotsList.add", "reservedSlotsList.remove", "reservedSlotsList.clear", "reservedSlotsList.list",
    "reservedSlotsList.aggressiveJoin", "banList.load", "banList.save", "banList.add", "banList.remove",
    "banList.clear", "banList.list", "mapList.load", "mapList.save", "mapList.add", "mapList.remove", "mapList.clear",
    "mapList.list", "mapList.setNextMapIndex", "mapList.getMapIndices", "mapList.getRounds", "mapList.runNextRound",
    "mapList.restartRound", "mapList.endRound", "mapList.availableMaps", "vars.ranked", "vars.serverName",
    "vars.gamePassword", "vars.autoBalance", "vars.friendlyFire", "vars.maxPlayers", "vars.serverDescription",
    "vars.serverMessage", "vars.killCam", "vars.miniMap", "vars.hud", "vars.crossHair", "vars.3dSpotting",
    "vars.miniMapSpotting", "vars.nameTag", "vars.3pCam", "vars.regenerateHealth", "vars.teamKillCountForKick",
    "vars.teamKillValueForKick", "vars.teamKillValueIncrease", "vars.teamKillValueDecreasePerSecond",
    "vars.teamKillKickForBan", "vars.idleTimeout", "vars.idleBanRounds", "vars.roundStartPlayerCount",
    "vars.roundRestartPlayerCount", "vars.roundLockdownCountdown", "vars.vehicleSpawnAllowed",
    "vars.vehicleSpawnDelay", "vars.soldierHealth", "vars.playerRespawnTime", "vars.playerManDownTime",
    "vars.bulletDamage", "vars.gameModeCounter", "vars.onlySquadLeaderSpawn", "vars.unlockMode", "vars.premiumStatus",
    "vars.gunMasterWeaponsPreset", "admin.shutDown",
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
    restart: ["mapList.restartRound"],
    say: ['admin.say "{message}" all'],
    password: ['vars.gamePassword "{password}"'],
    shutdown: ["admin.shutDown"],
  },
  adminCommands: [
    "admin.password", "admin.shutdown", "punkbuster.pb_sv_command", "gameadmin.add", "gameadmin.remove",
    "gameadmin.clear", "gameadmin.load", "gameadmin.save",
  ],
  hints: ["frostbite"],
});
