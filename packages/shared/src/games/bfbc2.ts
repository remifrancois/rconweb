import { caps, defineGame } from "./module.js";

export const bfbc2 = defineGame({
  id: "bfbc2",
  name: "Battlefield: Bad Company 2",
  short: "BFBC2",
  family: "frostbite",
  protocol: "frostbite-tcp",
  query: "driver",
  defaultPort: 19567,
  defaultRconPort: 48888,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["frostbite"],
});
