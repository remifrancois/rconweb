import { caps, defineGame } from "./module.js";

export const doom3 = defineGame({
  id: "doom3",
  name: "Doom 3",
  short: "D3",
  family: "idtech4",
  protocol: "idtech4-udp",
  query: "idtech4",
  defaultPort: 27666,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["idtech4"],
});
