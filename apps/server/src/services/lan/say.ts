import type { ServerConfig } from "@rcon/shared";
import { sayCommand } from "../scheduler.js";

export interface SayDeps {
  getServer: (id: number) => ServerConfig | null;
  exec: (server: ServerConfig, commands: string[]) => Promise<{ ok: boolean }[]>;
}

/** Sends one in-game `say` (sanitised) to each server that has an RCON password; returns the server ids reached. */
export async function sayToServers(d: SayDeps, serverIds: number[], text: string): Promise<number[]> {
  const reached: number[] = [];
  await Promise.all(
    [...new Set(serverIds)].map(async (id) => {
      const s = d.getServer(id);
      if (!s?.hasPassword) return;
      try {
        const r = await d.exec(s, [sayCommand(text)]);
        if (r.every((x) => x.ok)) reached.push(id);
      } catch {
        /* an unreachable server must not block the others */
      }
    }),
  );
  return reached;
}
