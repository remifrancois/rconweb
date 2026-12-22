import { caps, defineGame } from "./module.js";
import { L4D2_TARGETS, SOURCE_COMMANDS, SOURCE_MODERATION } from "./targets.js";

export const l4d2 = defineGame({
  id: "l4d2",
  name: "Left 4 Dead 2",
  short: "L4D2",
  family: "source",
  protocol: "source-tcp",
  query: "a2s",
  defaultPort: 27015,
  appId: 550,
  join: "steam",
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true,
    console: true, quickActions: true,
  }),
  plugins: ["none", "sourcemod"],
  maps: [
    "c1m1_hotel", "c2m1_highway", "c3m1_plankcountry", "c4m1_milltown_a", "c5m1_waterfront", "c6m1_riverbank",
    "c7m1_docks", "c8m1_apartment", "c9m1_alleys", "c10m1_caves", "c11m1_greenhouse", "c12m1_hilltop",
    "c13m1_alpinecreek", "c14m1_junkyard",
  ],
  commands: [...SOURCE_COMMANDS, "z_difficulty", "sv_gametypes", "mp_gamemode", "director_no_bosses", "sb_all_bot_game"],
  moderation: SOURCE_MODERATION,
  groupTargets: L4D2_TARGETS,
});
