import { caps, defineGame } from "./module.js";

/** Fortnite: no server access at all. Tournaments only, with manual results and no map veto. */
export const fortnite = defineGame({
  id: "fortnite",
  name: "Fortnite",
  short: "FN",
  family: "manual",
  caps: caps({}),
});
