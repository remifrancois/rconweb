import { caps, defineGame } from "./module.js";

/** The console accepts a command with or without `exec` (the driver adds it), so both forms are listed. */
const both = (commands: string[]) => commands.flatMap((c) => [c, `exec ${c}`]);

/** Battlefield 2. Python remote console on TCP 4711 (stock script or ModManager), GameSpy 3 status on UDP 29900. */
export const bf2 = defineGame({
  id: "bf2",
  name: "Battlefield 2",
  short: "BF2",
  family: "refractor",
  protocol: "bf2-tcp",
  query: "driver",
  defaultPort: 16567,
  queryPortOffset: 29900 - 16567,
  defaultRconPort: 4711,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, console: true, kick: true, ban: true, changeMap: true, maps: true, logs: true,
    quickActions: true,
  }),
  maps: [
    "dalian_plant", "daqing_oilfields", "dragon_valley", "fushe_pass", "greatwall", "gulf_of_oman", "highway_tampa", "kubra_dam", "mashtuur_city",
    "midnight_sun", "operation_blue_pearl", "operation_clean_sweep", "operationharvest", "operationroadrage", "operationsmokescreen", "road_to_jalalabad",
    "sharqi_peninsula", "songhua_stalemate", "strike_at_karkand", "taraba_quarry", "wake_island_2007", "zatar_wetlands",
  ],
  commands: [
    "users", "exec admin.listPlayers", "exec admin.kickPlayer", "exec admin.banPlayer", "exec admin.banPlayerKey", "exec admin.addAddressToBanList",
    "exec admin.addKeyToBanList", "exec admin.removeAddressFromBanList", "exec admin.removeKeyFromBanList", "exec admin.listBannedAddresses",
    "exec admin.listBannedKeys", "exec admin.clearBanList", "exec admin.currentLevel", "exec admin.nextLevel", "exec admin.runLevel", "exec admin.runNextLevel",
    "exec admin.restartMap", "exec mapList.list", "exec mapList.append", "exec mapList.insert", "exec mapList.remove", "exec mapList.clear", "exec mapList.load",
    "exec mapList.save", "exec mapList.mapCount", "exec mapList.currentMap", "exec game.sayAll", "exec sv.serverName", "exec sv.password",
    "exec sv.welcomeMessage", "exec sv.maxPlayers", "exec sv.timeLimit", "exec sv.scoreLimit", "exec sv.ticketRatio", "exec sv.roundsPerMap", "exec sv.spawnTime",
    "exec sv.startDelay", "exec sv.endDelay", "exec sv.numPlayersNeededToStart", "exec sv.soldierFriendlyFire", "exec sv.vehicleFriendlyFire",
    "exec sv.tkPunishEnabled", "exec sv.tkNumPunishToKick", "exec sv.votingEnabled", "exec sv.autoBalanceTeam", "exec sv.numReservedSlots",
    "bf2cc check", "bf2cc si", "bf2cc pl", "bf2cc serverchatbuffer",
  ],
  // Bans take seconds; the driver writes 0 as "perm". The stock console has no reason field.
  moderation: {
    kick: ["exec admin.kickPlayer {userid}"],
    ban: ["exec admin.banPlayer {userid} {banseconds}"],
    banip: ["exec admin.addAddressToBanList {ip} {banseconds}"],
  },
  say: 'exec game.sayAll "{message}"',
  quick: {
    // Not a stock command: the driver makes it "next map, then end the round".
    changelevel: ["exec admin.runLevel {map}"],
    restart: ["exec admin.restartMap"],
    say: ['exec game.sayAll "{message}"'],
  },
  adminCommands: [
    ...both([
      "quit", "exit", "run", "include", "alias", "var", "const", "if", "while", "sv.adminscript", "sv.configfile", "maplist.configfile", "admin.enableremoteconsole",
      "admin.enableremoteadmin", "game.disconnect",
    ]),
    // PunkBuster: scheduled commands, config files, its own remote access.
    ...both(["pb_sv_task", "pb_sv_load", "pb_sv_uconadd"]),
    // ModManager: "mm" loads modules and shows or changes the passwords, "iga" makes in-game admins.
    "login", "mm", "iga addadmin", "iga deladmin", "iga addcmd", "iga delcmd",
  ],
  hints: ["bf2"],
});
