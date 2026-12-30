import { caps, defineGame } from "./module.js";

export const bf4 = defineGame({
  id: "bf4",
  name: "Battlefield 4",
  short: "BF4",
  family: "frostbite",
  protocol: "frostbite-tcp",
  query: "driver",
  defaultPort: 25200,
  defaultRconPort: 47200,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["frostbite"],
});
