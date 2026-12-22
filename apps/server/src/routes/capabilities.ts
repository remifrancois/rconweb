import { GAMES, type GameCapabilities, type ServerConfig } from "@rcon/shared";

/** Throws a 400 when the server's game module lacks a capability, so a CS-only feature never runs on another game. */
export function requireCap(server: ServerConfig, cap: keyof GameCapabilities, what: string): void {
  const m = GAMES[server.game];
  if (!m.caps[cap]) throw Object.assign(new Error(`${what} is not available for ${m.name}`), { statusCode: 400 });
}
