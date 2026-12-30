import { caps, defineGame } from "./module.js";

/**
 * Rust (WebRCON). `panelban` is the panel's own command (apps/server/src/protocols/engines/rust.ts): it becomes a
 * `banid` with an end date, or without one for a permanent ban. There is no map change without a restart.
 */
export const rust = defineGame({
  id: "rust",
  name: "Rust",
  short: "Rust",
  family: "rust",
  protocol: "rust-ws",
  query: "a2s",
  defaultPort: 28015,
  defaultRconPort: 28016,
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, console: true, logs: true, quickActions: true,
  }),
  commands: [
    "status", "playerlist", "serverinfo", "players", "users", "say", "kick", "kickall", "ban", "banid", "panelban", "unban",
    "bans", "banlist", "banlistex", "mute", "unmute", "mutelist", "killplayer", "teaminfo", "find", "server.save",
    "server.writecfg", "server.fps", "server.hostname", "server.description", "server.maxplayers", "server.pve",
    "server.stability", "server.radiation", "server.saveinterval", "server.idlekick", "server.seed", "server.worldsize",
    "chat.serverlog", "env.time", "ownerid", "moderatorid", "removeowner", "removemoderator",
    "oxide.plugins", "oxide.reload", "restart", "quit",
  ],
  // Rust prints the quotes of `say "..."`.
  say: "say {message}",
  quick: { say: ["say {message}"] },
  moderation: {
    kick: ['kick {steamid} "{reason}"'],
    ban: ['panelban {steamid} {minutes} "{name}" "{reason}"'],
    slay: ["killplayer {steamid}"],
  },
  // A name without a dot is in the "global" group, so both spellings run.
  adminCommands: [
    ...["quit", "restart", "ownerid", "moderatorid", "removeowner", "removemoderator", "exec"].flatMap((c) => [c, `global.${c}`]),
    "server.stop", "server.start", "server.readcfg", "server.bansserverendpoint", "server.reportsserverendpoint", "server.reportsserverendpointkey",
    "rcon.web", "rcon.ip", "rcon.port", "rcon.password", "rcon.sslpwd",
    ...["load", "unload", "reload", "grant", "revoke", "group", "usergroup"].flatMap((c) => [`oxide.${c}`, `o.${c}`, `umod.${c}`, `c.${c}`, `carbon.${c}`]),
    "harmony.load", "harmony.unload",
  ],
  hints: ["rust"],
});
