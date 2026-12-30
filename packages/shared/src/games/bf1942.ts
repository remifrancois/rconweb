import { caps, defineGame } from "./module.js";

export const bf1942 = defineGame({
  id: "bf1942",
  name: "Battlefield 1942",
  short: "BF1942",
  family: "refractor",
  protocol: "bf1942-tcp",
  query: "driver",
  defaultPort: 14567,
  defaultRconPort: 4711,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["bf1942"],
});
