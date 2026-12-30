import { caps, defineGame } from "./module.js";

export const hll = defineGame({
  id: "hll",
  name: "Hell Let Loose",
  short: "HLL",
  family: "hll",
  protocol: "hll-tcp",
  query: "driver",
  defaultPort: 7777,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["hll"],
});
