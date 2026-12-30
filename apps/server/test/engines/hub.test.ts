import { afterEach, describe, expect, it } from "vitest";
import { GAMES, type ServerConfig } from "@rcon/shared";
import type { ServerRepo } from "../../src/services/repos.js";
import { ServerHub } from "../../src/services/hub.js";
import { fakeFrostbite } from "./frostbite.fake.js";

const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

describe("admin connections in the hub", () => {
  it("lists a player whose name looks like a password setting, and still hides it in the console", async () => {
    const srv = await fakeFrostbite({ game: "BF4", players: [{ name: 'rcon_password "x', guid: "EA_0123456789ABCDEF0123456789ABCDEF" }] });
    const hub = new ServerHub({ password: () => "secret", list: () => [] } as unknown as ServerRepo, 60);
    cleanups.push(srv.close, () => hub.stop());
    const server = { id: 1, game: "bf4", host: "127.0.0.1", port: GAMES.bf4.defaultPort, rconPort: srv.port, rconUser: null, hasPassword: true } as unknown as ServerConfig;
    const list = await hub.players(server);
    expect(list.players.map((p) => p.name)).toEqual(['rcon_password "x']);
    expect((await hub.exec(server, "vars.serverName rcon_password hunter2")).command).not.toContain("hunter2");
  });

  it("keeps the connection and the live feed when a command is refused, and drops it when the link breaks", async () => {
    const srv = await fakeFrostbite({ game: "BF4", answer: (w) => (w[0] === "vars.hud" ? "drop" : undefined) });
    const hub = new ServerHub({ password: () => "secret", list: () => [] } as unknown as ServerRepo, 60);
    cleanups.push(srv.close, () => hub.stop());
    const server = { id: 1, game: "bf4", host: "127.0.0.1", port: GAMES.bf4.defaultPort, rconPort: srv.port, rconUser: null, hasPassword: true } as unknown as ServerConfig;

    await hub.follow(server);
    expect(await hub.exec(server, "no.suchCommand")).toMatchObject({ ok: false, error: expect.stringContaining("UnknownCommand") });
    expect(hub.isFollowing(1)).toBe(true);
    expect(srv.connections).toBe(1);

    expect((await hub.exec(server, "vars.hud")).ok).toBe(false);
    expect(hub.isFollowing(1)).toBe(false);
  });
});
