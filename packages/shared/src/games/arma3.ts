import { caps, defineGame } from "./module.js";

/**
 * Arma 3, through BattlEye RCon. Commands without "#" are BattlEye's own; those with "#" are the game server's,
 * passed on by BattlEye. A "map" is a mission file: the server lists its own (`missions`), so there is no stock list.
 */
export const arma3 = defineGame({
  id: "arma3",
  name: "Arma 3",
  short: "A3",
  family: "battleye",
  protocol: "battleye-udp",
  query: "a2s",
  defaultPort: 2302,
  // Steam query: game port + 1. RConPort has no default of its own; 2306 is the usual choice.
  queryPortOffset: 1,
  defaultRconPort: 2306,
  appId: 107410,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true,
    console: true, logs: true, quickActions: true,
  }),
  commands: [
    "players", "admins", "kick", "ban", "addBan", "removeBan", "bans", "loadBans", "writeBans", "say -1", "missions",
    "version", "commands", "MaxPing", "loadScripts", "loadEvents", "RConPassword",
    "#mission", "#missions", "#restart", "#reassign", "#lock", "#unlock", "#monitor", "#userlist", "#shutdown",
  ],
  moderation: {
    // Minutes 0 = permanent. writeBans puts the list in bans.txt, so it survives a restart.
    kick: ["kick {userid} {reason}"],
    ban: ["ban {userid} {minutes} {reason}", "writeBans"],
    // addBan is made for players who are not there; the kick removes the one who is.
    banip: ["addBan {ip} {minutes} {reason}", "kick {userid} {reason}", "writeBans"],
    psay: ["say {userid} {message}"],
  },
  // BattlEye would print quotes.
  say: "say -1 {message}",
  quick: { changelevel: ["#mission {map}"], restart: ["#restart"], say: ["say -1 {message}"], shutdown: ["#shutdown"] },
  adminCommands: [
    "rconpassword", "rconport", "rconip", "restrictrcon", "logfile", "loadscripts", "loadevents",
    "masterserver", "masterport", "nummasters", "gameid",
    "#shutdown", "#restartserver", "#shutdownserver", "#exec", "#beserver", "#login", "#debug",
  ],
  hints: ["battleye"],
});
