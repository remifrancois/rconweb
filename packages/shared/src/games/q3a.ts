import { caps, defineGame } from "./module.js";

const range = (prefix: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);

/** Quake III Arena (also ioquake3 and OpenArena style servers): UDP out-of-band RCON and getstatus. */
export const q3a = defineGame({
  id: "q3a",
  name: "Quake III Arena",
  short: "Q3",
  family: "quake",
  protocol: "q3-udp",
  query: "q3-getstatus",
  defaultPort: 27960,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, changeMap: true, maps: true, console: true,
    quickActions: true,
  }),
  maps: [...range("q3dm", 1, 19), ...range("q3tourney", 1, 6), ...range("q3ctf", 1, 4)],
  commands: [
    "status", "map", "devmap", "map_restart", "killserver", "say", "clientkick", "kick", "kickall", "kickbots",
    "g_password", "g_gametype", "timelimit", "fraglimit", "capturelimit", "sv_hostname", "sv_maxclients",
    "sv_fps", "g_motd", "g_warmup", "g_doWarmup", "g_friendlyFire", "g_allowVote", "exec", "serverinfo",
    "systeminfo", "rcon", "quit",
  ],
  // Vanilla Quake III has no ban command; only kicks are offered.
  moderation: { kick: ["clientkick {userid}"] },
  hints: ["q3-rcon"],
});
