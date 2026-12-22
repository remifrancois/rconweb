import { describe, expect, it } from "vitest";
import type { GameId, ServerConfig } from "@rcon/shared";
import { sayToServers } from "../src/services/lan/say.js";

const server = (id: number, game: GameId, hasPassword = true) => ({ id, game, hasPassword, name: `s${id}` }) as unknown as ServerConfig;

describe("LAN say across game modules", () => {
  it("uses each game's say syntax and skips games without RCON", async () => {
    const servers = new Map([
      [1, server(1, "cs2")],
      [2, server(2, "minecraft")],
      [3, server(3, "ql")],
      [4, server(4, "ut99")],
      [5, server(5, "q3a", false)],
    ]);
    const sent: [number, string[]][] = [];
    const reached = await sayToServers(
      { getServer: (id) => servers.get(id) ?? null, exec: async (s, cmds) => (sent.push([s.id, cmds]), cmds.map(() => ({ ok: true }))) },
      [1, 2, 3, 4, 5],
      'Final in 10 min; "go"',
    );
    expect(reached.sort()).toEqual([1, 2]);
    expect(Object.fromEntries(sent)).toEqual({ 1: ["say \"Final in 10 min, 'go'\""], 2: ["say Final in 10 min, 'go'"] });
  });
});
