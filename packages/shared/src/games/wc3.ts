import { caps, defineGame } from "./module.js";

/** Warcraft III: no dedicated server to poll. Tournaments only, with manual results and a map pool for vetoes. */
export const wc3 = defineGame({
  id: "wc3",
  name: "Warcraft III",
  short: "WC3",
  family: "manual",
  caps: caps({ maps: true }),
  maps: ["Echo Isles", "Last Refuge", "Concealed Hill", "Northern Isles", "Terenas Stand", "Twisted Meadows", "Turtle Rock", "Amazonia"],
});
