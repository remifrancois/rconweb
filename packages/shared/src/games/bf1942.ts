import { caps, defineGame } from "./module.js";

/** Battlefield 1942. Remote console on TCP 4711, GameSpy status on its own UDP port (23000 for a server on 14567). */
export const bf1942 = defineGame({
  id: "bf1942",
  name: "Battlefield 1942",
  short: "BF1942",
  family: "refractor",
  protocol: "bf1942-tcp",
  query: "driver",
  defaultPort: 14567,
  queryPortOffset: 23000 - 14567,
  defaultRconPort: 4711,
  rconUser: "admin",
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, console: true, kick: true, ban: true, changeMap: true, maps: true, logs: true,
    quickActions: true,
  }),
  maps: [
    "aberdeen", "battle_of_britain", "battle_of_the_bulge", "battleaxe", "berlin", "bocage", "coral_sea", "el_alamein", "gazala", "guadalcanal",
    "invasion_of_the_philippines", "iwo_jima", "kharkov", "kursk", "liberation_of_caen", "market_garden", "midway", "omaha_beach", "stalingrad", "tobruk", "wake",
  ],
  commands: [
    "game.listPlayers", "game.listMaps", "game.sayAll", "game.showVersion", "game.serverName", "game.serverPassword", "game.setServerWelcomeMessage",
    "game.serverMaxPlayers", "game.saveServerSettings", "admin.changeMap", "admin.setNextLevel", "admin.runNextLevel", "admin.restartMap", "admin.kickPlayer",
    "admin.banPlayer", "admin.banPlayerKey", "admin.addAddressToBanList", "admin.addKeyToBanList", "admin.removeAddressFromBanList",
    "admin.removeKeyFromBanList", "admin.listBannedAddresses", "admin.listBannedKeys", "admin.clearBanList", "admin.serverMessage", "admin.toggleGamePause",
    "admin.timeLimit", "admin.scoreLimit", "admin.setNrOfRounds", "admin.setTicketRatio", "admin.spawnWaveTime", "admin.soldierFFRatio",
    "admin.vehicleFFRatio", "admin.TKPunishMode", "admin.nrOfTKToKick", "admin.autoBalanceTeam", "admin.externalViews", "admin.allowNoseCam",
    "admin.enableMapVote", "admin.enableKickPlayerVote",
  ],
  // Bans take seconds; the driver writes 0 as "perm". There is no reason field.
  moderation: {
    kick: ["admin.kickPlayer {userid}"],
    ban: ["admin.banPlayer {userid} {banseconds}"],
    banip: ["admin.addAddressToBanList {ip} {banseconds}"],
  },
  say: 'game.sayAll "{message}"',
  quick: {
    // The driver adds the game mode and the mod.
    changelevel: ["admin.changeMap {map}"],
    restart: ["admin.restartMap"],
    say: ['game.sayAll "{message}"'],
  },
  adminCommands: [
    "admin.enableremoteconsole", "admin.disableremoteconsole", "admin.enableremoteadmin", "admin.disableremoteadmin", "admin.execremotecommand",
    "game.restartserver", "game.restartbf1942exe", "game.exitatrestart", "game.disconnect", "game.startserver", "game.hostserver", "game.addmodpath",
    "game.settingspath", "game.setprofile", "run", "include", "console.run", "console.workingpath", "unalias", "var", "const", "if", "while",
    // PunkBuster: scheduled commands, config files, its own remote access.
    "pb_sv_task", "pb_sv_load", "pb_sv_uconadd",
  ],
  hints: ["bf1942"],
});
