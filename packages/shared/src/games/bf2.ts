import { caps, defineGame } from "./module.js";

export const bf2 = defineGame({
  id: "bf2",
  name: "Battlefield 2",
  short: "BF2",
  family: "refractor",
  protocol: "bf2-tcp",
  query: "driver",
  defaultPort: 16567,
  defaultRconPort: 4711,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["bf2"],
});
