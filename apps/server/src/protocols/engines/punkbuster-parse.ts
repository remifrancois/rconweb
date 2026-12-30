/** Text formats of PunkBuster's server commands. */
import type { BanEntry, Player } from "@rcon/shared";
import { blankPlayer } from "../types.js";

const MAX_ROWS = 20_000;
const MAX_LINE = 1_000;

/** "PBSV: " over UCON, "PunkBuster Server: " in the game's console and logs. */
export const stripPbPrefix = (line: string): string => line.replace(/^(?:\^\d)?(?:PBSV|PunkBuster Server):\s*/, "");

const rows = (text: string): string[] => text.split(/\r?\n/, MAX_ROWS).map((l) => stripPbPrefix(l.slice(0, MAX_LINE)).trim());

/** A row or the frame of `pb_sv_plist` and `pb_sv_banlist`, as opposed to an event printed in between. */
export const isListLine = (line: string): boolean => /^(?:\d{1,6}\s|End of [\w ]{1,40} List\b|[\w ]{1,40} List:)/.test(line);

/** The last line of a list. Anchored, so a player's name can't end the list early. */
export const isListEnd = (line: string): boolean => /^End of [\w ]{1,40} List\b/.test(line);

/** `<slot> <guid>(-) <ip>:<port> OK   1 3.0 0 (W) "<name>"` */
export function parsePbPlayers(text: string): Player[] {
  const out: Player[] = [];
  for (const line of rows(text)) {
    const m = /^(\d{1,3})\s+(\S{1,48})\s+(\d{1,3}(?:\.\d{1,3}){3})(?::-?\d{1,5})?\s+(\S{1,20})\s/.exec(line);
    // The name comes last and may contain quotes itself.
    const from = line.indexOf('"');
    if (!m || from < m[0].length - 1) continue;
    const to = line.lastIndexOf('"');
    out.push({
      ...blankPlayer(line.slice(from + 1, to > from ? to : undefined)),
      userId: Number(m[1]),
      steamId: /^[0-9a-f]{32}(?![0-9a-z])/i.exec(m[2]!)?.[0].toLowerCase() ?? null,
      ip: m[3]!,
      state: m[4]!.toLowerCase() === "ok" ? null : m[4]!.toLowerCase(),
    });
  }
  return out;
}

/** Number of players in the closing line of `pb_sv_plist`, or null when the reply has none. */
export function pbPlayerCount(text: string): number | null {
  for (const line of rows(text)) {
    const m = /^End of Player List \((\d{1,4}) Players?\)/i.exec(line);
    if (m) return Number(m[1]);
  }
  return null;
}

/** `<#> <guid> {<minutes served>/<minutes>} "<name>" "<ip>" <reason>`; a length of -1 is permanent. Kicks with a delay are listed too. */
export function parsePbBans(text: string): BanEntry[] {
  const out: BanEntry[] = [];
  for (const line of rows(text)) {
    const m = /^\d{1,6}\s+([0-9a-f]{32})\s+\{(-?\d{1,9})\/(-?\d{1,9})\}/i.exec(line);
    if (!m) continue;
    const length = Number(m[3]);
    out.push({ kind: "id", value: m[1]!.toLowerCase(), minutes: length < 0 ? null : Math.max(0, length - Math.max(0, Number(m[2]))) });
  }
  return out;
}

/** Hides the passwords PunkBuster repeats when someone sets them. */
export const hidePbSecrets = (line: string): string =>
  line.replace(/(\bpb_sv_uconadd\s).*/i, "$1***").replace(/(\bpb_sv_httpkey\b["\s=]{1,8})[^\s\]]+/i, "$1***");
