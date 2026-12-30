import { caps, defineGame } from "./module.js";

/**
 * PunkBuster's own remote console (UCON), for any game server that runs PunkBuster. It listens on the game port.
 * No maps and no chat: PunkBuster knows players, bans and its own log.
 */
export const punkbuster = defineGame({
  id: "punkbuster",
  name: "PunkBuster (UCON)",
  short: "PB",
  family: "punkbuster",
  protocol: "punkbuster-udp",
  query: "driver",
  // Call of Duty's port. Use the port of the game PunkBuster runs in.
  defaultPort: 28960,
  // "name", or "name@address:port" when the server can't reach the panel's own address (see protocols/engines/punkbuster.ts).
  rconUser: "admin",
  caps: caps({
    server: true, rcon: true, liveQuery: true, players: true, kick: true, ban: true, console: true, logs: true, quickActions: true,
  }),
  commands: [
    "pb_sv_plist", "pb_sv_kick", "pb_sv_ban", "pb_sv_banguid", "pb_sv_banmask", "pb_sv_banlist", "pb_sv_unban",
    "pb_sv_unbanguid", "pb_sv_unbanmask", "pb_sv_reban", "pb_sv_updbanfile", "pb_sv_banload", "pb_sv_banempty",
    "pb_sv_say 0", "pb_sv_ver", "pb_sv_getss", "pb_sv_cvarlist", "pb_sv_cvarval", "pb_sv_badnamelist", "pb_sv_badname",
    "pb_sv_powerlist", "pb_sv_tlist", "pb_sv_task", "pb_sv_uconlist", "pb_sv_update", "pb_sv_restart", "pb_sv_writecfg",
  ],
  moderation: {
    kick: ['pb_sv_kick {userid} 0 "{reason}"'],
    // Read by the driver: pb_sv_ban when minutes is 0, else pb_sv_kick with the minutes.
    ban: ['panel_ban {userid} {minutes} "{reason}"'],
  },
  // 0 = everyone.
  say: "pb_sv_say 0 {message}",
  quick: { say: ["pb_sv_say 0 {message}"] },
  adminCommands: [
    // Runs any console command later, or a file.
    "pb_sv_task", "pb_sv_load", "pb_sv_writecfg", "exec",
    // Access to this console and to the web tool.
    "pb_sv_uconadd", "pb_sv_ucondel", "pb_sv_uconempty", "pb_sv_uconignore", "pb_sv_uconignoredel", "pb_sv_uconignoreempty",
    "pb_sv_usessionlimit", "pb_sv_httpkey", "pb_sv_httpport", "pb_sv_httpaddr",
    // Turns PunkBuster off, or loads other code.
    "pb_sv_disable", "pb_sv_restart", "pb_sv_update",
  ],
  hints: ["punkbuster"],
});
