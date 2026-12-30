import { caps, defineGame } from "./module.js";

export const quake4 = defineGame({
  id: "quake4",
  name: "Quake 4",
  short: "Q4",
  family: "idtech4",
  protocol: "idtech4-udp",
  query: "idtech4",
  defaultPort: 28004,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["idtech4"],
});
