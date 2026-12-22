import { caps, defineGame } from "./module.js";

/**
 * Quake Live dedicated servers use ZeroMQ for RCON (zmq_rcon_enable) and only answer the legacy UDP query.
 * The panel can show status and players, but cannot send commands: no ZeroMQ client without a new dependency.
 */
export const ql = defineGame({
  id: "ql",
  name: "Quake Live",
  short: "QL",
  family: "quake",
  protocol: "none",
  query: "q3-getstatus",
  defaultPort: 27960,
  caps: caps({ server: true, liveQuery: true, players: true, maps: true }),
  maps: [
    "aerowalk", "almostlost", "battleforged", "blackcathedral", "bloodrun", "campgrounds", "cure", "hearth",
    "hektik", "lostworld", "provinggrounds", "purgatory", "silence", "spacechamber", "theatreofpain", "toxicity",
  ],
  hints: ["ql-rcon"],
});
