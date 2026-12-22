import type { PlayerActionTemplates } from "./module.js";

/** SourceMod group targets that exist only for some games. The generic ones (@all, @alive…) live with the quick actions. */
export const CS_TARGETS = [
  { value: "@ct", label: "CT" },
  { value: "@t", label: "T" },
];
export const TF2_TARGETS = [
  { value: "@red", label: "RED" },
  { value: "@blue", label: "BLU" },
];
export const L4D2_TARGETS = [
  { value: "@survivors", label: "Survivors" },
  { value: "@infected", label: "Infected" },
];

/** Vanilla moderation for Source games that are not Counter-Strike (kickid / banid / addip, then write the lists to disk). */
export const SOURCE_MODERATION: PlayerActionTemplates = {
  kick: ['kickid {userid} "{reason}"'],
  ban: ["banid {minutes} {userid} kick", "writeid"],
  banip: ["addip {minutes} {ip}", "writeip"],
};

/** Console commands every Source dedicated server understands. */
export const SOURCE_COMMANDS = [
  "status", "users", "maps *", "changelevel", "map", "sv_password", "sv_cheats", "sv_alltalk", "sv_lan",
  "hostname", "say", "kick", "kickid", "banid", "removeid", "listid", "writeid", "addip", "removeip",
  "listip", "writeip", "exec", "log", "pause", "unpause", "meta list", "meta version",
  "sm plugins list", "sm_kick", "sm_ban", "sm_unban", "sm_banip", "sm_addban", "sm_map", "sm_slay",
  "sm_slap", "sm_who", "sm_cvar", "sm_say", "sm_csay", "sm_psay", "sm_mute", "sm_unmute", "sm_gag",
  "sm_ungag", "sm_silence", "sm_unsilence", "quit",
];
