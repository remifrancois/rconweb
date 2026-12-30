import { caps, defineGame } from "./module.js";

export const dayz = defineGame({
  id: "dayz",
  name: "DayZ",
  short: "DayZ",
  family: "battleye",
  protocol: "battleye-udp",
  query: "a2s",
  defaultPort: 2302,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["battleye"],
});
