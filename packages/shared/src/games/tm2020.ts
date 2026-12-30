import { caps, defineGame } from "./module.js";

export const tm2020 = defineGame({
  id: "tm2020",
  name: "Trackmania (2020)",
  short: "TM",
  family: "trackmania",
  protocol: "gbx-tcp",
  query: "driver",
  defaultPort: 2350,
  defaultRconPort: 5000,
  rconUser: "SuperAdmin",
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["gbx"],
});
