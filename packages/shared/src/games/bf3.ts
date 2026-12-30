import { caps, defineGame } from "./module.js";

export const bf3 = defineGame({
  id: "bf3",
  name: "Battlefield 3",
  short: "BF3",
  family: "frostbite",
  protocol: "frostbite-tcp",
  query: "driver",
  defaultPort: 25200,
  defaultRconPort: 47200,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["frostbite"],
});
