/** Words that people turn into a "10 character" password by adding digits. */
const COMMON = new Set([
  "password", "passwords", "motdepasse", "administrator", "administrateur", "admin", "changeme", "letmein", "welcome", "bienvenue",
  "qwertyuiop", "qwerty", "azertyuiop", "azerty", "iloveyou", "counterstrike", "rconadmin", "rconpassword", "steam", "gameserver",
]);

/** Why a password is too easy to guess, or null. Length is checked by the request schema. */
export function weakPassword(password: string, username: string): string | null {
  const lower = password.toLowerCase();
  const letters = lower.replace(/[^\p{L}]/gu, "");
  if (new Set(lower).size < 5) return "Password is too repetitive";
  if ("01234567890123456789".includes(lower) || "98765432109876543210".includes(lower)) return "Password is too easy to guess";
  if (COMMON.has(letters)) return "Password is too easy to guess";
  if (lower.includes(username.toLowerCase()) && letters === username.toLowerCase().replace(/[^\p{L}]/gu, "")) return "Password must not be the username";
  return null;
}

export function assertStrongPassword(password: string, username: string): void {
  const reason = weakPassword(password, username);
  if (reason) throw Object.assign(new Error(reason), { statusCode: 400 });
}
