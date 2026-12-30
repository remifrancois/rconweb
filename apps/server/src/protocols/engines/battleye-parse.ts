/** Text formats of BattlEye's server commands and messages, as printed by Arma 3 and DayZ servers. */
import type { BanEntry, Player } from "@rcon/shared";
import { blankPlayer, type StreamEvent } from "../types.js";

/** Most rows kept from a list the server sends. */
const MAX_ROWS = 20_000;
const MAX_LINE = 2_000;

const GUID = /^[0-9a-f]{32}$/i;
const IPV4 = /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export const isBeGuid = (s: string): boolean => GUID.test(s);
export const isIpv4 = (s: string): boolean => IPV4.test(s);

const rows = (text: string): string[] => text.split(/\r?\n/, MAX_ROWS).map((l) => l.slice(0, MAX_LINE).trim());

/** `<#>  <ip>:<port>  <ping>  <guid>(OK)  <name> (Lobby)`; the GUID is "-" until BattlEye has computed it. */
const PLAYER_ROW = /^(\d{1,5})\s+([\d.]{7,15}):\d{1,5}\s+(-?\d{1,6})\s+([0-9a-f]{32}|-)(?:\(([^()\s]{0,20})\))?\s+(\S.*)$/i;

export function parseBePlayers(text: string): Player[] {
  const out: Player[] = [];
  for (const line of rows(text)) {
    const m = PLAYER_ROW.exec(line);
    if (!m) continue;
    const lobby = m[6]!.endsWith(" (Lobby)");
    const ping = Number(m[3]);
    out.push({
      ...blankPlayer(lobby ? m[6]!.slice(0, -" (Lobby)".length) : m[6]!),
      userId: Number(m[1]),
      ip: isIpv4(m[2]!) ? m[2]! : null,
      ping: ping >= 0 ? ping : null,
      steamId: m[4] === "-" ? null : m[4]!.toLowerCase(),
      state: lobby ? "lobby" : m[4] !== "-" && m[5]?.toUpperCase() !== "OK" ? "unverified" : null,
    });
  }
  return out;
}

export interface BeBan extends BanEntry {
  /** Number `removeBan` takes. It changes when a ban before it is removed. */
  number: number;
}

/** `<#>  <guid or ip>  <minutes left | perm | ->  <reason>` in a "GUID Bans:" and an "IP Bans:" section, numbered together. */
export function parseBeBans(text: string): BeBan[] {
  const out: BeBan[] = [];
  for (const line of rows(text)) {
    const m = /^(\d{1,7})\s+(\S{7,32})\s+(\d{1,10}|perm|-)(?:\s|$)/i.exec(line);
    if (!m) continue;
    const kind = isBeGuid(m[2]!) ? "id" : isIpv4(m[2]!) ? "ip" : null;
    if (!kind) continue;
    // "-": the time is over, the ban goes away at the next writeBans.
    const minutes = m[3]!.toLowerCase() === "perm" ? null : m[3] === "-" ? 0 : Number(m[3]);
    out.push({ number: Number(m[1]), kind, value: m[2]!.toLowerCase(), minutes });
  }
  return out;
}

/** Mission files of the server, without ".pbo": the name `#mission` takes. */
export function parseMissions(text: string): string[] {
  const names = rows(text)
    .filter((l) => l && !/^missions on server:?$/i.test(l) && !/^[-\s]+$/.test(l))
    .map((l) => l.replace(/\.pbo$/i, ""))
    .filter((l) => l.length <= 200 && !/[\u0000-\u001f\u007f]/.test(l));
  return [...new Set(names)];
}

/** Most names remembered, so a server can't fill the memory. */
const MAX_NAMES = 1_000;

/**
 * Turns server messages into log and chat events. A chat line is `(Channel) Name: text` with nothing around the
 * name, so a player called "Admin: hi" could speak as "Admin". Names seen when players join settle where the name ends.
 */
export class BeMessageParser {
  /** Name -> BattlEye GUID (null until known). */
  private readonly names = new Map<string, string | null>();

  /** Learns the names from a `players` reply. */
  learn(players: Player[]): void {
    for (const p of players) this.remember(p.name, p.steamId);
  }

  parse(message: string): StreamEvent[] {
    return message.split(/\r?\n/, 200).filter((l) => l.trim() !== "").map((l) => this.line(l.slice(0, MAX_LINE)));
  }

  private line(text: string): StreamEvent {
    const chat = /^\(([A-Za-z][A-Za-z ]{0,19})\) (.+)$/.exec(text);
    if (chat) {
      const cut = this.nameEnd(chat[2]!);
      if (cut > 0) {
        const name = chat[2]!.slice(0, cut);
        // "Global" is the only channel everyone reads.
        return { kind: "chat", name, message: chat[2]!.slice(cut + 2), steamId: this.names.get(name) ?? null, teamOnly: chat[1]!.toLowerCase() !== "global" };
      }
    }
    const joined = /^Player #\d{1,5} (.+) \([\d.]{7,15}:\d{1,5}\) connected$/.exec(text);
    if (joined) this.remember(joined[1]!, null);
    const guid = /^Player #\d{1,5} (.+) - (?:BE )?GUID: ([0-9a-f]{32})(?: \(unverified\))?$/i.exec(text);
    if (guid) this.remember(guid[1]!, guid[2]!.toLowerCase());
    const verified = /^Verified GUID \(([0-9a-f]{32})\) of player #\d{1,5} (.+)$/i.exec(text);
    if (verified) this.remember(verified[2]!, verified[1]!.toLowerCase());
    const left = /^Player #\d{1,5} (.+) disconnected$/.exec(text);
    if (left) this.names.delete(left[1]!);
    return { kind: "log", text };
  }

  /** Where the name ends: the longest known name that fits, or the first ": ". */
  private nameEnd(s: string): number {
    let best = -1;
    for (let i = s.indexOf(": "); i !== -1 && i <= 128; i = s.indexOf(": ", i + 1)) {
      if (this.names.has(s.slice(0, i))) best = i;
    }
    return best > 0 ? best : s.indexOf(": ");
  }

  private remember(name: string, guid: string | null): void {
    const known = this.names.get(name) ?? null;
    this.names.delete(name);
    this.names.set(name, guid ?? known);
    if (this.names.size > MAX_NAMES) this.names.delete(this.names.keys().next().value!);
  }
}
