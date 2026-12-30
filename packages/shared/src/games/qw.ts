import { caps, defineGame } from "./module.js";

const range = (prefix: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);

/** QuakeWorld: the original qwsv, MVDSV and FTE. Out-of-band status and RCON on the game port. */
export const qw = defineGame({
  id: "qw",
  name: "QuakeWorld",
  short: "QW",
  family: "quake",
  protocol: "quakeworld-udp",
  query: "quakeworld",
  defaultPort: 27500,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true, console: true,
    quickActions: true,
  }),
  maps: [...range("dm", 1, 6), "start", ...range("e1m", 1, 8), ...range("e2m", 1, 7), ...range("e3m", 1, 7), ...range("e4m", 1, 8), "end"],
  commands: [
    "status", "map", "say", "kick", "mute", "cuff", "penaltylist", "penaltyremove", "addip", "removeip", "listip", "writeip",
    "serverinfo", "localinfo", "user", "hostname", "deathmatch", "teamplay", "timelimit", "fraglimit", "maxclients",
    "maxspectators", "samelevel", "password", "spectator_password", "floodprot", "floodprotmsg", "heartbeat", "setmaster",
    "sv_demolist", "sv_demorecord", "sv_demoeasyrecord", "sv_demostop", "sv_democancel", "sv_lastscores", "gamedir",
    "cmdlist", "cvarlist", "exec", "restart", "quit",
  ],
  // The driver drops "+0" (permanent), and refuses a timed ban on a server that would make it permanent.
  moderation: {
    kick: ['kick {userid} "{reason}"'],
    banip: ["addip {ip} ban +{banseconds}", "writeip", "kick {userid}"],
  },
  quick: {
    changelevel: ["map {map}"],
    say: ['say "{message}"'],
    exec: ["exec {file}"],
    shutdown: ["quit"],
  },
  adminCommands: [
    // `restart` ends the process, unlike in other games.
    "restart", "exec", "master_rcon_password", "sv_crypt_rcon", "sv_timestamplen",
    "acc_create", "acc_remove", "acc_block", "acc_unblock", "vip_addip", "vip_removeip", "svadmin", "sv_admininfo",
    "rm", "rmdir", "ls", "chmod", "localcommand", "if", "gamedir", "sv_gamedir", "sv_progsname", "sv_progtype",
    "logfile", "logrcon", "sv_demoremove", "sv_demonumremove",
  ],
  hints: ["quakeworld"],
});
