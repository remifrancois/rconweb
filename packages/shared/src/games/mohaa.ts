import { caps, defineGame } from "./module.js";

const range = (prefix: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);

/** Medal of Honor: Allied Assault, its expansions, and OpenMoHAA. Quake III style RCON on the game port. */
export const mohaa = defineGame({
  id: "mohaa",
  name: "Medal of Honor: Allied Assault",
  short: "MOHAA",
  family: "moh",
  protocol: "moh-udp",
  query: "driver",
  defaultPort: 12203,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true, console: true,
    quickActions: true,
  }),
  maps: [...range("dm/mohdm", 1, 7), ...range("obj/obj_team", 1, 4)],
  commands: [
    "status", "map", "gamemap", "restart", "say", "tell", "kick", "clientkick", "banaddr", "bandel", "listbans", "serverinfo", "systeminfo",
    "dumpuser", "sv_hostname", "sv_maxclients", "sv_maplist", "g_gametype", "g_password", "timelimit", "fraglimit", "roundlimit",
    "g_teamdamage", "g_allowjointime", "sv_maxping", "sv_minping", "sv_pure", "heartbeat", "cmdlist", "cvarlist", "exec", "killserver", "quit",
  ],
  // The driver checks and removes "minutes=": OpenMoHAA bans are permanent, and the original game has none.
  moderation: {
    kick: ["clientkick {userid}"],
    banip: ['banaddr {ip} minutes={minutes} "{reason}"'],
  },
  quick: {
    changelevel: ["map {map}"],
    restart: ["restart"],
    say: ['say "{message}"'],
    password: ['g_password "{password}"'],
    exec: ["exec {file}"],
    shutdown: ["quit"],
  },
  adminCommands: ["exec", "devmap", "spmap", "spdevmap", "compilescript", "sv_privatepassword", "exceptaddr", "exceptdel", "flushbans", "writeconfig"],
  permanentBansOnly: true,
  hints: ["moh"],
});
