import { caps, defineGame } from "./module.js";

export const tmf = defineGame({
  id: "tmf",
  name: "TrackMania Forever",
  short: "TMF",
  family: "trackmania",
  protocol: "gbx-tcp",
  query: "driver",
  defaultPort: 2350,
  defaultRconPort: 5000,
  rconUser: "SuperAdmin",
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["gbx"],
});
