import { caps, defineGame } from "./module.js";

export const rust = defineGame({
  id: "rust",
  name: "Rust",
  short: "Rust",
  family: "rust",
  protocol: "rust-ws",
  query: "a2s",
  defaultPort: 28015,
  defaultRconPort: 28016,
  caps: caps({ server: true, rcon: true, liveQuery: true }),
  hints: ["rust"],
});
