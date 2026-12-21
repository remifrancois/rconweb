const BASE = 76561197960265728n;

/** Converts STEAM_X:Y:Z, [U:1:N] or a 64-bit id to a SteamID64 string. Returns null for bots/LAN ids. */
export function toSteamId64(id: string | null | undefined): string | null {
  if (!id) return null;
  let m = /^STEAM_\d:([01]):(\d+)$/.exec(id);
  if (m) return (BASE + BigInt(m[2]!) * 2n + BigInt(m[1]!)).toString();
  m = /^\[U:1:(\d+)\]$/.exec(id);
  if (m) return (BASE + BigInt(m[1]!)).toString();
  if (/^7656\d{13}$/.test(id)) return id;
  return null;
}

/** Turns "FR" into the 🇫🇷 flag emoji. */
export function countryFlag(code: string | null | undefined): string {
  if (!code || !/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
