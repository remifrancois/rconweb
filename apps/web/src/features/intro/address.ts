/** Splits a pasted "host:port". Returns null when there is no valid port (plain host, IPv6 address). */
export function splitAddress(value: string): { host: string; port: number } | null {
  const m = /^([^:\s]+):(\d{1,5})$/.exec(value.trim());
  if (!m) return null;
  const port = Number(m[2]);
  return port >= 1 && port <= 65535 ? { host: m[1]!, port } : null;
}
