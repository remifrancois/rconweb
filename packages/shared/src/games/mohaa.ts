import { caps, defineGame } from "./module.js";

export const mohaa = defineGame({
  id: "mohaa",
  name: "Medal of Honor: Allied Assault",
  short: "MOHAA",
  family: "moh",
  protocol: "moh-udp",
  query: "driver",
  defaultPort: 12203,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["moh"],
});
