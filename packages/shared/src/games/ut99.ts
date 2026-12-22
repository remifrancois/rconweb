import { caps, defineGame } from "./module.js";

/** Unreal Tournament (1999). GameSpy v1 query on the game port + 1. No RCON: administration is done in WebAdmin. */
export const ut99 = defineGame({
  id: "ut99",
  name: "Unreal Tournament 99",
  short: "UT99",
  family: "unreal",
  protocol: "gamespy-query",
  query: "gamespy1",
  defaultPort: 7777,
  queryPortOffset: 1,
  caps: caps({ server: true, liveQuery: true, players: true, maps: true }),
  maps: ["DM-Barricade", "DM-Codex", "DM-Gothic", "DM-Liandri", "DM-Morpheus", "DM-Peak", "DM-Pressure", "DM-Tempest", "DM-Turbine", "CTF-Face", "CTF-Coret", "DOM-Cinder", "AS-Frigate"],
  hints: ["ut-query", "ut-webadmin"],
});
