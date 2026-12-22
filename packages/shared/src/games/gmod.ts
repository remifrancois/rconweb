import { caps, defineGame } from "./module.js";
import { SOURCE_COMMANDS, SOURCE_MODERATION } from "./targets.js";

export const gmod = defineGame({
  id: "gmod",
  name: "Garry's Mod",
  short: "GMod",
  family: "source",
  protocol: "source-tcp",
  query: "a2s",
  defaultPort: 27015,
  appId: 4000,
  join: "steam",
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true,
    console: true, quickActions: true,
  }),
  plugins: ["none", "sourcemod"],
  maps: ["gm_construct", "gm_flatgrass", "gm_bluehills_test3"],
  commands: [...SOURCE_COMMANDS, "gamemode", "host_workshop_collection", "sv_loadingurl", "sbox_godmode", "sbox_noclip"],
  moderation: SOURCE_MODERATION,
  groupTargets: [],
});
