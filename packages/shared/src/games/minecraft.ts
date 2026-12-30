import { caps, defineGame } from "./module.js";

/** Minecraft Java Edition. RCON must be enabled in server.properties (enable-rcon, rcon.port, rcon.password). */
export const minecraft = defineGame({
  id: "minecraft",
  name: "Minecraft (Java)",
  short: "MC",
  family: "minecraft",
  protocol: "minecraft-tcp",
  query: "minecraft-slp",
  defaultPort: 25565,
  defaultRconPort: 25575,
  caps: caps({ server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, console: true, quickActions: true }),
  commands: [
    "help", "list", "say", "kick", "ban", "ban-ip", "pardon", "pardon-ip", "banlist", "whitelist add",
    "whitelist remove", "whitelist list", "whitelist on", "whitelist off", "whitelist reload", "op", "deop",
    "time set day", "time set night", "weather clear", "weather rain", "difficulty peaceful", "difficulty easy",
    "difficulty normal", "difficulty hard", "gamemode survival", "gamemode creative", "gamemode adventure",
    "gamemode spectator", "save-all", "save-off", "save-on", "tellraw", "tp", "give", "seed", "stop",
  ],
  moderation: {
    kick: ["kick {mcname} {reason}"],
    ban: ["ban {mcname} {reason}"],
    banip: ["ban-ip {mcname} {reason}"],
  },
  // Minecraft prints the quotes of `say "..."`; the other games strip them.
  say: "say {message}",
  hints: ["minecraft-rcon"],
});
