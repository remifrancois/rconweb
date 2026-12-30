import { caps, defineGame } from "./module.js";

/** Commands Doom 3 and Quake 4 keep for admins. The two games share their engine. */
export const IDTECH4_ADMIN_COMMANDS = [
  "exec", "execmachinespec", "reloadengine", "writeconfig", "error", "crash", "freeze", "gameerror", "disconnect", "connect", "reconnect",
  "map", "devmap", "script", "reloadscript", "g_mapcycle", "rcon", "cvar_restart",
  // Prints or changes the admin password.
  "net_serverremoteconsolepassword", "net_clientremoteconsolepassword", "listcvars",
  "set net_serverremoteconsolepassword", "seta net_serverremoteconsolepassword", "sets net_serverremoteconsolepassword", "setu net_serverremoteconsolepassword", "sett net_serverremoteconsolepassword",
  "reset net_serverremoteconsolepassword", "toggle net_serverremoteconsolepassword",
];

/** Console commands both games have. */
export const IDTECH4_COMMANDS = [
  "serverInfo", "si_map", "serverMapRestart", "serverNextMap", "serverForceReady", "spawnServer", "say", "kick", "gameKick",
  "si_name", "si_gameType", "si_maxPlayers", "si_fragLimit", "si_timeLimit", "si_teamDamage", "si_warmup", "si_usePass", "si_pure",
  "si_spectators", "g_password", "heartbeat", "listCmds", "listCvars", "exec", "quit",
];

/** Doom 3 (id Tech 4): binary out-of-band getInfo and RCON on the game port. No ban command exists. */
export const doom3 = defineGame({
  id: "doom3",
  name: "Doom 3",
  short: "D3",
  family: "idtech4",
  protocol: "idtech4-udp",
  query: "idtech4",
  defaultPort: 27666,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, changeMap: true, maps: true, console: true,
    quickActions: true,
  }),
  maps: ["game/mp/d3dm1", "game/mp/d3dm2", "game/mp/d3dm3", "game/mp/d3dm4", "game/mp/d3dm5"],
  commands: [...IDTECH4_COMMANDS, "g_mapCycle"],
  moderation: { kick: ["kick {userid}"] },
  quick: {
    // The restart notices that the map changed and loads the new one.
    changelevel: ["si_map {map}", "serverMapRestart"],
    restart: ["serverMapRestart"],
    say: ['say "{message}"'],
    exec: ["exec {file}"],
    shutdown: ["quit"],
  },
  adminCommands: IDTECH4_ADMIN_COMMANDS,
  hints: ["idtech4"],
});
