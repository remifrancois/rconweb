import { caps, defineGame } from "./module.js";
import { SOURCE_COMMANDS, SOURCE_MODERATION, TF2_TARGETS } from "./targets.js";

export const tf2 = defineGame({
  id: "tf2",
  name: "Team Fortress 2",
  short: "TF2",
  family: "source",
  protocol: "source-tcp",
  query: "a2s",
  defaultPort: 27015,
  appId: 440,
  join: "steam",
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, changeMap: true, maps: true,
    console: true, quickActions: true, tournamentLaunch: false,
  }),
  plugins: ["none", "sourcemod"],
  maps: [
    "ctf_2fort", "ctf_doublecross", "ctf_turbine", "cp_dustbowl", "cp_badlands", "cp_granary", "cp_gullywash_final1",
    "cp_process_final", "cp_snakewater_final1", "cp_sunshine", "cp_steel", "koth_harvest_final", "koth_viaduct",
    "koth_nucleus", "koth_sawmill", "koth_lakeside_final", "pl_badwater", "pl_upward", "pl_barnblitz", "pl_hoodoo_final",
    "plr_hightower", "arena_lumberyard",
  ],
  commands: [
    ...SOURCE_COMMANDS, "mp_restartgame", "mp_timelimit", "mp_winlimit", "mp_maxrounds", "mp_friendlyfire",
    "mp_autoteambalance", "mp_tournament", "mp_tournament_restart", "tf_bot_quota", "tf_bot_add", "tf_bot_kick",
  ],
  moderation: SOURCE_MODERATION,
  groupTargets: TF2_TARGETS,
});
