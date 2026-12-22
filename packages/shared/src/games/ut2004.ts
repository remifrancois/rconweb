import { caps, defineGame } from "./module.js";

/** Unreal Tournament 2004. GameSpy v1 query on the game port + 10. No RCON: administration is done in WebAdmin. */
export const ut2004 = defineGame({
  id: "ut2004",
  name: "Unreal Tournament 2004",
  short: "UT2004",
  family: "unreal",
  protocol: "gamespy-query",
  query: "gamespy1",
  defaultPort: 7777,
  queryPortOffset: 10,
  caps: caps({ server: true, liveQuery: true, players: true, maps: true }),
  maps: ["DM-Rankin", "DM-Antalus", "DM-Asbestos", "DM-Flux2", "CTF-FaceClassic", "CTF-January", "ONS-Torlan", "ONS-Primeval", "BR-Serenity", "DOM-Atlantis"],
  hints: ["ut-query", "ut-webadmin"],
});
