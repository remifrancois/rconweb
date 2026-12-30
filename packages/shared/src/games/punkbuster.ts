import { caps, defineGame } from "./module.js";

export const punkbuster = defineGame({
  id: "punkbuster",
  name: "PunkBuster (UCON)",
  short: "PB",
  family: "punkbuster",
  protocol: "punkbuster-udp",
  query: "driver",
  defaultPort: 28960,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["punkbuster"],
});
