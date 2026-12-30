import { caps, defineGame } from "./module.js";

/**
 * DayZ, through BattlEye RCon (same protocol as Arma 3). The map is chosen in serverDZ.cfg: it can't be changed remotely.
 */
export const dayz = defineGame({
  id: "dayz",
  name: "DayZ",
  short: "DayZ",
  family: "battleye",
  protocol: "battleye-udp",
  query: "a2s",
  defaultPort: 2302,
  // The query port is a setting (steamQueryPort). 2305 is Bohemia's example, next to the game port 2302.
  queryPortOffset: 3,
  defaultRconPort: 2306,
  appId: 221100,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, maps: true,
    console: true, logs: true, quickActions: true,
  }),
  maps: ["chernarusplus", "enoch", "sakhal"],
  commands: [
    "players", "admins", "kick", "ban", "addBan", "removeBan", "bans", "loadBans", "writeBans", "say -1",
    "version", "commands", "MaxPing", "RConPassword", "#lock", "#unlock", "#shutdown",
  ],
  moderation: {
    kick: ["kick {userid} {reason}"],
    ban: ["ban {userid} {minutes} {reason}", "writeBans"],
    banip: ["addBan {ip} {minutes} {reason}", "kick {userid} {reason}", "writeBans"],
    psay: ["say {userid} {message}"],
  },
  say: "say -1 {message}",
  quick: { say: ["say -1 {message}"], shutdown: ["#shutdown"] },
  adminCommands: [
    "rconpassword", "rconport", "rconip", "restrictrcon", "logfile", "loadscripts", "loadevents",
    "masterserver", "masterport", "nummasters", "gameid",
    "#shutdown", "#restartserver", "#shutdownserver", "#exec", "#beserver", "#login", "#debug",
  ],
  hints: ["battleye"],
});
