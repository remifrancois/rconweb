import { IDTECH4_ADMIN_COMMANDS, IDTECH4_COMMANDS } from "./doom3.js";
import { caps, defineGame } from "./module.js";

const range = (prefix: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);

/** Quake 4 (id Tech 4): same protocol as Doom 3 with a clan after each name. Bans only exist in the in-game admin menu. */
export const quake4 = defineGame({
  id: "quake4",
  name: "Quake 4",
  short: "Q4",
  family: "idtech4",
  protocol: "idtech4-udp",
  query: "idtech4",
  defaultPort: 28004,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, changeMap: true, maps: true, console: true,
    quickActions: true,
  }),
  maps: [...range("mp/q4dm", 1, 9), "mp/q4dm11v1", ...range("mp/q4ctf", 1, 5), "mp/q4tourney1"],
  commands: [...IDTECH4_COMMANDS, "si_mapCycle", "si_captureLimit", "listMaps", "verifyServerSettings", "shuffleTeams", "forceTeamChange", "removeClientFromBanList"],
  moderation: { kick: ["kick {userid}"] },
  quick: {
    changelevel: ["si_map {map}", "serverMapRestart"],
    restart: ["serverMapRestart"],
    say: ['say "{message}"'],
    exec: ["exec {file}"],
    shutdown: ["quit"],
  },
  adminCommands: IDTECH4_ADMIN_COMMANDS,
  hints: ["idtech4"],
});
