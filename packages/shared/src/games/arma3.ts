import { caps, defineGame } from "./module.js";

export const arma3 = defineGame({
  id: "arma3",
  name: "Arma 3",
  short: "A3",
  family: "battleye",
  protocol: "battleye-udp",
  query: "a2s",
  defaultPort: 2302,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["battleye"],
});
