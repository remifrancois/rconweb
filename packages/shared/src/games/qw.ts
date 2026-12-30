import { caps, defineGame } from "./module.js";

export const qw = defineGame({
  id: "qw",
  name: "QuakeWorld",
  short: "QW",
  family: "quake",
  protocol: "quakeworld-udp",
  query: "quakeworld",
  defaultPort: 27500,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["quakeworld"],
});
